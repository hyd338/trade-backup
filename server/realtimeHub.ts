import type { IncomingMessage, Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { MarketPair } from '../src/types/trading.ts';
import { getAllTickers } from './marketService.ts';
import { getStoreRevision, isSuperAdmin, verifySessionToken } from './store.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string | null;
  isSuperAdmin: boolean;
  alive: boolean;
}

const MAX_WS_PAYLOAD_BYTES = 16 * 1024;
const MAX_WS_GLOBAL_CONNECTIONS = 2000;
const MAX_WS_CONNECTIONS_PER_IP = 25;
const WS_AUTH_TIMEOUT_MS = 15_000;

const clients = new Set<ConnectedClient>();
const ipSocketCounts = new Map<string, number>();
let wss: WebSocketServer | null = null;
let heartbeatTimer: NodeJS.Timeout | null = null;

function resolveClientIp(req: IncomingMessage): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return forwarded || req.socket.remoteAddress || 'unknown';
}

function isOriginAllowedForWs(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!hostHeader) return true;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === hostHeader;
  } catch {
    return false;
  }
}

function safeSend(ws: WebSocket, payload: string): void {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(payload);
    } catch {
      // Ignore closed/broken socket send errors
    }
  }
}

export function attachRealtimeHub(httpServer: HttpServer): void {
  if (wss) return;

  wss = new WebSocketServer({
    server: httpServer,
    path: '/ws/realtime',
    perMessageDeflate: false,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  wss.on('connection', (ws, req) => {
    if (!isOriginAllowedForWs(req)) {
      ws.close(4003, 'Origin not allowed');
      return;
    }

    if (clients.size >= MAX_WS_GLOBAL_CONNECTIONS) {
      ws.close(1013, 'Server busy');
      return;
    }

    const clientIp = resolveClientIp(req);
    const currentIpCount = ipSocketCounts.get(clientIp) || 0;
    if (currentIpCount >= MAX_WS_CONNECTIONS_PER_IP) {
      ws.close(4029, 'Too many WebSocket connections');
      return;
    }
    ipSocketCounts.set(clientIp, currentIpCount + 1);

    const client: ConnectedClient = {
      ws,
      userId: null,
      isSuperAdmin: false,
      alive: true,
    };
    clients.add(client);

    let cleaned = false;
    const authTimeout = setTimeout(() => {
      if (!client.userId && ws.readyState === WebSocket.OPEN) {
        ws.close(4001, 'Authentication timeout');
      }
    }, WS_AUTH_TIMEOUT_MS);

    const cleanupClient = () => {
      if (cleaned) return;
      cleaned = true;
      clearTimeout(authTimeout);
      clients.delete(client);
      const count = ipSocketCounts.get(clientIp) || 0;
      if (count <= 1) {
        ipSocketCounts.delete(clientIp);
      } else {
        ipSocketCounts.set(clientIp, count - 1);
      }
    };

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; token?: string };
        if (msg.type === 'ping') {
          safeSend(ws, JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }
        if (msg.type === 'auth') {
          const token = typeof msg.token === 'string' ? msg.token.trim() : '';
          const userId = await verifySessionToken(token);
          if (!userId) {
            safeSend(ws, JSON.stringify({ type: 'auth:error', error: 'Unauthorized' }));
            return;
          }
          clearTimeout(authTimeout);
          client.userId = userId;
          client.isSuperAdmin = await isSuperAdmin(userId);
          safeSend(
            ws,
            JSON.stringify({
              type: 'auth:ok',
              userId,
              isSuperAdmin: client.isSuperAdmin,
              revision: getStoreRevision(),
              ts: Date.now(),
            })
          );
          // Immediately pitch current tickers on auth with zero wait
          const { pairs } = getAllTickers();
          if (pairs.length > 0) {
            safeSend(ws, JSON.stringify({ type: 'market:tickers', pairs, ts: Date.now() }));
          }
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', cleanupClient);
    ws.on('error', cleanupClient);
  });

  heartbeatTimer = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) {
        clients.delete(client);
        try {
          client.ws.terminate();
        } catch {
          // Ignore terminate error
        }
        continue;
      }
      client.alive = false;
      try {
        client.ws.ping();
      } catch {
        clients.delete(client);
      }
    }
  }, 25_000);
}

export function broadcastTickers(pairs: MarketPair[]): void {
  if (clients.size === 0 || pairs.length === 0) return;
  const serialized = JSON.stringify({
    type: 'market:tickers',
    pairs,
    ts: Date.now(),
  });
  for (const client of clients) {
    if (client.userId) {
      safeSend(client.ws, serialized);
    }
  }
}

export function broadcastStoreMutation(
  revision: number,
  affectedUserIds: string[],
  reason = 'mutation'
): void {
  if (clients.size === 0) return;
  const affectedSet = new Set(affectedUserIds);
  const memberPayload = JSON.stringify({
    type: 'state:updated',
    revision,
    reason,
    ts: Date.now(),
  });
  const adminPayload = JSON.stringify({
    type: 'admin:updated',
    revision,
    reason,
    ts: Date.now(),
  });

  for (const client of clients) {
    if (!client.userId) continue;
    if (affectedSet.size === 0 || affectedSet.has(client.userId)) {
      safeSend(client.ws, memberPayload);
    }
    if (client.isSuperAdmin) {
      safeSend(client.ws, adminPayload);
    }
  }
}

export function broadcastSupportCaseChange(affectedUserId?: string): void {
  if (clients.size === 0) return;
  const revision = getStoreRevision();
  const adminPayload = JSON.stringify({
    type: 'admin:updated',
    revision,
    reason: 'support_case',
    ts: Date.now(),
  });
  const memberPayload = JSON.stringify({
    type: 'support:updated',
    revision,
    ts: Date.now(),
  });

  for (const client of clients) {
    if (!client.userId) continue;
    if (client.isSuperAdmin) {
      safeSend(client.ws, adminPayload);
    }
    if (affectedUserId && client.userId === affectedUserId) {
      safeSend(client.ws, memberPayload);
    }
  }
}

export function shutdownRealtimeHub(): void {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  if (wss) {
    wss.close();
    wss = null;
  }
  clients.clear();
}

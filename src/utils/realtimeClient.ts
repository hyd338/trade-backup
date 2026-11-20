import type { MarketPair } from '../types/trading';
import { getStoredToken } from './api';

export interface RealtimeListeners {
  onTickers?: (pairs: MarketPair[]) => void;
  onStateUpdated?: (revision: number, reason?: string) => void;
  onAdminUpdated?: (revision: number, reason?: string) => void;
  onConnectedChange?: (connected: boolean) => void;
}

class TradeEngineRealtimeClient {
  private ws: WebSocket | null = null;
  private listeners: RealtimeListeners = {};
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempts = 0;
  private active = false;
  private connected = false;

  public isConnected(): boolean {
    return this.connected;
  }

  public start(listeners: RealtimeListeners): void {
    this.listeners = listeners;
    if (this.active && this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.active = true;
    this.reconnectAttempts = 0;
    this.connect();
  }

  public updateListeners(listeners: RealtimeListeners): void {
    this.listeners = listeners;
  }

  public stop(): void {
    this.active = false;
    this.setConnected(false);
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
  }

  private setConnected(val: boolean): void {
    if (this.connected !== val) {
      this.connected = val;
      this.listeners.onConnectedChange?.(val);
    }
  }

  private connect(): void {
    if (!this.active || typeof window === 'undefined') return;
    const token = getStoredToken();
    if (!token) return;

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/realtime`;

    try {
      const socket = new WebSocket(wsUrl);
      this.ws = socket;

      socket.onopen = () => {
        if (!this.active) {
          socket.close();
          return;
        }
        this.reconnectAttempts = 0;
        socket.send(JSON.stringify({ type: 'auth', token: getStoredToken() || token }));
        if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20_000);
      };

      socket.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data)) as {
            type?: string;
            pairs?: MarketPair[];
            revision?: number;
            reason?: string;
          };
          if (data.type === 'auth:ok') {
            this.setConnected(true);
            return;
          }
          if (data.type === 'market:tickers' && Array.isArray(data.pairs)) {
            this.listeners.onTickers?.(data.pairs);
            return;
          }
          if (data.type === 'state:updated') {
            this.listeners.onStateUpdated?.(data.revision ?? 0, data.reason);
            return;
          }
          if (data.type === 'admin:updated') {
            this.listeners.onAdminUpdated?.(data.revision ?? 0, data.reason);
            return;
          }
        } catch {
          // Ignore malformed push frames
        }
      };

      socket.onclose = () => {
        this.setConnected(false);
        if (this.pingTimer !== null) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.active) {
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // onclose will handle backoff reconnect cleanly
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (!this.active || this.reconnectTimer !== null) return;
    const delay = Math.min(15_000, 800 * Math.pow(1.6, this.reconnectAttempts)) + Math.floor(Math.random() * 400);
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }
}

export const realtimeClient = new TradeEngineRealtimeClient();

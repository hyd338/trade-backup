import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const CLIENT_ERROR_GUARD = Symbol('teClientErrorGuard');

export const isCloudSqlConfigured = (): boolean =>
  Boolean(
    process.env.SQL_HOST &&
      process.env.SQL_DB_NAME &&
      process.env.SQL_USER &&
      process.env.SQL_PASSWORD
  );

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'ECONNREFUSED',
  '57P01',
  '57P02',
  '57P03',
  '08003',
  '08006',
]);

export function isTransientPgError(err: unknown): boolean {
  let cur: unknown = err;
  for (let depth = 0; depth < 5 && cur && typeof cur === 'object'; depth += 1) {
    const rec = cur as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof rec.code === 'string' && TRANSIENT_PG_CODES.has(rec.code)) {
      return true;
    }
    if (typeof rec.message === 'string') {
      const msg = rec.message.toLowerCase();
      if (
        msg.includes('econnreset') ||
        msg.includes('connection terminated') ||
        msg.includes('socket hang up') ||
        msg.includes('client has encountered a connection error')
      ) {
        return true;
      }
    }
    cur = rec.cause;
  }
  return false;
}

function attachClientErrorGuard(client: PoolClient): void {
  const guarded = client as PoolClient & { [CLIENT_ERROR_GUARD]?: boolean };
  if (guarded[CLIENT_ERROR_GUARD]) return;
  guarded[CLIENT_ERROR_GUARD] = true;
  client.on('error', (err) => {
    if (!isTransientPgError(err)) {
      console.error('SQL pool client error:', err?.message || err);
    }
  });
}

export const createPool = () => {
  if (!isCloudSqlConfigured()) {
    return null as unknown as Pool;
  }
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 10,
      idleTimeoutMillis: 10_000,
      allowExitOnIdle: true,
      connectionTimeoutMillis: 15_000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10_000,
    });

    global._postgresPool.on('connect', (client) => {
      attachClientErrorGuard(client);
    });

    global._postgresPool.on('error', (err) => {
      if (!isTransientPgError(err)) {
        console.error('Unexpected SQL pool error:', err?.message || err);
      }
    });
  }
  return global._postgresPool;
};

export async function withPgRetry<T>(operation: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await operation();
    } catch (err) {
      if (attempt >= maxRetries || !isTransientPgError(err)) {
        throw err;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }
  }
}

type DrizzleDb = ReturnType<typeof drizzle<typeof schema>>;

function createMockDrizzleDb(): DrizzleDb {
  console.warn('[AI Studio] Cloud SQL not configured — using JSON/in-memory storage');
  const noOp = {
    findMany: async () => [],
    findFirst: async () => null,
    findUnique: async () => null,
    create: async (d?: { data?: unknown }) => d?.data ?? {},
    update: async (d?: { data?: unknown }) => d?.data ?? {},
    delete: async () => ({}),
  };
  const chainable = (): unknown =>
    new Proxy(() => Promise.resolve([]), {
      get: (_target, prop) => {
        if (prop === 'then') return undefined;
        return chainable();
      },
      apply: () => Promise.resolve([]),
    });
  return new Proxy({} as DrizzleDb, {
    get: (_target, prop) => {
      if (prop === 'query') {
        return new Proxy({}, { get: () => noOp });
      }
      if (prop === 'transaction') {
        return async (cb: (tx: DrizzleDb) => Promise<unknown>) => cb(createMockDrizzleDb());
      }
      return chainable();
    },
  });
}

let db: DrizzleDb;
if (isCloudSqlConfigured()) {
  try {
    const pool = createPool();
    db = drizzle(pool, { schema });
  } catch {
    db = createMockDrizzleDb();
  }
} else {
  db = createMockDrizzleDb();
}
export { db };

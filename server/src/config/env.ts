import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export interface ServerConfig {
  port: number;
  corsOrigins: string[];
  db: {
    host: string;
    port: number;
    user: string;
    password: string;
    database: string;
  };
  authSecret: string;
  tokenTtlHours: number;
  seedAdminPassword: string;
  seedCsoPassword: string;
  seedAgentPassword: string;
  syncCacheTtlMs: number;
  schedulerEnabled: boolean;
}

export function loadServerConfig(): ServerConfig {
  const port = Number(process.env.PORT ?? 3001);
  const dbPort = Number(process.env.DB_PORT ?? 3306);
  const authSecret = process.env.AUTH_SECRET?.trim() || 'dev-local-only-secret-change-in-production';

  return {
    port: Number.isFinite(port) && port > 0 ? port : 3001,
    corsOrigins: (
      process.env.CORS_ORIGIN ??
      'http://localhost:5173,http://localhost:4173,http://127.0.0.1:5173,http://127.0.0.1:4173'
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    db: {
      host: process.env.DB_HOST?.trim() || '127.0.0.1',
      port: Number.isFinite(dbPort) && dbPort > 0 ? dbPort : 3306,
      user: process.env.DB_USER?.trim() || 'root',
      password: process.env.DB_PASSWORD ?? '',
      database: process.env.DB_NAME?.trim() || 'eskal_sheets',
    },
    authSecret,
    tokenTtlHours: Math.max(1, Number(process.env.TOKEN_TTL_HOURS ?? 12)),
    seedAdminPassword: process.env.SEED_ADMIN_PASSWORD?.trim() || 'admin123',
    seedCsoPassword: process.env.SEED_CSO_PASSWORD?.trim() || 'cso123',
    seedAgentPassword: process.env.SEED_AGENT_PASSWORD?.trim() || 'agent123',
    syncCacheTtlMs: Math.max(1000, Number(process.env.SYNC_CACHE_TTL_MS ?? 10000)),
    schedulerEnabled: process.env.SCHEDULER_ENABLED !== 'false',
  };
}

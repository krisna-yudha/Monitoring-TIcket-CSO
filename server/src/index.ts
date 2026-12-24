import { createApp } from './app.js';
import { loadServerConfig } from './config/env.js';
import { createDatabaseHandle } from './db/database.js';
import { CxRepository } from './repositories/cxRepository.js';
import { SpreadsheetRepository } from './repositories/spreadsheetRepository.js';
import { UserRepository } from './repositories/userRepository.js';
import { WorksheetCacheService } from './services/cacheService.js';
import { SpreadsheetSyncService } from './services/spreadsheetSyncService.js';

async function bootstrap() {
  const config = loadServerConfig();
  const db = createDatabaseHandle(config);

  await db.initSchemaAndSeed();

  const userRepo = new UserRepository(db.pool);
  const spreadsheetRepo = new SpreadsheetRepository(db.pool);
  const cxRepo = new CxRepository(db.pool);
  const cache = new WorksheetCacheService(config.syncCacheTtlMs);
  const syncService = new SpreadsheetSyncService(spreadsheetRepo, cache);

  const runCxRetentionCleanup = async () => {
    try {
      const res = await cxRepo.cleanupExpiredBatches();
      if (res.purgedTicketsCount > 0 || res.deletedBatchesCount > 0) {
        console.log(
          `[CX Retention] Cleaned ${res.purgedTicketsCount} expired non-distributed/eliminated ticket(s), removed ${res.deletedBatchesCount} empty batch(es) before ${res.cutoffIso}.`,
        );
      }
    } catch (err) {
      console.error('[CX Retention] Failed to run daily batch cleanup:', err);
    }
  };

  await runCxRetentionCleanup();

  if (config.schedulerEnabled) {
    syncService.startScheduler();
  }

  const cxRetentionTimer = config.schedulerEnabled
    ? setInterval(() => void runCxRetentionCleanup(), 5 * 60 * 1000)
    : null;

  const app = createApp({
    config,
    userRepo,
    spreadsheetRepo,
    cxRepo,
    syncService,
    cache,
  });

  const server = app.listen(config.port, () => {
    console.log(`[SheetSync API] Server listening on http://localhost:${config.port}`);
    console.log(
      `[SheetSync API] MariaDB/MySQL connected (${config.db.host}:${config.db.port}/${config.db.database})`,
    );
  });

  const shutdown = async () => {
    if (cxRetentionTimer) clearInterval(cxRetentionTimer);
    syncService.stopScheduler();
    server.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[SheetSync API] Failed to start server:', err);
  process.exit(1);
});

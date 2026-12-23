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

  if (config.schedulerEnabled) {
    syncService.startScheduler();
  }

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

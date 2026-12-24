import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { ServerConfig } from './config/env.js';
import type { CxRepository } from './repositories/cxRepository.js';
import type { SpreadsheetRepository } from './repositories/spreadsheetRepository.js';
import type { UserRepository } from './repositories/userRepository.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createCxRoutes } from './routes/cxRoutes.js';
import { createDashboardRoutes } from './routes/dashboardRoutes.js';
import { createSpreadsheetRoutes } from './routes/spreadsheetRoutes.js';
import { createUserRoutes } from './routes/userRoutes.js';
import type { WorksheetCacheService } from './services/cacheService.js';
import { SpreadsheetBackendError } from './services/googleSheetsService.js';
import type { SpreadsheetSyncService } from './services/spreadsheetSyncService.js';

export interface AppDependencies {
  config: ServerConfig;
  userRepo: UserRepository;
  spreadsheetRepo: SpreadsheetRepository;
  cxRepo?: CxRepository;
  syncService: SpreadsheetSyncService;
  cache: WorksheetCacheService;
}

export function createApp(deps: AppDependencies) {
  const app = express();

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || deps.config.corsOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(new Error('Origin not allowed by CORS policy'));
        }
      },
      credentials: false,
    }),
  );

  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'eskal-sheets-server',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', createAuthRoutes(deps.userRepo, deps.config, deps.cxRepo));
  app.use('/api/users', createUserRoutes(deps.userRepo, deps.config));
  if (deps.cxRepo) {
    app.use('/api/cx', createCxRoutes(deps.cxRepo, deps.userRepo, deps.config));
  }
  app.use(
    '/api/spreadsheets',
    createSpreadsheetRoutes(
      deps.spreadsheetRepo,
      deps.userRepo,
      deps.syncService,
      deps.cache,
      deps.config,
    ),
  );
  app.use('/api', createDashboardRoutes(deps.spreadsheetRepo, deps.userRepo, deps.config));

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SpreadsheetBackendError) {
      res.status(err.httpStatus ?? 400).json({
        error: err.toErrorDetails(),
      });
      return;
    }

    const message = err instanceof Error ? err.message : 'Internal server error';
    const isCors = message === 'Origin not allowed by CORS policy';
    res.status(isCors ? 403 : 500).json({
      error: {
        code: isCors ? 'CORS_FORBIDDEN' : 'INTERNAL_SERVER_ERROR',
        message,
      },
    });
  });

  return app;
}

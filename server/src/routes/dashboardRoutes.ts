import { Router } from 'express';
import type { ServerConfig } from '../config/env.js';
import { createAuthMiddleware, requireRole } from '../middleware/authMiddleware.js';
import type { SpreadsheetRepository } from '../repositories/spreadsheetRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import type { DashboardMonitoringConfig } from '../types/domain.js';

export function createDashboardRoutes(
  repo: SpreadsheetRepository,
  userRepo: UserRepository,
  config: ServerConfig,
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config.authSecret, userRepo);

  router.use(requireAuth);

  router.get('/dashboard/config', async (_req, res, next) => {
    try {
      const dashboardConfig = await repo.getDashboardConfig();
      res.json({ config: dashboardConfig });
    } catch (err) {
      next(err);
    }
  });

  router.put('/dashboard/config', requireRole('admin'), async (req, res, next) => {
    try {
      const current = await repo.getDashboardConfig();
      const nextPanels = Array.isArray(req.body?.panels) && req.body.panels.length === 2
        ? ([
            { ...current.panels[0], ...req.body.panels[0], id: 'left' as const },
            { ...current.panels[1], ...req.body.panels[1], id: 'right' as const },
          ] as DashboardMonitoringConfig['panels'])
        : current.panels;

      const updated = await repo.saveDashboardConfig({
        title: typeof req.body?.title === 'string' ? req.body.title : current.title,
        subtitle: typeof req.body?.subtitle === 'string' ? req.body.subtitle : current.subtitle,
        layoutMode:
          req.body?.layoutMode === 'single' || req.body?.layoutMode === 'split'
            ? req.body.layoutMode
            : current.layoutMode,
        panels: nextPanels,
      });

      res.json({ config: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get('/sync-logs', requireRole('admin'), async (req, res, next) => {
    try {
      const limit = Number(req.query.limit ?? 50);
      const logs = await repo.listSyncLogs(Number.isFinite(limit) ? limit : 50);
      res.json({ logs });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/sync-logs', requireRole('admin'), async (_req, res, next) => {
    try {
      await repo.clearSyncLogs();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

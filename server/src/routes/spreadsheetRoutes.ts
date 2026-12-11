import { Router } from 'express';
import type { ServerConfig } from '../config/env.js';
import { createAuthMiddleware, requireRole } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../middleware/rateLimitMiddleware.js';
import type { SpreadsheetRepository } from '../repositories/spreadsheetRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import type { WorksheetCacheService } from '../services/cacheService.js';
import { parseGoogleSpreadsheetUrl, SpreadsheetBackendError } from '../services/googleSheetsService.js';
import type { SpreadsheetSyncService } from '../services/spreadsheetSyncService.js';
import type { CsvTransportMode, DashboardMonitoringConfig, FilterOperator, WorksheetTab } from '../types/domain.js';

export function createSpreadsheetRoutes(
  repo: SpreadsheetRepository,
  userRepo: UserRepository,
  syncService: SpreadsheetSyncService,
  cache: WorksheetCacheService,
  config: ServerConfig,
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config.authSecret, userRepo);
  const syncLimiter = createRateLimiter({ windowMs: 60_000, max: 60 });

  router.use(requireAuth);

  // GET /api/spreadsheets
  router.get('/', async (_req, res, next) => {
    try {
      const spreadsheets = await repo.listSpreadsheets();
      res.json({ spreadsheets });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/spreadsheets (Admin only)
  router.post('/', requireRole('admin'), syncLimiter, async (req, res, next) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      const syncIntervalSeconds = Number(req.body?.syncIntervalSeconds ?? 15);
      const autoSyncEnabled = req.body?.autoSyncEnabled !== false;
      const preferredTransport: CsvTransportMode =
        req.body?.preferredTransport === 'gviz' ? 'gviz' : 'export';

      const connection = await syncService.registerSpreadsheet({
        url,
        syncIntervalSeconds,
        autoSyncEnabled,
        preferredTransport,
      });

      res.status(201).json({ spreadsheet: connection });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/spreadsheets/:id
  router.get('/:id', async (req, res, next) => {
    try {
      const spreadsheet = await repo.getSpreadsheetById(String(req.params.id ?? ''));
      if (!spreadsheet) {
        res.status(404).json({
          error: { code: 'SPREADSHEET_NOT_FOUND', message: 'Spreadsheet tidak ditemukan.' },
        });
        return;
      }
      res.json({ spreadsheet });
    } catch (err) {
      next(err);
    }
  });

  // PATCH /api/spreadsheets/:id (Admin only)
  router.patch('/:id', requireRole('admin'), async (req, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const updates: {
        title?: string;
        activeWorksheetId?: string;
        syncIntervalSeconds?: number;
        autoSyncEnabled?: boolean;
        preferredTransport?: CsvTransportMode;
      } = {};

      if (typeof req.body?.title === 'string') updates.title = req.body.title;
      if (typeof req.body?.activeWorksheetId === 'string') {
        updates.activeWorksheetId = req.body.activeWorksheetId;
      }
      if (req.body?.syncIntervalSeconds !== undefined) {
        updates.syncIntervalSeconds = Number(req.body.syncIntervalSeconds);
      }
      if (typeof req.body?.autoSyncEnabled === 'boolean') {
        updates.autoSyncEnabled = req.body.autoSyncEnabled;
      }
      if (req.body?.preferredTransport === 'export' || req.body?.preferredTransport === 'gviz') {
        updates.preferredTransport = req.body.preferredTransport;
      }

      const updated = await repo.updateSpreadsheetSettings(id, updates);
      if (!updated) {
        res.status(404).json({
          error: { code: 'SPREADSHEET_NOT_FOUND', message: 'Spreadsheet tidak ditemukan.' },
        });
        return;
      }
      res.json({ spreadsheet: updated });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/spreadsheets/:id/worksheets
  router.get('/:id/worksheets', async (req, res, next) => {
    try {
      const spreadsheet = await repo.getSpreadsheetById(String(req.params.id ?? ''));
      if (!spreadsheet) {
        res.status(404).json({
          error: { code: 'SPREADSHEET_NOT_FOUND', message: 'Spreadsheet tidak ditemukan.' },
        });
        return;
      }
      res.json({ worksheets: spreadsheet.worksheets });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/spreadsheets/:id/worksheets (Admin only)
  router.post('/:id/worksheets', requireRole('admin'), async (req, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const conn = await repo.getSpreadsheetById(id);
      if (!conn) {
        res.status(404).json({
          error: { code: 'SPREADSHEET_NOT_FOUND', message: 'Spreadsheet tidak ditemukan.' },
        });
        return;
      }

      const mode = req.body?.mode as 'gid' | 'name' | 'url';
      const customTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
      let newTab: WorksheetTab;

      if (mode === 'url') {
        const parsed = parseGoogleSpreadsheetUrl(String(req.body?.tabUrl ?? ''));
        if (parsed.spreadsheetId !== conn.spreadsheetId) {
          throw new SpreadsheetBackendError({
            code: 'INVALID_URL',
            message: 'URL tab berasal dari spreadsheet yang berbeda.',
            details: 'Pastikan URL berasal dari spreadsheet yang sama.',
            httpStatus: 400,
          });
        }
        const tabId =
          parsed.sheetName && !parsed.gid ? `sheet:${parsed.sheetName}` : `gid:${parsed.gid}`;
        newTab = {
          id: tabId,
          gid: parsed.gid || undefined,
          sheetName: parsed.sheetName,
          title: customTitle || parsed.sheetName || `Worksheet (GID ${parsed.gid})`,
          source: 'manual',
        };
      } else if (mode === 'name') {
        const sheetName = String(req.body?.sheetName ?? '').trim();
        if (!sheetName) {
          throw new SpreadsheetBackendError({
            code: 'WORKSHEET_NOT_FOUND',
            message: 'Nama tab worksheet wajib diisi.',
            details: 'Masukkan nama tab worksheet persis seperti di Google Sheets.',
            httpStatus: 400,
          });
        }
        newTab = {
          id: `sheet:${sheetName}`,
          sheetName,
          title: customTitle || sheetName,
          source: 'manual',
        };
      } else {
        const gid = String(req.body?.gid ?? '').trim();
        if (!/^-?\d+$/.test(gid)) {
          throw new SpreadsheetBackendError({
            code: 'WORKSHEET_NOT_FOUND',
            message: 'GID worksheet harus berupa angka.',
            details: 'Contoh GID: 0 atau 123456789.',
            httpStatus: 400,
          });
        }
        newTab = {
          id: `gid:${gid}`,
          gid,
          title: customTitle || `Worksheet (GID ${gid})`,
          source: 'manual',
        };
      }

      await repo.addOrUpdateWorksheet(conn.id, newTab);
      await repo.updateSpreadsheetSettings(conn.id, { activeWorksheetId: newTab.id });
      const syncResult = await syncService.syncWorksheet(conn.id, newTab.id, 'worksheet_change');
      res.status(201).json({
        spreadsheet: syncResult.connection,
        worksheet: newTab,
        error: syncResult.error ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/spreadsheets/:id/worksheets/:worksheetKey (Admin only)
  router.delete('/:id/worksheets/:worksheetKey', requireRole('admin'), async (req, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const worksheetKey = String(req.params.worksheetKey ?? '');
      const conn = await repo.getSpreadsheetById(id);
      if (!conn) {
        res.status(404).json({
          error: { code: 'SPREADSHEET_NOT_FOUND', message: 'Spreadsheet tidak ditemukan.' },
        });
        return;
      }
      if (conn.worksheets.length <= 1) {
        res.status(400).json({
          error: { code: 'LAST_WORKSHEET', message: 'Minimal harus ada 1 worksheet.' },
        });
        return;
      }
      await repo.removeWorksheet(id, worksheetKey);
      cache.invalidateWorksheet(id, worksheetKey);
      const remaining = conn.worksheets.filter((w) => w.id !== worksheetKey);
      if (conn.activeWorksheetId === worksheetKey && remaining[0]) {
        await repo.updateSpreadsheetSettings(id, { activeWorksheetId: remaining[0].id });
      }
      const dashCfg = await repo.getDashboardConfig();
      if (dashCfg.panels.some((p) => p.connectionId === id && p.worksheetId === worksheetKey)) {
        const cleanedPanels = dashCfg.panels.map((p) =>
          p.connectionId === id && p.worksheetId === worksheetKey
            ? { ...p, worksheetId: remaining[0]?.id ?? null }
            : p,
        ) as DashboardMonitoringConfig['panels'];
        await repo.saveDashboardConfig({ ...dashCfg, panels: cleanedPanels });
      }
      const updated = await repo.getSpreadsheetById(id);
      res.json({ spreadsheet: updated });
    } catch (err) {
      next(err);
    }
  });

  // POST /api/spreadsheets/:id/discover (Admin only)
  router.post('/:id/discover', requireRole('admin'), async (req, res, next) => {
    try {
      const spreadsheet = await syncService.discoverWorksheetsForConnection(
        String(req.params.id ?? ''),
      );
      res.json({ spreadsheet });
    } catch (err) {
      next(err);
    }
  });

  // GET /api/spreadsheets/:id/data (Admin & CSO - server-side search, filter, sort, pagination)
  router.get('/:id/data', async (req, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const worksheetId =
        typeof req.query.worksheetId === 'string' ? req.query.worksheetId : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const operator = (
        typeof req.query.operator === 'string' ? req.query.operator : 'contains'
      ) as FilterOperator;
      const column = typeof req.query.column === 'string' ? req.query.column : undefined;
      const dateFilter = req.query.dateFilter === 'today' ? 'today' : 'all';
      const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined;
      const sortDir =
        req.query.sortDir === 'asc' || req.query.sortDir === 'desc'
          ? req.query.sortDir
          : undefined;
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 25);

      let columnFilters: Array<{ columnKey: string; value: string }> = [];
      if (typeof req.query.columnFilters === 'string' && req.query.columnFilters.trim()) {
        try {
          const parsed = JSON.parse(req.query.columnFilters);
          if (Array.isArray(parsed)) {
            columnFilters = parsed.filter(
              (f) => f && typeof f.columnKey === 'string' && typeof f.value === 'string',
            );
          }
        } catch {
          // ignore malformed filter JSON
        }
      }

      const data = await syncService.queryWorksheetData({
        spreadsheetId: id,
        worksheetId,
        q,
        operator,
        column,
        columnFilters,
        dateFilter,
        sortBy,
        sortDir,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      });

      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  // POST /api/spreadsheets/:id/sync
  router.post('/:id/sync', syncLimiter, async (req, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const worksheetId =
        typeof req.body?.worksheetId === 'string' ? req.body.worksheetId : undefined;
      const trigger = req.body?.trigger === 'worksheet_change' ? 'worksheet_change' : 'manual';
      const updateActiveWorksheet = req.body?.updateActiveWorksheet !== false;

      const result = await syncService.syncWorksheet(id, worksheetId, trigger, {
        updateActiveWorksheet,
      });

      res.json({
        ok: result.ok,
        spreadsheet: result.connection,
        error: result.error ?? null,
      });
    } catch (err) {
      next(err);
    }
  });

  // DELETE /api/spreadsheets/:id (Admin only)
  router.delete('/:id', requireRole('admin'), async (req, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const deleted = await repo.deleteSpreadsheet(id);
      if (!deleted) {
        res.status(404).json({
          error: { code: 'SPREADSHEET_NOT_FOUND', message: 'Spreadsheet tidak ditemukan.' },
        });
        return;
      }
      cache.invalidateConnection(id);
      const dashCfg = await repo.getDashboardConfig();
      if (dashCfg.panels.some((p) => p.connectionId === id)) {
        const cleanedPanels = dashCfg.panels.map((p) =>
          p.connectionId === id ? { ...p, connectionId: null, worksheetId: null } : p,
        ) as DashboardMonitoringConfig['panels'];
        await repo.saveDashboardConfig({ ...dashCfg, panels: cleanedPanels });
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

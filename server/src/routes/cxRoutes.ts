import { Router } from 'express';
import multer from 'multer';
import type { ServerConfig } from '../config/env.js';
import {
  createAuthMiddleware,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/authMiddleware.js';
import { CxRepository, CxRepositoryError } from '../repositories/cxRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import type { NextFunction, Request, Response } from 'express';
import { evaluateCxElimination } from '../services/cxEliminationService.js';
import {
  buildCxResultsCsv,
  buildCxResultsWorkbook,
  buildCxShiftReportWorkbook,
  buildDefaultFrdEliminationConfig,
  buildMyIconVoipSurveyCsv,
  buildMyIconVoipSurveyWorkbook,
  combineParsedExcelWorksheets,
  parseXlsxBuffer,
  type CxShiftReportExportPayload,
} from '../services/cxExcelService.js';
import type {
  CxCallOutcome,
  CxCallStatus,
  CxColumnMapping,
  CxConformityStatus,
  CxDistributionMode,
  CxEliminationConfig,
  CxGangguanFormAnswers,
  CxMyIconContactedMetricSource,
  CxMyIconVoipFormAnswers,
  CxMyIconVoipSatisfactionStatus,
  CxNsFollowupFilter,
  CxReassignMode,
  CxSamplingConfig,
  CxServiceType,
  CxShiftReportScope,
} from '../types/domain.js';

function normalizeFormAnswers(raw: unknown): CxGangguanFormAnswers | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const src = raw as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'tindakLanjutNs' && Array.isArray(v)) {
      cleaned[k] = v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    } else if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed) cleaned[k] = trimmed;
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      cleaned[k] = v;
    }
  }
  return Object.keys(cleaned).length > 0 ? (cleaned as CxGangguanFormAnswers) : null;
}

function normalizeMyIconVoipFormAnswers(raw: unknown): CxMyIconVoipFormAnswers {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const src = raw as Record<string, unknown>;
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(src)) {
    if (k === 'tindakLanjutAdvanceSolver' && Array.isArray(v)) {
      cleaned[k] = v.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    } else if (typeof v === 'string') {
      const trimmed = v.trim();
      if (trimmed) cleaned[k] = trimmed;
    }
  }
  return cleaned as CxMyIconVoipFormAnswers;
}

function parseNsFollowupFilter(raw: unknown): CxNsFollowupFilter | undefined {
  if (
    raw === 'outbound_call' ||
    raw === 'wa_myicon' ||
    raw === 'perlu_ns' ||
    raw === 'tidak_perlu' ||
    raw === 'none'
  ) {
    return raw;
  }
  return undefined;
}

function parseMyIconSatisfactionFilter(
  raw: unknown,
): CxMyIconVoipSatisfactionStatus | 'none' | undefined {
  if (raw === 'puas' || raw === 'tidak_puas' || raw === 'none') {
    return raw;
  }
  return undefined;
}

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

const ALLOWED_EXT_RE = /\.(xlsx|xls|csv|tsv)$/i;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const isAllowedExt = ALLOWED_EXT_RE.test(file.originalname);
    const allowedMime =
      file.mimetype ===
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
      file.mimetype === 'application/vnd.ms-excel' ||
      file.mimetype === 'text/csv' ||
      file.mimetype === 'text/tab-separated-values' ||
      file.mimetype === 'text/plain' ||
      file.mimetype === 'application/octet-stream' ||
      file.mimetype === 'application/zip';

    if (!isAllowedExt && !allowedMime) {
      cb(
        new CxRepositoryError(
          400,
          'INVALID_FILE_TYPE',
          'Hanya file .xlsx, .xls, .csv, atau .tsv yang didukung.',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

const uploadFields = upload.fields([
  { name: 'files', maxCount: 5 },
  { name: 'file', maxCount: 5 },
]);

function extractUploadedFiles(req: Request): Express.Multer.File[] {
  const list: Express.Multer.File[] = [];
  if (req.file) {
    list.push(req.file);
  }
  if (Array.isArray(req.files)) {
    list.push(...req.files);
  } else if (req.files && typeof req.files === 'object') {
    const fileMap = req.files as Record<string, Express.Multer.File[]>;
    if (Array.isArray(fileMap.files)) list.push(...fileMap.files);
    if (Array.isArray(fileMap.file)) list.push(...fileMap.file);
  }
  return list;
}

const DEFAULT_ELIMINATION_CONFIG: CxEliminationConfig = {
  dedupeByKeys: [],
  requiredNonEmptyKeys: [],
  filterMode: 'eliminate_matching',
  filterRules: [],
};

function parseJsonBodyField<T>(raw: unknown, fallback: T): T {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  if (typeof raw === 'object') {
    return raw as T;
  }
  return fallback;
}

function normalizeTargetMap(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) {
      out[k] = Math.round(n);
    }
  }
  return out;
}

function normalizeSamplingConfig(raw: unknown): CxSamplingConfig | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const parsed = raw as Partial<CxSamplingConfig>;
  return {
    enabled: Boolean(parsed.enabled),
    sbuColumnKey: typeof parsed.sbuColumnKey === 'string' ? parsed.sbuColumnKey : null,
    seed: typeof parsed.seed === 'string' && parsed.seed.trim() ? parsed.seed.trim().slice(0, 64) : undefined,
    aktivasiTargets: normalizeTargetMap(parsed.aktivasiTargets),
    gangguanTargets: normalizeTargetMap(parsed.gangguanTargets),
  };
}

function normalizeEliminationConfig(raw: unknown): CxEliminationConfig {
  const parsed = parseJsonBodyField<Partial<CxEliminationConfig>>(raw, DEFAULT_ELIMINATION_CONFIG);
  const samplingConfig = normalizeSamplingConfig(parsed.samplingConfig);
  return {
    dedupeByKeys: Array.isArray(parsed.dedupeByKeys)
      ? parsed.dedupeByKeys.filter((v): v is string => typeof v === 'string')
      : [],
    requiredNonEmptyKeys: Array.isArray(parsed.requiredNonEmptyKeys)
      ? parsed.requiredNonEmptyKeys.filter((v): v is string => typeof v === 'string')
      : [],
    filterMode:
      parsed.filterMode === 'keep_only_matching' ? 'keep_only_matching' : 'eliminate_matching',
    filterRules: Array.isArray(parsed.filterRules) ? parsed.filterRules : [],
    ...(samplingConfig ? { samplingConfig } : {}),
  };
}

function normalizeColumnMapping(raw: unknown): CxColumnMapping {
  const parsed = parseJsonBodyField<CxColumnMapping>(raw, {});
  return {
    ticketNoKey: typeof parsed.ticketNoKey === 'string' ? parsed.ticketNoKey : null,
    customerNameKey: typeof parsed.customerNameKey === 'string' ? parsed.customerNameKey : null,
    customerPhoneKey: typeof parsed.customerPhoneKey === 'string' ? parsed.customerPhoneKey : null,
    categoryKey: typeof parsed.categoryKey === 'string' ? parsed.categoryKey : null,
    dateKey: typeof parsed.dateKey === 'string' ? parsed.dateKey : null,
  };
}

export function createCxRoutes(
  cxRepo: CxRepository,
  userRepo: UserRepository,
  config: ServerConfig,
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config.authSecret, userRepo);

  router.use(requireAuth, requireRole('agent', 'team_leader', 'admin'));
const requireCxSupervisor = requireRole('team_leader', 'admin');

  const requireAgentReady = (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ) => {
    if (req.user?.role === 'agent' && !req.isOnDuty) {
      res.status(403).json({
        error: {
          code: 'AGENT_NOT_READY',
          message:
            'Akun Anda berstatus Belum Ready (Off-Duty). Aktifkan Ready Akun terlebih dahulu untuk melakukan pekerjaan CX.',
        },
      });
      return;
    }
    next();
  };

  // --- Duty & Agent Statuses ---
  router.get('/agents', async (req, res, next) => {
    try {
      const batchId = typeof req.query.batchId === 'string' ? req.query.batchId : undefined;
      const agents = await cxRepo.listAgentStatuses({ batchId });
      res.json({ agents });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/duty', async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user || req.user.role !== 'agent') {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'Hanya akun Agent CX yang dapat mengubah status On-Duty pribadinya.',
          },
        });
        return;
      }
      if (typeof req.body?.isOnDuty !== 'boolean') {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Field isOnDuty (boolean) wajib diisi.' },
        });
        return;
      }
      const previous = await userRepo.findById(req.user.sub);
      const user = await userRepo.updateDutyStatus(req.user.sub, req.body.isOnDuty);
      if (!user) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Akun tidak ditemukan.' } });
        return;
      }
      if (previous && previous.isOnDuty !== req.body.isOnDuty && cxRepo.recordAgentActivity) {
        try {
          await cxRepo.recordAgentActivity({
            agentUserId: user.id,
            agentName: user.name,
            agentUsername: user.username,
            eventType: req.body.isOnDuty ? 'on_duty' : 'end_shift',
            actorUserId: user.id,
            actorName: user.name,
            note: req.body.isOnDuty
              ? 'Mulai On-Duty (Ready Akun)'
              : 'Mengakhiri shift (Off-Duty)',
          });
        } catch {
          // Do not block duty transition on audit log write failures.
        }
      }
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/agents/:id/duty', async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetId = String(req.params.id ?? '');
      const canManageAllAgents =
        req.user?.role === 'admin' || req.user?.role === 'team_leader';
      if (!canManageAllAgents && req.user?.sub !== targetId) {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'Anda hanya dapat mengubah status On-Duty akun Anda sendiri.',
          },
        });
        return;
      }
      if (typeof req.body?.isOnDuty !== 'boolean') {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Field isOnDuty (boolean) wajib diisi.' },
        });
        return;
      }
      const targetUser = await userRepo.findById(targetId);
      if (!targetUser || targetUser.role !== 'agent') {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Agent CX tidak ditemukan.' },
        });
        return;
      }
      const user = await userRepo.updateDutyStatus(targetId, req.body.isOnDuty);
      if (user && targetUser.isOnDuty !== req.body.isOnDuty && cxRepo.recordAgentActivity) {
        try {
          const actorUser =
            req.user?.sub && req.user.sub !== targetId
              ? await userRepo.findById(req.user.sub)
              : user;
          const bySupervisor = req.user?.sub !== targetId;
          const supervisorLabel =
            req.user?.role === 'team_leader' ? 'Team Leader CX' : 'Admin';
          await cxRepo.recordAgentActivity({
            agentUserId: user.id,
            agentName: user.name,
            agentUsername: user.username,
            eventType: req.body.isOnDuty ? 'on_duty' : 'end_shift',
            actorUserId: req.user?.sub ?? user.id,
            actorName: actorUser?.name ?? req.user?.username ?? user.name,
            note: bySupervisor
              ? req.body.isOnDuty
                ? `On-Duty diaktifkan oleh ${supervisorLabel}`
                : `End shift ditetapkan oleh ${supervisorLabel}`
              : req.body.isOnDuty
                ? 'Mulai On-Duty (Ready Akun)'
                : 'Mengakhiri shift (Off-Duty)',
          });
        } catch {
          // Ignore non-critical activity log write error.
        }
      }
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  // --- Upload Preview & Batches ---
  router.post(
    '/upload/preview',
    requireCxSupervisor,
    uploadFields,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const uploadedFiles = extractUploadedFiles(req);
        if (uploadedFiles.length === 0) {
          res.status(400).json({
            error: { code: 'FILE_REQUIRED', message: 'Minimal 1 file .xlsx / .xls wajib dipilih.' },
          });
          return;
        }

        const requestedSheets = parseJsonBodyField<Array<string | undefined>>(
          req.body?.sheetNames,
          [],
        );
        const fallbackSheet =
          typeof req.body?.sheetName === 'string' && req.body.sheetName.trim()
            ? req.body.sheetName.trim()
            : undefined;

        const parsedInputs = [];
        const fileSummaries = [];

        for (let i = 0; i < uploadedFiles.length; i += 1) {
          const file = uploadedFiles[i]!;
          const sheetHint = requestedSheets[i] || (uploadedFiles.length === 1 ? fallbackSheet : undefined);
          const parsed = await parseXlsxBuffer(file.buffer, sheetHint);
          if (parsed.columns.length === 0 || parsed.rows.length === 0) {
            res.status(400).json({
              error: {
                code: 'EMPTY_EXCEL',
                message: `File "${file.originalname}" kosong atau tidak memiliki baris data.`,
              },
            });
            return;
          }
          parsedInputs.push({ fileName: file.originalname, parsed });
          fileSummaries.push({
            fileName: file.originalname,
            sheetNames: parsed.sheetNames,
            activeSheetName: parsed.activeSheetName,
            rowCount: parsed.rows.length,
            columnCount: parsed.columns.length,
          });
        }

        const combined = combineParsedExcelWorksheets(parsedInputs);
        const uniqueValues: Record<string, string[]> = {};
        for (const col of combined.columns) {
          const vals = new Set<string>();
          for (const row of combined.rows) {
            const v = (row.cells[col.key] ?? '').trim();
            if (v) vals.add(v);
            if (vals.size >= 80) break;
          }
          uniqueValues[col.key] = Array.from(vals).sort((a, b) => a.localeCompare(b));
        }

        const combinedFileName = uploadedFiles
          .map((f) => f.originalname)
          .join(' + ')
          .slice(0, 250);

        const targetConfig = await cxRepo.getSbuTargetConfig();
        const defaultSuggestedConfig = buildDefaultFrdEliminationConfig(
          combined.columns,
          targetConfig,
          combined.rows,
        );
        const requestedConfig =
          req.body?.eliminationConfig !== undefined
            ? normalizeEliminationConfig(req.body.eliminationConfig)
            : null;
        const suggestedEliminationConfig = requestedConfig
          ? {
              ...requestedConfig,
              samplingConfig:
                requestedConfig.samplingConfig ?? defaultSuggestedConfig.samplingConfig,
            }
          : defaultSuggestedConfig;

        const occupiedTicketNos = await cxRepo.getOccupiedTicketNos();
        const suggestedEliminationSummary = evaluateCxElimination(
          combined.rows,
          combined.columns,
          suggestedEliminationConfig,
          occupiedTicketNos,
        );

        // Return sampled eligible rows (up to 450) when sampling is active so Team Leader
        // can inspect the exact ~200 Gangguan + ~200 Aktivasi preview before saving.
        const previewRows = suggestedEliminationSummary.samplingSummary?.enabled
          ? suggestedEliminationSummary.rows
              .filter((r) => !r.isEliminated)
              .slice(0, 450)
              .map((r) => ({ rowNumber: r.rowNumber, cells: r.cells }))
          : parsedInputs.length > 1
            ? [
                ...combined.rows.slice(0, 10),
                ...combined.rows.slice(
                  parsedInputs[0]!.parsed.rows.length,
                  parsedInputs[0]!.parsed.rows.length + 10,
                ),
              ]
            : combined.rows.slice(0, 20);

        res.json({
          fileName: combinedFileName,
          files: fileSummaries,
          sheetNames: combined.sheetNames,
          activeSheetName: combined.activeSheetName,
          columns: combined.columns,
          suggestedMapping: combined.suggestedMapping,
          suggestedEliminationConfig,
          suggestedEliminationSummary: {
            totalRows: suggestedEliminationSummary.totalRows,
            eligibleCount: suggestedEliminationSummary.eligibleCount,
            eliminatedCount: suggestedEliminationSummary.eliminatedCount,
            autoEliminatedRedundantCount:
              suggestedEliminationSummary.autoEliminatedRedundantCount ?? 0,
          },
          ...(suggestedEliminationSummary.samplingSummary
            ? { samplingSummary: suggestedEliminationSummary.samplingSummary }
            : {}),
          totalRows: combined.rows.length,
          previewRows,
          uniqueValues,
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/batches', requireCxSupervisor, uploadFields, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const uploadedFiles = extractUploadedFiles(req);
      if (uploadedFiles.length === 0) {
        res.status(400).json({
          error: { code: 'FILE_REQUIRED', message: 'Minimal 1 file .xlsx / .xls wajib dipilih.' },
        });
        return;
      }

      const requestedSheets = parseJsonBodyField<Array<string | undefined>>(
        req.body?.sheetNames,
        [],
      );
      const fallbackSheet =
        typeof req.body?.sheetName === 'string' && req.body.sheetName.trim()
          ? req.body.sheetName.trim()
          : undefined;

      const parsedInputs = [];
      for (let i = 0; i < uploadedFiles.length; i += 1) {
        const file = uploadedFiles[i]!;
        const sheetHint = requestedSheets[i] || (uploadedFiles.length === 1 ? fallbackSheet : undefined);
        const parsed = await parseXlsxBuffer(file.buffer, sheetHint);
        if (parsed.columns.length === 0 || parsed.rows.length === 0) {
          res.status(400).json({
            error: {
              code: 'EMPTY_EXCEL',
              message: `File "${file.originalname}" kosong atau tidak memiliki baris data.`,
            },
          });
          return;
        }
        parsedInputs.push({ fileName: file.originalname, parsed });
      }

      const combined = combineParsedExcelWorksheets(parsedInputs);
      const combinedFileName = uploadedFiles
        .map((f) => f.originalname)
        .join(' + ')
        .slice(0, 250);
      const uploadDateLabel = new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      }).format(new Date());
      const defaultBatchName = `Upload ${uploadDateLabel}`;

      const batchName =
        typeof req.body?.batchName === 'string' && req.body.batchName.trim()
          ? req.body.batchName.trim().slice(0, 250)
          : defaultBatchName.slice(0, 250);

      const columnMapping = normalizeColumnMapping(req.body?.columnMapping);
      const effectiveMapping: CxColumnMapping =
        Object.values(columnMapping).some(Boolean) ? columnMapping : combined.suggestedMapping;
      let eliminationConfig: CxEliminationConfig;
      if (req.body?.eliminationConfig !== undefined) {
        eliminationConfig = normalizeEliminationConfig(req.body.eliminationConfig);
      } else {
        const targetConfig = await cxRepo.getSbuTargetConfig();
        eliminationConfig = buildDefaultFrdEliminationConfig(
          combined.columns,
          targetConfig,
          combined.rows,
        );
      }

      const batch = await cxRepo.createBatchWithTickets({
        batchName,
        fileName: combinedFileName,
        sheetName: combined.activeSheetName.slice(0, 175),
        uploadedByUserId: req.user.sub,
        columns: combined.columns,
        columnMapping: effectiveMapping,
        eliminationConfig,
        rows: combined.rows,
      });

      res.status(201).json({ batch });
    } catch (err) {
      next(err);
    }
  });

  router.get('/batches', async (_req, res, next) => {
    try {
      const batches = await cxRepo.listBatches();
      res.json({ batches });
    } catch (err) {
      next(err);
    }
  });

  router.get('/batches/:id', requireCxSupervisor, async (req, res, next) => {
    try {
      const batchId = String(req.params.id ?? '');
      const batch = await cxRepo.getBatchById(batchId);
      if (!batch) {
        res.status(404).json({
          error: { code: 'BATCH_NOT_FOUND', message: 'Batch upload CX tidak ditemukan.' },
        });
        return;
      }
      const uniqueValues = await cxRepo.getBatchColumnValues(batchId);
      res.json({ batch, uniqueValues });
    } catch (err) {
      next(err);
    }
  });

  router.post('/batches/:id/eliminate', requireCxSupervisor, async (req, res, next) => {
    try {
      const batchId = String(req.params.id ?? '');
      const columnMapping =
        req.body?.columnMapping !== undefined
          ? normalizeColumnMapping(req.body.columnMapping)
          : undefined;
      const eliminationConfig = normalizeEliminationConfig(req.body?.eliminationConfig);

      const batch = await cxRepo.reapplyBatchElimination(batchId, {
        columnMapping,
        eliminationConfig,
      });
      res.json({ batch });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/batches/:id', requireCxSupervisor, async (req: AuthenticatedRequest, res, next) => {
    try {
      const batchId = String(req.params.id ?? '');
      const batch = await cxRepo.getBatchById(batchId);
      if (!batch) {
        res.status(404).json({
          error: { code: 'BATCH_NOT_FOUND', message: 'Batch upload CX tidak ditemukan.' },
        });
        return;
      }
      if (
        req.user?.role !== 'admin' &&
        req.user?.role !== 'team_leader' &&
        batch.uploadedByUserId !== req.user?.sub
      ) {
        res.status(403).json({
          error: {
            code: 'FORBIDDEN',
            message: 'Hanya pengupload batch, Team Leader CX, atau Admin yang dapat menghapus batch ini.',
          },
        });
        return;
      }
      await cxRepo.deleteBatch(batchId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- Elimination Presets ---
  router.get('/presets', requireCxSupervisor, async (_req, res, next) => {
    try {
      const presets = await cxRepo.listPresets();
      res.json({ presets });
    } catch (err) {
      next(err);
    }
  });

  router.post('/presets', requireCxSupervisor, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      if (!name || name.length > 120) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Nama preset aturan wajib diisi (maks. 120 karakter).',
          },
        });
        return;
      }
      const eliminationConfig = normalizeEliminationConfig(req.body?.config);
      const preset = await cxRepo.createPreset({
        name,
        config: eliminationConfig,
        createdByUserId: req.user.sub,
      });
      res.status(201).json({ preset });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/presets/:id', requireCxSupervisor, async (req, res, next) => {
    try {
      const deleted = await cxRepo.deletePreset(String(req.params.id ?? ''));
      if (!deleted) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Preset eliminasi tidak ditemukan.' },
        });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- Distribution & Reassign ---
  router.post('/batches/:id/distribute', requireCxSupervisor, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const batchId = String(req.params.id ?? '');
      const rawMode = req.body?.mode;
      const mode: CxDistributionMode =
        rawMode === 'global_quota' || rawMode === 'per_agent_quota' ? rawMode : 'round_robin';
      const agentIds = Array.isArray(req.body?.agentIds)
        ? req.body.agentIds.filter((v: unknown): v is string => typeof v === 'string')
        : undefined;
      const globalQuota =
        req.body?.globalQuota !== undefined ? Number(req.body.globalQuota) : undefined;
      const perAgentQuotas =
        req.body?.perAgentQuotas && typeof req.body.perAgentQuotas === 'object'
          ? (req.body.perAgentQuotas as Record<string, number>)
          : undefined;

      const result = await cxRepo.distributeBatchTickets({
        batchId,
        mode,
        agentIds,
        globalQuota,
        perAgentQuotas,
        assignedByUserId: req.user.sub,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/tickets/:id/reassign', requireCxSupervisor, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const rawMode = req.body?.mode;
      const mode: CxReassignMode =
        rawMode === 'random_on_duty' || rawMode === 'unassigned' ? rawMode : 'manual';
      const toAgentId =
        typeof req.body?.toAgentId === 'string' ? req.body.toAgentId.trim() : '';
      if (mode === 'manual' && !toAgentId) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Target Agent CX (toAgentId) wajib dipilih.' },
        });
        return;
      }
      const ticket = await cxRepo.reassignTicket(
        String(req.params.id ?? ''),
        { mode, toAgentId: toAgentId || undefined },
        req.user.sub,
      );
      res.json({ ticket });
    } catch (err) {
      next(err);
    }
  });

  // --- Bucket, Call Form & Work Results ---
  router.post(
    '/tickets/bulk-delete',
    requireRole('agent', 'team_leader', 'admin'),
    requireAgentReady,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
          return;
        }
        const rawIds: unknown[] = Array.isArray(req.body?.ticketIds) ? req.body.ticketIds : [];
        const ticketIds = rawIds.filter((v): v is string => typeof v === 'string');
        const result = await cxRepo.deleteTickets(ticketIds, {
          userId: req.user.sub,
          role: req.user.role,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.delete(
    '/tickets/:id',
    requireRole('agent', 'team_leader', 'admin'),
    requireAgentReady,
    async (req: AuthenticatedRequest, res, next) => {
      try {
        if (!req.user) {
          res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
          return;
        }
        const id = String(req.params.id ?? '').trim();
        const result = await cxRepo.deleteTickets(id ? [id] : [], {
          userId: req.user.sub,
          role: req.user.role,
        });
        res.json(result);
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/tickets', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      const batchId = typeof req.query.batchId === 'string' ? req.query.batchId : undefined;
      const scope =
        typeof req.query.scope === 'string'
          ? (req.query.scope as
              | 'all'
              | 'eligible'
              | 'eliminated'
              | 'unassigned'
              | 'assigned'
              | 'bucket'
              | 'results')
          : 'all';

      let assignedToUserId =
        typeof req.query.assignedToUserId === 'string' && req.query.assignedToUserId
          ? req.query.assignedToUserId
          : undefined;
      if (req.query.assignedTo === 'me' && req.user) {
        assignedToUserId = req.user.sub;
      }

      const callStatus =
        req.query.callStatus === 'pending' ||
        req.query.callStatus === 'callback' ||
        req.query.callStatus === 'completed' ||
        req.query.callStatus === 'disconnected'
          ? (req.query.callStatus as CxCallStatus)
          : undefined;
      const serviceType =
        req.query.serviceType === 'keluhan' || req.query.serviceType === 'new_activation'
          ? (req.query.serviceType as CxServiceType)
          : undefined;
      const callOutcome =
        typeof req.query.callOutcome === 'string' && req.query.callOutcome
          ? (req.query.callOutcome as CxCallOutcome)
          : undefined;
      const conformityStatus =
        req.query.conformityStatus === 'sesuai' ||
        req.query.conformityStatus === 'tidak_sesuai' ||
        req.query.conformityStatus === 'belum_terkonfirmasi'
          ? (req.query.conformityStatus as CxConformityStatus)
          : undefined;
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const nsFollowup = parseNsFollowupFilter(req.query.nsFollowup);
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 25);

      const result = await cxRepo.queryTickets({
        batchId,
        scope,
        assignedToUserId,
        callStatus,
        serviceType,
        callOutcome,
        conformityStatus,
        nsFollowup,
        category,
        dateFrom,
        dateTo,
        q,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.patch('/tickets/:id/form', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const serviceType = req.body?.serviceType;
      const callOutcome = req.body?.callOutcome;
      const conformityStatus = req.body?.conformityStatus;

      if (serviceType !== 'keluhan' && serviceType !== 'new_activation') {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Jenis layanan harus dipilih (Keluhan atau New Activation).',
          },
        });
        return;
      }
      if (
        callOutcome !== 'tersambung' &&
        callOutcome !== 'tidak_diangkat' &&
        callOutcome !== 'sibuk' &&
        callOutcome !== 'nomor_salah' &&
        callOutcome !== 'minta_callback'
      ) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Status panggilan tidak valid.' },
        });
        return;
      }
      if (
        conformityStatus !== 'sesuai' &&
        conformityStatus !== 'tidak_sesuai' &&
        conformityStatus !== 'belum_terkonfirmasi'
      ) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Status kesesuaian tidak valid.' },
        });
        return;
      }

      const discrepancyReason =
        typeof req.body?.discrepancyReason === 'string' ? req.body.discrepancyReason : '';
      if (conformityStatus === 'tidak_sesuai' && !discrepancyReason.trim()) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Alasan atau temuan wajib diisi ketika hasil dinyatakan Tidak Sesuai.',
          },
        });
        return;
      }

      const callStatus =
        req.body?.callStatus === 'pending' ||
        req.body?.callStatus === 'callback' ||
        req.body?.callStatus === 'completed' ||
        req.body?.callStatus === 'disconnected'
          ? (req.body.callStatus as CxCallStatus)
          : undefined;

      const formAnswers = normalizeFormAnswers(req.body?.formAnswers);

      const ticket = await cxRepo.submitTicketForm(
        String(req.params.id ?? ''),
        {
          serviceType,
          callOutcome,
          conformityStatus,
          callStatus,
          discrepancyReason,
          agentNotes: typeof req.body?.agentNotes === 'string' ? req.body.agentNotes : null,
          callbackAt: typeof req.body?.callbackAt === 'string' ? req.body.callbackAt : null,
          formAnswers,
        },
        { userId: req.user.sub, role: req.user.role },
      );

      res.json({ ticket });
    } catch (err) {
      next(err);
    }
  });

  // --- Export Results (.xlsx / .csv) ---
  router.get('/results/export', requireAgentReady, async (req, res, next) => {
    try {
      const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
      const batchId = typeof req.query.batchId === 'string' ? req.query.batchId : undefined;
      const assignedToUserId =
        typeof req.query.assignedToUserId === 'string' && req.query.assignedToUserId
          ? req.query.assignedToUserId
          : undefined;
      const callStatus =
        req.query.callStatus === 'pending' ||
        req.query.callStatus === 'callback' ||
        req.query.callStatus === 'completed' ||
        req.query.callStatus === 'disconnected'
          ? (req.query.callStatus as CxCallStatus)
          : undefined;
      const serviceType =
        req.query.serviceType === 'keluhan' || req.query.serviceType === 'new_activation'
          ? (req.query.serviceType as CxServiceType)
          : undefined;
      const conformityStatus =
        req.query.conformityStatus === 'sesuai' ||
        req.query.conformityStatus === 'tidak_sesuai' ||
        req.query.conformityStatus === 'belum_terkonfirmasi'
          ? (req.query.conformityStatus as CxConformityStatus)
          : undefined;
      const nsFollowup = parseNsFollowupFilter(req.query.nsFollowup);
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;

      const { tickets, columns } = await cxRepo.exportTickets({
        batchId,
        scope: 'results',
        assignedToUserId,
        callStatus,
        serviceType,
        conformityStatus,
        nsFollowup,
        dateFrom,
        dateTo,
        q,
      });

      const stamp = new Date().toISOString().slice(0, 10);
      const categorySuffix =
        serviceType === 'keluhan'
          ? '-gangguan'
          : serviceType === 'new_activation'
            ? '-aktivasi'
            : '';
      if (format === 'csv') {
        const csv = buildCxResultsCsv(tickets, columns, { serviceType });
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="hasil-cx${categorySuffix}-${stamp}.csv"`,
        );
        res.send(csv);
        return;
      }

      const xlsxBuf = await buildCxResultsWorkbook(tickets, columns, { serviceType });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="hasil-cx${categorySuffix}-${stamp}.xlsx"`,
      );
      res.send(xlsxBuf);
    } catch (err) {
      next(err);
    }
  });

  // --- SBU Targets & Dashboard Summary ---
  router.get('/sbu-targets', async (_req, res, next) => {
    try {
      const targetConfig = await cxRepo.getSbuTargetConfig();
      res.json({ config: targetConfig });
    } catch (err) {
      next(err);
    }
  });

  router.put('/sbu-targets', requireCxSupervisor, async (req: AuthenticatedRequest, res, next) => {
    try {
      const targetConfig = await cxRepo.updateSbuTargetConfig(req.body, req.user?.sub ?? null);
      res.json({ config: targetConfig });
    } catch (err) {
      next(err);
    }
  });

  router.get('/dashboard', async (req, res, next) => {
    try {
      const batchId = typeof req.query.batchId === 'string' ? req.query.batchId : undefined;
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      const summary = await cxRepo.getDashboardSummary({ batchId, dateFrom, dateTo });
      res.json({ summary });
    } catch (err) {
      next(err);
    }
  });

  // --- Admin & Team Leader CX Agent Login / On-Duty / End Shift Logs ---
  router.get('/agent-logs', requireRole('admin', 'team_leader'), async (req, res, next) => {
    try {
      const agentUserId =
        typeof req.query.agentUserId === 'string' && req.query.agentUserId.trim()
          ? req.query.agentUserId.trim()
          : undefined;
      const rawEvent = typeof req.query.eventType === 'string' ? req.query.eventType : '';
      const eventType =
        rawEvent === 'login' ||
        rawEvent === 'on_duty' ||
        rawEvent === 'end_shift' ||
        rawEvent === 'logout'
          ? rawEvent
          : undefined;
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const page = Number(req.query.page ?? 1);
      const pageSize = Number(req.query.pageSize ?? 25);

      const logs = await cxRepo.listAgentActivityLogs({
        agentUserId,
        eventType,
        dateFrom,
        dateTo,
        q,
        page: Number.isFinite(page) ? page : 1,
        pageSize: Number.isFinite(pageSize) ? pageSize : 25,
      });
      res.json(logs);
    } catch (err) {
      next(err);
    }
  });

  // --- Call Ratting MyICON+ dan VoIP (Standalone Menu) ---
  router.get('/myicon-voip-surveys', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const agentUserId =
        req.user.role === 'agent' || req.query.assignedTo === 'me'
          ? req.user.sub
          : typeof req.query.agentUserId === 'string' && req.query.agentUserId.trim()
            ? req.query.agentUserId.trim()
            : undefined;
      const callStatus =
        req.query.callStatus === 'pending' ||
        req.query.callStatus === 'callback' ||
        req.query.callStatus === 'completed' ||
        req.query.callStatus === 'disconnected'
          ? (req.query.callStatus as CxCallStatus)
          : undefined;
      const myIconSatisfaction = parseMyIconSatisfactionFilter(req.query.myIconSatisfaction);
      const voipSatisfaction = parseMyIconSatisfactionFilter(req.query.voipSatisfaction);
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() || undefined : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() || undefined : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const page = req.query.page ? Number(req.query.page) : 1;
      const pageSize = req.query.pageSize ? Number(req.query.pageSize) : 20;

      const result = await cxRepo.listMyIconVoipSurveys({
        agentUserId,
        callStatus,
        myIconSatisfaction,
        voipSatisfaction,
        dateFrom,
        dateTo,
        q,
        page,
        pageSize,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/myicon-voip-surveys/export', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
      const agentUserId =
        req.user.role === 'agent' || req.query.assignedTo === 'me'
          ? req.user.sub
          : typeof req.query.agentUserId === 'string' && req.query.agentUserId.trim()
            ? req.query.agentUserId.trim()
            : undefined;
      const callStatus =
        req.query.callStatus === 'pending' ||
        req.query.callStatus === 'callback' ||
        req.query.callStatus === 'completed' ||
        req.query.callStatus === 'disconnected'
          ? (req.query.callStatus as CxCallStatus)
          : undefined;
      const myIconSatisfaction = parseMyIconSatisfactionFilter(req.query.myIconSatisfaction);
      const voipSatisfaction = parseMyIconSatisfactionFilter(req.query.voipSatisfaction);
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() || undefined : undefined;
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() || undefined : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;

      const surveys = await cxRepo.exportMyIconVoipSurveys({
        agentUserId,
        callStatus,
        myIconSatisfaction,
        voipSatisfaction,
        dateFrom,
        dateTo,
        q,
      });
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'csv') {
        const csv = buildMyIconVoipSurveyCsv(surveys);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="rating-myicon-voip-${stamp}.csv"`,
        );
        res.send(csv);
        return;
      }

      const xlsxBuf = await buildMyIconVoipSurveyWorkbook(surveys);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="rating-myicon-voip-${stamp}.xlsx"`,
      );
      res.send(xlsxBuf);
    } catch (err) {
      next(err);
    }
  });

  router.post('/myicon-voip-surveys', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const customerName = String(body.customerName ?? '').trim();
      const customerPhone = String(body.customerPhone ?? '').trim();
      const idPelanggan = String(body.idPelanggan ?? '').trim();
      const idPermohonan = String(body.idPermohonan ?? '').trim();
      const sbu = String(body.sbu ?? '').trim();
      const callOutcome = body.callOutcome as CxCallOutcome | undefined;

      if (!customerName || !customerPhone || !idPelanggan || !idPermohonan || !sbu) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message:
              'Data Responden (Nama Pelanggan, No telepon, ID Pelanggan, ID Permohonan, dan SBU) wajib diisi.',
          },
        });
        return;
      }
      if (
        callOutcome !== 'tersambung' &&
        callOutcome !== 'tidak_diangkat' &&
        callOutcome !== 'sibuk' &&
        callOutcome !== 'nomor_salah' &&
        callOutcome !== 'minta_callback'
      ) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Status panggilan tidak valid.' },
        });
        return;
      }
      const callStatus =
        body.callStatus === 'pending' ||
        body.callStatus === 'callback' ||
        body.callStatus === 'completed' ||
        body.callStatus === 'disconnected'
          ? (body.callStatus as CxCallStatus)
          : undefined;
      const formAnswers = normalizeMyIconVoipFormAnswers(body.formAnswers);

      const survey = await cxRepo.createMyIconVoipSurvey(
        {
          customerName,
          customerPhone,
          idPelanggan,
          idPermohonan,
          sbu,
          callStatus,
          callOutcome,
          agentNotes: typeof body.agentNotes === 'string' ? body.agentNotes : null,
          callbackAt: typeof body.callbackAt === 'string' ? body.callbackAt : null,
          formAnswers,
        },
        {
          userId: req.user.sub,
          userName: req.user.name,
          role: req.user.role,
        },
      );
      res.status(201).json({ survey });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/myicon-voip-surveys/:id', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const customerName = String(body.customerName ?? '').trim();
      const customerPhone = String(body.customerPhone ?? '').trim();
      const idPelanggan = String(body.idPelanggan ?? '').trim();
      const idPermohonan = String(body.idPermohonan ?? '').trim();
      const sbu = String(body.sbu ?? '').trim();
      const callOutcome = body.callOutcome as CxCallOutcome | undefined;

      if (!customerName || !customerPhone || !idPelanggan || !idPermohonan || !sbu) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message:
              'Data Responden (Nama Pelanggan, No telepon, ID Pelanggan, ID Permohonan, dan SBU) wajib diisi.',
          },
        });
        return;
      }
      if (
        callOutcome !== 'tersambung' &&
        callOutcome !== 'tidak_diangkat' &&
        callOutcome !== 'sibuk' &&
        callOutcome !== 'nomor_salah' &&
        callOutcome !== 'minta_callback'
      ) {
        res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Status panggilan tidak valid.' },
        });
        return;
      }
      const callStatus =
        body.callStatus === 'pending' ||
        body.callStatus === 'callback' ||
        body.callStatus === 'completed' ||
        body.callStatus === 'disconnected'
          ? (body.callStatus as CxCallStatus)
          : undefined;
      const formAnswers = normalizeMyIconVoipFormAnswers(body.formAnswers);

      const survey = await cxRepo.updateMyIconVoipSurvey(
        String(req.params.id ?? ''),
        {
          customerName,
          customerPhone,
          idPelanggan,
          idPermohonan,
          sbu,
          callStatus,
          callOutcome,
          agentNotes: typeof body.agentNotes === 'string' ? body.agentNotes : null,
          callbackAt: typeof body.callbackAt === 'string' ? body.callbackAt : null,
          formAnswers,
        },
        { userId: req.user.sub, role: req.user.role },
      );
      res.json({ survey });
    } catch (err) {
      next(err);
    }
  });

  router.post('/myicon-voip-surveys/bulk-delete', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const rawIds: unknown[] = Array.isArray(req.body?.surveyIds) ? req.body.surveyIds : [];
      const surveyIds = rawIds.filter((v): v is string => typeof v === 'string');
      const result = await cxRepo.deleteMyIconVoipSurveys(surveyIds, {
        userId: req.user.sub,
        role: req.user.role,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/myicon-voip-surveys/:id', requireAgentReady, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const id = String(req.params.id ?? '').trim();
      const result = await cxRepo.deleteMyIconVoipSurveys(id ? [id] : [], {
        userId: req.user.sub,
        role: req.user.role,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- Off-Duty Shift Report & Flexible Template Settings ---
  router.get('/report-template', async (_req, res, next) => {
    try {
      const targetConfig = await cxRepo.getReportTemplateConfig();
      res.json({ config: targetConfig });
    } catch (err) {
      next(err);
    }
  });

  router.put('/report-template', requireCxSupervisor, async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await cxRepo.updateReportTemplateConfig(req.body, req.user?.sub ?? null);
      res.json({ config: updated });
    } catch (err) {
      next(err);
    }
  });

  router.get('/shift-report', async (req: AuthenticatedRequest, res, next) => {
    try {
      const reportDate =
        typeof req.query.reportDate === 'string' && req.query.reportDate.trim()
          ? req.query.reportDate.trim()
          : undefined;
      const dateFrom =
        typeof req.query.dateFrom === 'string' && req.query.dateFrom.trim()
          ? req.query.dateFrom.trim()
          : undefined;
      const dateTo =
        typeof req.query.dateTo === 'string' && req.query.dateTo.trim()
          ? req.query.dateTo.trim()
          : undefined;
      const batchId =
        typeof req.query.batchId === 'string' && req.query.batchId.trim()
          ? req.query.batchId.trim()
          : undefined;
      const rawTrendDays = Number(req.query.trendDays);
      const trendDays = Number.isFinite(rawTrendDays) ? rawTrendDays : undefined;
      const scope: CxShiftReportScope = req.query.scope === 'agent' ? 'agent' : 'team';
      const requestedAgentId =
        typeof req.query.agentId === 'string' && req.query.agentId.trim()
          ? req.query.agentId.trim()
          : undefined;
      const targetAgentId =
        scope === 'agent'
          ? req.user?.role === 'agent'
            ? req.user.sub
            : (requestedAgentId ?? req.user?.sub ?? null)
          : null;

      const report = await cxRepo.getShiftReportData({
        reportDate,
        trendDays,
        dateFrom,
        dateTo,
        scope,
        targetAgentId,
        batchId: batchId ?? null,
      });
      res.json({ report });
    } catch (err) {
      next(err);
    }
  });

  router.post('/shift-report/export', async (req, res, next) => {
    try {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const toNonNeg = (v: unknown) => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
      };
      const ex =
        body.existingSurvey && typeof body.existingSurvey === 'object'
          ? (body.existingSurvey as Record<string, unknown>)
          : {};
      const voipRaw =
        body.voip && typeof body.voip === 'object' ? (body.voip as Record<string, unknown>) : null;
      const dailyRaw = Array.isArray(body.dailyRows) ? body.dailyRows : [];
      const notesRaw = Array.isArray(body.notes) ? body.notes : [];
      const source: CxMyIconContactedMetricSource =
        body.myIconContactedSource === 'myicon_users' ? 'myicon_users' : 'connected_calls';

      const payload: CxShiftReportExportPayload = {
        reportDateLabel: String(body.reportDateLabel ?? '').slice(0, 80) || '-',
        trendStartLabel: String(body.trendStartLabel ?? '').slice(0, 40) || '-',
        trendEndLabel: String(body.trendEndLabel ?? '').slice(0, 40) || '-',
        scopeLabel: String(body.scopeLabel ?? '').slice(0, 80) || 'Tim CX',
        teamLabel: String(body.teamLabel ?? '').slice(0, 120) || 'Tim Customer Experience CC ICONNET',
        officerCount: toNonNeg(body.officerCount),
        existingSurvey: {
          aktivasiSuccess: toNonNeg(ex.aktivasiSuccess),
          aktivasiRespondensi: toNonNeg(ex.aktivasiRespondensi),
          gangguanSuccess: toNonNeg(ex.gangguanSuccess),
          gangguanRespondensi: toNonNeg(ex.gangguanRespondensi),
          totalSuccess: toNonNeg(ex.totalSuccess),
          totalRespondensi: toNonNeg(ex.totalRespondensi),
        },
        voip: voipRaw
          ? {
              enabled: Boolean(voipRaw.enabled),
              dailySuccess: toNonNeg(voipRaw.dailySuccess),
              dailyTotal: toNonNeg(voipRaw.dailyTotal),
              sinceDateLabel: String(voipRaw.sinceDateLabel ?? '13 November 2024').slice(0, 60),
              cumulativeSuccess: toNonNeg(voipRaw.cumulativeSuccess),
              cumulativeTotal: toNonNeg(voipRaw.cumulativeTotal),
            }
          : undefined,
        includeMyIconLinkage: body.includeMyIconLinkage !== false,
        includeMyIconSatisfaction: body.includeMyIconSatisfaction !== false,
        includeVoipDaily: Boolean(body.includeVoipDaily),
        myIconContactedSource: source,
        dailyRows: dailyRaw.slice(0, 40).map((item) => {
          const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          return {
            label: String(r.label ?? '').slice(0, 30),
            myIconLinkedCount: toNonNeg(r.myIconLinkedCount),
            contactedCount: toNonNeg(r.contactedCount),
            myIconSatisfiedCount: toNonNeg(r.myIconSatisfiedCount),
            myIconUnsatisfiedCount: toNonNeg(r.myIconUnsatisfiedCount),
            voipSatisfiedCount: toNonNeg(r.voipSatisfiedCount),
            voipUnsatisfiedCount: toNonNeg(r.voipUnsatisfiedCount),
          };
        }),
        notes: notesRaw
          .filter((n): n is string => typeof n === 'string')
          .map((n) => n.trim().slice(0, 300))
          .filter(Boolean)
          .slice(0, 15),
        renderedText: String(body.renderedText ?? '').slice(0, 20000),
      };

      const xlsxBuf = await buildCxShiftReportWorkbook(payload);
      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="laporan-off-duty-cx-${stamp}.xlsx"`,
      );
      res.send(xlsxBuf);
    } catch (err) {
      next(err);
    }
  });

  // Handle Multer / CxRepository errors cleanly inside /api/cx
  router.use(
    (
      err: unknown,
      _req: unknown,
      res: { status: (code: number) => { json: (body: unknown) => void } },
      next: (err?: unknown) => void,
    ) => {
      if (err instanceof CxRepositoryError) {
        res.status(err.status).json({
          error: { code: err.code, message: err.message },
        });
        return;
      }
      if (err instanceof multer.MulterError) {
        res.status(400).json({
          error: {
            code: err.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'UPLOAD_ERROR',
            message:
              err.code === 'LIMIT_FILE_SIZE'
                ? 'Ukuran file maksimal 25 MB.'
                : err.message,
          },
        });
        return;
      }
      next(err);
    },
  );

  return router;
}

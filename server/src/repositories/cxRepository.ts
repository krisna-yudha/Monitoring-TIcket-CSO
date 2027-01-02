import crypto from 'node:crypto';
import type { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { chunkByByteBudget, safeRelease, safeRollback } from '../db/database.js';
import {
  AUTO_REDUNDANT_ELIMINATION_REASON,
  evaluateCxElimination,
  extractNormalizedTicketNoFromRow,
  normalizeCxTicketNo,
  resolveTicketCandidateKeys,
} from '../services/cxEliminationService.js';
import {
  computeCxSbuAndMyIconAnalytics,
  formatWibDateKey,
} from '../utils/cxDashboardAnalytics.js';
import {
  computeCxShiftReportData,
  normalizeCxReportTemplateConfig,
} from '../utils/cxShiftReport.js';
import {
  buildDefaultSbuTargetConfig,
  normalizeSbuTargetConfig,
} from '../utils/cxSbuTargets.js';
import type {
  CxAgentActivityEventType,
  CxAgentActivityLog,
  CxAgentActivityTodayStats,
  CxAgentShiftSession,
  CxAgentStatus,
  CxBatchRecord,
  CxCallOutcome,
  CxCallStatus,
  CxColumnMapping,
  CxConformityStatus,
  CxDashboardSummary,
  CxDistributionMode,
  CxEliminationConfig,
  CxEliminationPreset,
  CxGangguanFormAnswers,
  CxMyIconVoipFormAnswers,
  CxMyIconVoipSatisfactionStatus,
  CxMyIconVoipSurveyRecord,
  CxMyIconVoipSurveyStats,
  CxNsFollowupCounts,
  CxNsFollowupFilter,
  CxReassignMode,
  CxSbuTargetConfig,
  CxServiceType,
  CxShiftReportData,
  CxShiftReportScope,
  CxShiftReportTemplateConfig,
  CxTicketRecord,
  SpreadsheetColumn,
  UserRole,
} from '../types/domain.js';

interface CxBatchRowDb extends RowDataPacket {
  id: string;
  batch_name: string;
  file_name: string;
  sheet_name: string;
  uploaded_by_user_id: string;
  uploaded_by_name?: string | null;
  columns_json: string;
  column_mapping_json: string | null;
  elimination_rules_json: string | null;
  total_rows: number;
  eligible_count: number;
  eliminated_count: number;
  distributed_count: number;
  created_at: string;
  updated_at: string;
}

interface CxTicketRowDb extends RowDataPacket {
  id: string;
  batch_id: string;
  batch_name?: string | null;
  row_number: number;
  cells_json: string;
  ticket_no: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  source_category: string | null;
  source_date: string | null;
  is_eliminated: number;
  elimination_reason: string | null;
  distribution_status: 'unassigned' | 'assigned';
  assigned_to_user_id: string | null;
  assigned_to_name?: string | null;
  assigned_by_user_id: string | null;
  assigned_at: string | null;
  call_status: CxCallStatus;
  service_type: CxServiceType | null;
  call_outcome: CxCallOutcome | null;
  conformity_status: CxConformityStatus | null;
  discrepancy_reason: string | null;
  agent_notes: string | null;
  callback_at: string | null;
  form_answers_json?: string | null;
  form_submitted_at: string | null;
  form_updated_at: string | null;
  form_updated_by_user_id: string | null;
  form_updated_by_name?: string | null;
  created_at: string;
  updated_at: string;
}

interface CxPresetRowDb extends RowDataPacket {
  id: string;
  name: string;
  rules_json: string;
  created_by_user_id: string;
  created_at: string;
  updated_at: string;
}

interface CxAgentStatsRowDb extends RowDataPacket {
  id: string;
  name: string;
  username: string;
  sub_role: string | null;
  is_on_duty: number;
  pending_count: number | string;
  callback_count: number | string;
  completed_count: number | string;
  disconnected_count: number | string;
  sesuai_count: number | string;
  tidak_sesuai_count: number | string;
  total_assigned_count: number | string;
}

interface CxAgentActivityLogRowDb extends RowDataPacket {
  id: string;
  agent_user_id: string;
  agent_name: string;
  agent_username: string;
  event_type: CxAgentActivityEventType;
  actor_user_id: string | null;
  actor_name: string | null;
  note: string | null;
  created_at: string;
}

function parseWibDateBound(dateStr: string, boundary: 'start' | 'end'): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const [, y, m, d] = match;
  const utcMidnight = Date.UTC(Number(y), Number(m) - 1, Number(d));
  const targetMs =
    boundary === 'start'
      ? utcMidnight - WIB_OFFSET_MS
      : utcMidnight + 24 * 60 * 60 * 1000 - 1 - WIB_OFFSET_MS;
  return new Date(targetMs).toISOString();
}

function mapActivityLogRow(r: CxAgentActivityLogRowDb): CxAgentActivityLog {
  return {
    id: r.id,
    agentUserId: r.agent_user_id,
    agentName: r.agent_name,
    agentUsername: r.agent_username,
    eventType: r.event_type,
    actorUserId: r.actor_user_id ?? null,
    actorName: r.actor_name ?? null,
    note: r.note ?? null,
    createdAt: r.created_at,
  };
}

/**
 * Pairs chronological CX agent activity logs into structured shift sessions showing
 * exact Login, On-Duty, End Shift, Logout timestamps, and computed shift duration.
 */
export function buildCxShiftSessions(
  logsAsc: CxAgentActivityLog[],
  activeDutyByAgent: Map<string, boolean>,
  nowMs: number = Date.now(),
): CxAgentShiftSession[] {
  const sorted = [...logsAsc].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const sessions: CxAgentShiftSession[] = [];
  const openByAgent = new Map<string, CxAgentShiftSession>();
  const lastClosedByAgent = new Map<string, CxAgentShiftSession>();

  for (const log of sorted) {
    const uid = log.agentUserId;
    let draft = openByAgent.get(uid) ?? null;

    if (log.eventType === 'login') {
      if (draft && !draft.loginAt) {
        draft.loginAt = log.createdAt;
        if (!draft.note && log.note) draft.note = log.note;
      } else {
        if (draft) {
          sessions.push(draft);
        }
        draft = {
          id: log.id,
          agentUserId: uid,
          agentName: log.agentName,
          agentUsername: log.agentUsername,
          isCurrentlyOnDuty: false,
          status: 'logged_in',
          loginAt: log.createdAt,
          onDutyAt: null,
          endShiftAt: null,
          logoutAt: null,
          durationSeconds: null,
          actorName: log.actorName ?? null,
          note: log.note ?? null,
        };
        openByAgent.set(uid, draft);
      }
      continue;
    }

    if (log.eventType === 'on_duty') {
      if (draft && !draft.onDutyAt && !draft.endShiftAt) {
        draft.onDutyAt = log.createdAt;
        draft.status = 'on_duty';
        draft.actorName = log.actorName ?? draft.actorName;
        draft.note = log.note ?? draft.note;
      } else {
        if (draft) {
          sessions.push(draft);
        }
        draft = {
          id: log.id,
          agentUserId: uid,
          agentName: log.agentName,
          agentUsername: log.agentUsername,
          isCurrentlyOnDuty: false,
          status: 'on_duty',
          loginAt: null,
          onDutyAt: log.createdAt,
          endShiftAt: null,
          logoutAt: null,
          durationSeconds: null,
          actorName: log.actorName ?? null,
          note: log.note ?? null,
        };
        openByAgent.set(uid, draft);
      }
      continue;
    }

    if (log.eventType === 'end_shift') {
      if (draft) {
        draft.endShiftAt = log.createdAt;
        draft.status = 'ended';
        draft.actorName = log.actorName ?? draft.actorName;
        draft.note = log.note ?? draft.note;
        sessions.push(draft);
        lastClosedByAgent.set(uid, draft);
        openByAgent.delete(uid);
      } else {
        const closed: CxAgentShiftSession = {
          id: log.id,
          agentUserId: uid,
          agentName: log.agentName,
          agentUsername: log.agentUsername,
          isCurrentlyOnDuty: false,
          status: 'ended',
          loginAt: null,
          onDutyAt: null,
          endShiftAt: log.createdAt,
          logoutAt: null,
          durationSeconds: null,
          actorName: log.actorName ?? null,
          note: log.note ?? null,
        };
        sessions.push(closed);
        lastClosedByAgent.set(uid, closed);
      }
      continue;
    }

    // eventType === 'logout'
    if (draft) {
      draft.logoutAt = log.createdAt;
      draft.status = 'logged_out';
      if (!draft.note && log.note) draft.note = log.note;
      sessions.push(draft);
      lastClosedByAgent.set(uid, draft);
      openByAgent.delete(uid);
    } else {
      const prevClosed = lastClosedByAgent.get(uid);
      if (prevClosed && !prevClosed.logoutAt) {
        prevClosed.logoutAt = log.createdAt;
      } else {
        const loggedOut: CxAgentShiftSession = {
          id: log.id,
          agentUserId: uid,
          agentName: log.agentName,
          agentUsername: log.agentUsername,
          isCurrentlyOnDuty: false,
          status: 'logged_out',
          loginAt: null,
          onDutyAt: null,
          endShiftAt: null,
          logoutAt: log.createdAt,
          durationSeconds: null,
          actorName: log.actorName ?? null,
          note: log.note ?? null,
        };
        sessions.push(loggedOut);
        lastClosedByAgent.set(uid, loggedOut);
      }
    }
  }

  for (const [uid, draft] of openByAgent.entries()) {
    const active = activeDutyByAgent.get(uid);
    const isNowOnDuty = Boolean(draft.onDutyAt && (active ?? true));
    draft.isCurrentlyOnDuty = isNowOnDuty;
    if (isNowOnDuty) {
      draft.status = 'on_duty';
    }
    sessions.push(draft);
  }

  for (const s of sessions) {
    if (s.onDutyAt && s.endShiftAt) {
      s.durationSeconds = Math.max(
        0,
        Math.floor((Date.parse(s.endShiftAt) - Date.parse(s.onDutyAt)) / 1000),
      );
    } else if (s.onDutyAt && s.isCurrentlyOnDuty) {
      s.durationSeconds = Math.max(
        0,
        Math.floor((nowMs - Date.parse(s.onDutyAt)) / 1000),
      );
    }
  }

  sessions.sort((a, b) => {
    const ta = a.endShiftAt ?? a.logoutAt ?? a.onDutyAt ?? a.loginAt ?? '';
    const tb = b.endShiftAt ?? b.logoutAt ?? b.onDutyAt ?? b.loginAt ?? '';
    return tb.localeCompare(ta);
  });

  return sessions;
}

/** Unbiased in-place Fisher-Yates shuffle backed by crypto.randomInt. */
function shuffleCryptoInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = items[i]!;
    items[i] = items[j]!;
    items[j] = tmp;
  }
  return items;
}

const DEFAULT_ELIMINATION_CONFIG: CxEliminationConfig = {
  dedupeByKeys: [],
  requiredNonEmptyKeys: [],
  filterMode: 'eliminate_matching',
  filterRules: [],
};

const BATCH_INSERT_SIZE = 400;
const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Returns the UTC ISO-8601 timestamp for 00:00:00.000 WIB (Asia/Jakarta, UTC+7)
 * of the calendar day containing `now`. Any batch created before this cutoff belongs
 * to a previous calendar day.
 */
export function getJakartaDayCutoffIso(now: Date = new Date()): string {
  const wibClock = new Date(now.getTime() + WIB_OFFSET_MS);
  const wibMidnightUtcMs =
    Date.UTC(
      wibClock.getUTCFullYear(),
      wibClock.getUTCMonth(),
      wibClock.getUTCDate(),
    ) - WIB_OFFSET_MS;
  return new Date(wibMidnightUtcMs).toISOString();
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function buildSearchText(cells: Record<string, string>): string {
  return Object.values(cells)
    .map((v) => v.trim())
    .filter(Boolean)
    .join(' | ');
}

function extractMappedFields(cells: Record<string, string>, mapping: CxColumnMapping) {
  const val = (key?: string | null) => {
    if (!key) return null;
    const trimmed = (cells[key] ?? '').trim();
    return trimmed && trimmed !== '-' ? trimmed : null;
  };
  const rawName = val(mapping.customerNameKey);
  const safeName =
    rawName && !/^0x[0-9a-f]{16,}/i.test(rawName) ? rawName.slice(0, 180) : null;
  return {
    ticketNo: val(mapping.ticketNoKey)?.slice(0, 120) ?? null,
    customerName: safeName,
    customerPhone: val(mapping.customerPhoneKey)?.slice(0, 80) ?? null,
    sourceCategory: val(mapping.categoryKey)?.slice(0, 120) ?? null,
    sourceDate: val(mapping.dateKey)?.slice(0, 80) ?? null,
  };
}

function mapBatch(row: CxBatchRowDb): CxBatchRecord {
  return {
    id: row.id,
    batchName: row.batch_name,
    fileName: row.file_name,
    sheetName: row.sheet_name,
    uploadedByUserId: row.uploaded_by_user_id,
    uploadedByName: row.uploaded_by_name ?? undefined,
    columns: safeJsonParse<SpreadsheetColumn[]>(row.columns_json, []),
    columnMapping: safeJsonParse<CxColumnMapping>(row.column_mapping_json, {}),
    eliminationConfig: safeJsonParse<CxEliminationConfig>(
      row.elimination_rules_json,
      DEFAULT_ELIMINATION_CONFIG,
    ),
    totalRows: Number(row.total_rows ?? 0),
    eligibleCount: Number(row.eligible_count ?? 0),
    eliminatedCount: Number(row.eliminated_count ?? 0),
    distributedCount: Number(row.distributed_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTicket(row: CxTicketRowDb): CxTicketRecord {
  return {
    id: row.id,
    batchId: row.batch_id,
    batchName: row.batch_name ?? undefined,
    rowNumber: Number(row.row_number),
    cells: safeJsonParse<Record<string, string>>(row.cells_json, {}),
    ticketNo: row.ticket_no,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    sourceCategory: row.source_category,
    sourceDate: row.source_date,
    isEliminated: Boolean(row.is_eliminated),
    eliminationReason: row.elimination_reason,
    distributionStatus: row.distribution_status,
    assignedToUserId: row.assigned_to_user_id,
    assignedToName: row.assigned_to_name ?? null,
    assignedByUserId: row.assigned_by_user_id,
    assignedAt: row.assigned_at,
    callStatus: row.call_status,
    serviceType: row.service_type,
    callOutcome: row.call_outcome,
    conformityStatus: row.conformity_status,
    discrepancyReason: row.discrepancy_reason,
    agentNotes: row.agent_notes,
    callbackAt: row.callback_at,
    formAnswers: safeJsonParse<CxGangguanFormAnswers | null>(row.form_answers_json, null),
    formSubmittedAt: row.form_submitted_at,
    formUpdatedAt: row.form_updated_at,
    formUpdatedByUserId: row.form_updated_by_user_id,
    formUpdatedByName: row.form_updated_by_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPreset(row: CxPresetRowDb): CxEliminationPreset {
  return {
    id: row.id,
    name: row.name,
    config: safeJsonParse<CxEliminationConfig>(row.rules_json, DEFAULT_ELIMINATION_CONFIG),
    createdByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class CxRepositoryError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class CxRepository {
  private cleanupInFlight: Promise<{
    cutoffIso: string;
    purgedTicketsCount: number;
    deletedBatchesCount: number;
    cleanedBatchIds: string[];
  }> | null = null;

  constructor(private readonly pool: Pool) {}

  /**
   * Permanently removes eliminated and unassigned tickets from previous WIB calendar days
   * while preserving every ticket already distributed to an Agent CX. Empty expired batches
   * (0 distributed tickets) are removed cleanly.
   */
  async cleanupExpiredBatches(nowOverride?: Date): Promise<{
    cutoffIso: string;
    purgedTicketsCount: number;
    deletedBatchesCount: number;
    cleanedBatchIds: string[];
  }> {
    if (!nowOverride && this.cleanupInFlight) {
      return this.cleanupInFlight;
    }

    const execute = async () => {
      const now = nowOverride ?? new Date();
      const cutoffIso = getJakartaDayCutoffIso(now);

      const [dirtyRows] = await this.pool.query<Array<RowDataPacket & { id: string }>>(
        `SELECT id
         FROM cx_batches
         WHERE created_at < ?
           AND (
             eliminated_count > 0
             OR eligible_count <> distributed_count
             OR total_rows <> distributed_count
             OR distributed_count = 0
           )
         ORDER BY created_at ASC`,
        [cutoffIso],
      );

      if (dirtyRows.length === 0) {
        return {
          cutoffIso,
          purgedTicketsCount: 0,
          deletedBatchesCount: 0,
          cleanedBatchIds: [],
        };
      }

      const nowIso = now.toISOString();
      let purgedTicketsCount = 0;
      let deletedBatchesCount = 0;
      const cleanedBatchIds: string[] = [];

      const dbConn = await this.pool.getConnection();
      try {
        await dbConn.beginTransaction();

        for (const candidate of dirtyRows) {
          const [lockedRows] = await dbConn.query<
            Array<RowDataPacket & { id: string; created_at: string }>
          >('SELECT id, created_at FROM cx_batches WHERE id = ? LIMIT 1 FOR UPDATE', [
            candidate.id,
          ]);
          const batchRow = lockedRows[0];
          if (!batchRow || batchRow.created_at >= cutoffIso) {
            continue;
          }

          const [deleteRes] = await dbConn.query(
            `DELETE FROM cx_tickets
             WHERE batch_id = ?
               AND (is_eliminated = 1 OR (distribution_status <> 'assigned' AND updated_at < ?))`,
            [batchRow.id, cutoffIso],
          );
          purgedTicketsCount += Number(
            (deleteRes as { affectedRows?: number }).affectedRows ?? 0,
          );

          const [remainingRows] = await dbConn.query<
            Array<
              RowDataPacket & {
                surviving_cnt: number | string;
                assigned_cnt: number | string;
              }
            >
          >(
            `SELECT
               COUNT(*) AS surviving_cnt,
               COALESCE(SUM(CASE WHEN distribution_status = 'assigned' THEN 1 ELSE 0 END), 0) AS assigned_cnt
             FROM cx_tickets
             WHERE batch_id = ?
               AND is_eliminated = 0`,
            [batchRow.id],
          );
          const survivingCnt = Number(remainingRows[0]?.surviving_cnt ?? 0);
          const assignedCnt = Number(remainingRows[0]?.assigned_cnt ?? 0);

          if (survivingCnt === 0) {
            await dbConn.query('DELETE FROM cx_batches WHERE id = ?', [batchRow.id]);
            deletedBatchesCount += 1;
          } else {
            await dbConn.query(
              `UPDATE cx_batches
               SET total_rows = ?,
                   eligible_count = ?,
                   eliminated_count = 0,
                   distributed_count = ?,
                   updated_at = ?
               WHERE id = ?`,
              [survivingCnt, survivingCnt, assignedCnt, nowIso, batchRow.id],
            );
          }

          cleanedBatchIds.push(batchRow.id);
        }

        await dbConn.commit();
      } catch (err) {
        await safeRollback(dbConn);
        throw err;
      } finally {
        safeRelease(dbConn);
      }

      return {
        cutoffIso,
        purgedTicketsCount,
        deletedBatchesCount,
        cleanedBatchIds,
      };
    };

    if (nowOverride) {
      return execute();
    }

    const promise = execute().finally(() => {
      if (this.cleanupInFlight === promise) {
        this.cleanupInFlight = null;
      }
    });
    this.cleanupInFlight = promise;
    return promise;
  }

  async createBatchWithTickets(input: {
    batchName: string;
    fileName: string;
    sheetName: string;
    uploadedByUserId: string;
    columns: SpreadsheetColumn[];
    columnMapping: CxColumnMapping;
    eliminationConfig: CxEliminationConfig;
    rows: Array<{ rowNumber: number; cells: Record<string, string> }>;
  }): Promise<CxBatchRecord> {
    const now = new Date().toISOString();
    const batchId = `cxb_${crypto.randomBytes(6).toString('hex')}`;
    const occupiedTicketNos = await this.getOccupiedTicketNos();
    const evaluated = evaluateCxElimination(
      input.rows,
      input.columns,
      input.eliminationConfig,
      occupiedTicketNos,
    );

    const dbConn = await this.pool.getConnection();
    try {
      await dbConn.beginTransaction();
      await dbConn.query(
        `INSERT INTO cx_batches (
          id, batch_name, file_name, sheet_name, uploaded_by_user_id,
          columns_json, column_mapping_json, elimination_rules_json,
          total_rows, eligible_count, eliminated_count, distributed_count,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [
          batchId,
          input.batchName.trim() || input.fileName,
          input.fileName,
          input.sheetName,
          input.uploadedByUserId,
          JSON.stringify(input.columns),
          JSON.stringify(input.columnMapping ?? {}),
          JSON.stringify(input.eliminationConfig ?? DEFAULT_ELIMINATION_CONFIG),
          evaluated.totalRows,
          evaluated.eligibleCount,
          evaluated.eliminatedCount,
          now,
          now,
        ],
      );

      const preparedRows = evaluated.rows.map((item) => {
        const ticketId = `cxt_${crypto.randomBytes(7).toString('hex')}`;
        const cellsJson = JSON.stringify(item.cells);
        const searchText = buildSearchText(item.cells);
        const mapped = extractMappedFields(item.cells, input.columnMapping);
        const reason = item.eliminationReason ? item.eliminationReason.slice(0, 250) : null;
        const estimatedBytes =
          Buffer.byteLength(cellsJson, 'utf8') + Buffer.byteLength(searchText, 'utf8') + 512;
        return { item, ticketId, cellsJson, searchText, mapped, reason, estimatedBytes };
      });

      const chunks = chunkByByteBudget(preparedRows, (entry) => entry.estimatedBytes);
      for (const chunk of chunks) {
        const placeholders = chunk
          .map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .join(', ');
        const params: unknown[] = [];

        for (const entry of chunk) {
          params.push(
            entry.ticketId,
            batchId,
            entry.item.rowNumber,
            entry.cellsJson,
            entry.searchText,
            entry.mapped.ticketNo,
            entry.mapped.customerName,
            entry.mapped.customerPhone,
            entry.mapped.sourceCategory,
            entry.mapped.sourceDate,
            entry.item.isEliminated ? 1 : 0,
            entry.reason,
            'unassigned',
            'pending',
            now,
            now,
            null,
          );
        }

        await dbConn.query(
          `INSERT INTO cx_tickets (
            id, batch_id, row_number, cells_json, search_text,
            ticket_no, customer_name, customer_phone, source_category, source_date,
            is_eliminated, elimination_reason, distribution_status, call_status,
            created_at, updated_at, service_type
          ) VALUES ${placeholders}`,
          params,
        );
      }

      await dbConn.commit();
    } catch (err) {
      await safeRollback(dbConn);
      throw err;
    } finally {
      safeRelease(dbConn);
    }

    const created = await this.getBatchById(batchId);
    if (!created) {
      throw new Error('Gagal membaca batch CX yang baru dibuat.');
    }
    return created;
  }

  async listBatches(): Promise<CxBatchRecord[]> {
    await this.cleanupExpiredBatches();
    const [rows] = await this.pool.query<CxBatchRowDb[]>(
      `SELECT b.*, u.name AS uploaded_by_name
       FROM cx_batches b
       LEFT JOIN users u ON u.id = b.uploaded_by_user_id
       ORDER BY b.created_at DESC`,
    );
    return rows.map(mapBatch);
  }

  async getBatchById(batchId: string): Promise<CxBatchRecord | null> {
    await this.cleanupExpiredBatches();
    const [rows] = await this.pool.query<CxBatchRowDb[]>(
      `SELECT b.*, u.name AS uploaded_by_name
       FROM cx_batches b
       LEFT JOIN users u ON u.id = b.uploaded_by_user_id
       WHERE b.id = ? LIMIT 1`,
      [batchId],
    );
    return rows[0] ? mapBatch(rows[0]) : null;
  }

  async getBatchColumnValues(batchId: string): Promise<Record<string, string[]>> {
    const batch = await this.getBatchById(batchId);
    if (!batch) {
      throw new CxRepositoryError(404, 'BATCH_NOT_FOUND', 'Batch upload CX tidak ditemukan.');
    }

    const [rows] = await this.pool.query<Array<RowDataPacket & { cells_json: string }>>(
      'SELECT cells_json FROM cx_tickets WHERE batch_id = ? ORDER BY row_number ASC LIMIT 2500',
      [batchId],
    );

    const sets = new Map<string, Set<string>>();
    for (const col of batch.columns) {
      sets.set(col.key, new Set());
    }

    for (const r of rows) {
      const cells = safeJsonParse<Record<string, string>>(r.cells_json, {});
      for (const col of batch.columns) {
        const set = sets.get(col.key);
        if (!set || set.size >= 80) continue;
        const val = (cells[col.key] ?? '').trim();
        if (val) set.add(val);
      }
    }

    const result: Record<string, string[]> = {};
    for (const [key, set] of sets.entries()) {
      result[key] = Array.from(set).sort((a, b) => a.localeCompare(b));
    }
    return result;
  }

  async reapplyBatchElimination(
    batchId: string,
    updates: {
      columnMapping?: CxColumnMapping;
      eliminationConfig: CxEliminationConfig;
    },
  ): Promise<CxBatchRecord> {
    const batch = await this.getBatchById(batchId);
    if (!batch) {
      throw new CxRepositoryError(404, 'BATCH_NOT_FOUND', 'Batch upload CX tidak ditemukan.');
    }

    const nextMapping = updates.columnMapping ?? batch.columnMapping;
    const nextConfig = updates.eliminationConfig;
    const now = new Date().toISOString();

    const dbConn = await this.pool.getConnection();
    try {
      await dbConn.beginTransaction();

      const [ticketRows] = await dbConn.query<CxTicketRowDb[]>(
        'SELECT * FROM cx_tickets WHERE batch_id = ? ORDER BY row_number ASC FOR UPDATE',
        [batchId],
      );

      const parsedRows = ticketRows.map((row) => ({
        id: row.id,
        rowNumber: Number(row.row_number),
        distributionStatus: row.distribution_status,
        wasEliminated: Boolean(row.is_eliminated),
        wasReason: row.elimination_reason,
        cells: safeJsonParse<Record<string, string>>(row.cells_json, {}),
      }));

      // Already-assigned tickets stay eligible, but seed dedupe keys if configured.
      const dedupeKeys = (nextConfig.dedupeByKeys ?? []).filter(Boolean);
      const assignedKeys = new Set<string>();
      if (dedupeKeys.length > 0) {
        for (const item of parsedRows) {
          if (item.distributionStatus === 'assigned' && !item.wasEliminated) {
            const parts = dedupeKeys.map((k) => (item.cells[k] ?? '').trim().toLowerCase());
            if (parts.some((p) => p.length > 0)) {
              assignedKeys.add(parts.join('\u0001'));
            }
          }
        }
      }

      const unassignedInput = parsedRows
        .filter((item) => item.distributionStatus === 'unassigned')
        .map((item) => ({ rowNumber: item.rowNumber, cells: item.cells }));
      const occupiedTicketNos = await this.getOccupiedTicketNos(dbConn);
      const evaluated = evaluateCxElimination(
        unassignedInput,
        batch.columns,
        nextConfig,
        occupiedTicketNos,
      );
      const evalByRowNum = new Map(evaluated.rows.map((e) => [e.rowNumber, e]));

      let eligibleCount = 0;
      let eliminatedCount = 0;
      let distributedCount = 0;

      for (const item of parsedRows) {
        const mapped = extractMappedFields(item.cells, nextMapping);

        if (item.distributionStatus === 'assigned') {
          distributedCount += 1;
          if (item.wasEliminated) {
            eliminatedCount += 1;
          } else {
            eligibleCount += 1;
          }
          await dbConn.query(
            `UPDATE cx_tickets
             SET ticket_no = ?, customer_name = ?, customer_phone = ?, source_category = ?, source_date = ?, updated_at = ?
             WHERE id = ?`,
            [
              mapped.ticketNo,
              mapped.customerName,
              mapped.customerPhone,
              mapped.sourceCategory,
              mapped.sourceDate,
              now,
              item.id,
            ],
          );
          continue;
        }

        const evalRes = evalByRowNum.get(item.rowNumber);
        let isEliminated = evalRes?.isEliminated ?? false;
        let eliminationReason = evalRes?.eliminationReason ?? null;

        if (!isEliminated && dedupeKeys.length > 0) {
          const parts = dedupeKeys.map((k) => (item.cells[k] ?? '').trim().toLowerCase());
          const composite = parts.join('\u0001');
          if (parts.some((p) => p.length > 0) && assignedKeys.has(composite)) {
            isEliminated = true;
            eliminationReason = 'Data duplikat dengan tiket yang sudah didistribusikan';
          }
        }

        if (isEliminated) {
          eliminatedCount += 1;
        } else {
          eligibleCount += 1;
        }

        await dbConn.query(
          `UPDATE cx_tickets
           SET ticket_no = ?, customer_name = ?, customer_phone = ?, source_category = ?, source_date = ?,
               is_eliminated = ?, elimination_reason = ?, updated_at = ?
           WHERE id = ?`,
          [
            mapped.ticketNo,
            mapped.customerName,
            mapped.customerPhone,
            mapped.sourceCategory,
            mapped.sourceDate,
            isEliminated ? 1 : 0,
            eliminationReason ? eliminationReason.slice(0, 250) : null,
            now,
            item.id,
          ],
        );
      }

      await dbConn.query(
        `UPDATE cx_batches
         SET column_mapping_json = ?, elimination_rules_json = ?,
             eligible_count = ?, eliminated_count = ?, distributed_count = ?, updated_at = ?
         WHERE id = ?`,
        [
          JSON.stringify(nextMapping),
          JSON.stringify(nextConfig),
          eligibleCount,
          eliminatedCount,
          distributedCount,
          now,
          batchId,
        ],
      );

      await dbConn.commit();
    } catch (err) {
      await safeRollback(dbConn);
      throw err;
    } finally {
      safeRelease(dbConn);
    }

    const updated = await this.getBatchById(batchId);
    if (!updated) {
      throw new Error('Batch tidak ditemukan setelah pembaruan eliminasi.');
    }
    return updated;
  }

  async deleteBatch(batchId: string): Promise<boolean> {
    const [result] = await this.pool.query('DELETE FROM cx_batches WHERE id = ?', [batchId]);
    return (result as { affectedRows: number }).affectedRows > 0;
  }

  async listPresets(): Promise<CxEliminationPreset[]> {
    const [rows] = await this.pool.query<CxPresetRowDb[]>(
      'SELECT * FROM cx_elimination_presets ORDER BY updated_at DESC',
    );
    return rows.map(mapPreset);
  }

  async createPreset(input: {
    name: string;
    config: CxEliminationConfig;
    createdByUserId: string;
  }): Promise<CxEliminationPreset> {
    const now = new Date().toISOString();
    const id = `cxp_${crypto.randomBytes(6).toString('hex')}`;
    await this.pool.query(
      `INSERT INTO cx_elimination_presets (id, name, rules_json, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.name.trim(), JSON.stringify(input.config), input.createdByUserId, now, now],
    );
    return {
      id,
      name: input.name.trim(),
      config: input.config,
      createdByUserId: input.createdByUserId,
      createdAt: now,
      updatedAt: now,
    };
  }

  async deletePreset(id: string): Promise<boolean> {
    const [result] = await this.pool.query('DELETE FROM cx_elimination_presets WHERE id = ?', [id]);
    return (result as { affectedRows: number }).affectedRows > 0;
  }

  async listAgentStatuses(filters?: {
    batchId?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<CxAgentStatus[]> {
    const ticketFilters: string[] = ['t.is_eliminated = 0', "t.distribution_status = 'assigned'"];
    const params: unknown[] = [];

    if (filters?.batchId) {
      ticketFilters.push('t.batch_id = ?');
      params.push(filters.batchId);
    }
    if (filters?.dateFrom) {
      ticketFilters.push('COALESCE(t.form_submitted_at, t.assigned_at, t.created_at) >= ?');
      params.push(filters.dateFrom);
    }
    if (filters?.dateTo) {
      const endBound =
        filters.dateTo.length === 10 ? `${filters.dateTo}T23:59:59.999Z` : filters.dateTo;
      ticketFilters.push('COALESCE(t.form_submitted_at, t.assigned_at, t.created_at) <= ?');
      params.push(endBound);
    }

    const [rows] = await this.pool.query<CxAgentStatsRowDb[]>(
      `SELECT
        u.id, u.name, u.username, u.sub_role, u.is_on_duty,
        COALESCE(SUM(CASE WHEN t.call_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
        COALESCE(SUM(CASE WHEN t.call_status = 'callback' THEN 1 ELSE 0 END), 0) AS callback_count,
        COALESCE(SUM(CASE WHEN t.call_status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
        COALESCE(SUM(CASE WHEN t.call_status = 'disconnected' THEN 1 ELSE 0 END), 0) AS disconnected_count,
        COALESCE(SUM(CASE WHEN t.conformity_status = 'sesuai' THEN 1 ELSE 0 END), 0) AS sesuai_count,
        COALESCE(SUM(CASE WHEN t.conformity_status = 'tidak_sesuai' THEN 1 ELSE 0 END), 0) AS tidak_sesuai_count,
        COUNT(t.id) AS total_assigned_count
       FROM users u
       LEFT JOIN cx_tickets t
         ON t.assigned_to_user_id = u.id AND ${ticketFilters.join(' AND ')}
       WHERE u.role = 'agent' AND u.is_active = 1
       GROUP BY u.id, u.name, u.username, u.sub_role, u.is_on_duty
       ORDER BY u.is_on_duty DESC, u.name ASC`,
      params,
    );

    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      username: r.username,
      subRole: r.sub_role ?? null,
      isOnDuty: Boolean(r.is_on_duty),
      pendingCount: Number(r.pending_count ?? 0),
      callbackCount: Number(r.callback_count ?? 0),
      completedCount: Number(r.completed_count ?? 0),
      disconnectedCount: Number(r.disconnected_count ?? 0),
      sesuaiCount: Number(r.sesuai_count ?? 0),
      tidakSesuaiCount: Number(r.tidak_sesuai_count ?? 0),
      totalAssignedCount: Number(r.total_assigned_count ?? 0),
    }));
  }

  /**
   * Returns normalized ticket numbers already active in an agent bucket
   * or already worked, so duplicate re-uploads or re-distributions are
   * automatically eliminated.
   */
  async getOccupiedTicketNos(dbConn?: PoolConnection): Promise<Set<string>> {
    const executor = dbConn ?? this.pool;
    const [rows] = await executor.query<Array<RowDataPacket & { ticket_no: string | null }>>(
      `SELECT ticket_no
       FROM cx_tickets
       WHERE ticket_no IS NOT NULL
         AND ticket_no <> ''
         AND ticket_no <> '-'
         AND is_eliminated = 0
         AND (
           distribution_status = 'assigned'
           OR form_submitted_at IS NOT NULL
           OR call_status <> 'pending'
         )`,
    );
    const set = new Set<string>();
    for (const r of rows) {
      const normalized = normalizeCxTicketNo(r.ticket_no);
      if (normalized) set.add(normalized);
    }
    return set;
  }

  private async recalculateBatchCounters(
    dbConn: PoolConnection,
    batchIds: string[],
    nowIso: string,
  ): Promise<void> {
    const uniqueIds = Array.from(new Set(batchIds.filter(Boolean)));
    for (const batchId of uniqueIds) {
      await dbConn.query(
        `UPDATE cx_batches b
         SET total_rows = (
               SELECT COUNT(*) FROM cx_tickets t WHERE t.batch_id = b.id
             ),
             eligible_count = (
               SELECT COUNT(*) FROM cx_tickets t WHERE t.batch_id = b.id AND t.is_eliminated = 0
             ),
             eliminated_count = (
               SELECT COUNT(*) FROM cx_tickets t WHERE t.batch_id = b.id AND t.is_eliminated = 1
             ),
             distributed_count = (
               SELECT COUNT(*) FROM cx_tickets t
               WHERE t.batch_id = b.id AND t.is_eliminated = 0 AND t.distribution_status = 'assigned'
             ),
             updated_at = ?
         WHERE b.id = ?`,
        [nowIso, batchId],
      );
    }
  }

  async distributeBatchTickets(input: {
    batchId: string;
    mode: CxDistributionMode;
    agentIds?: string[];
    globalQuota?: number;
    perAgentQuotas?: Record<string, number>;
    assignedByUserId: string;
  }): Promise<{
    batch: CxBatchRecord;
    assignedCount: number;
    remainingUnassignedCount: number;
    autoEliminatedCount: number;
    breakdown: Array<{ agentId: string; agentName: string; count: number }>;
  }> {
    await this.cleanupExpiredBatches();
    const now = new Date().toISOString();
    const dbConn = await this.pool.getConnection();
    const breakdown: Array<{ agentId: string; agentName: string; count: number }> = [];
    let assignedCount = 0;
    let remainingUnassignedCount = 0;
    let autoEliminatedCount = 0;
    let committedBeforeThrow = false;

    try {
      await dbConn.beginTransaction();

      const [batchRows] = await dbConn.query<CxBatchRowDb[]>(
        'SELECT * FROM cx_batches WHERE id = ? LIMIT 1 FOR UPDATE',
        [input.batchId],
      );
      if (!batchRows[0]) {
        throw new CxRepositoryError(404, 'BATCH_NOT_FOUND', 'Batch upload CX tidak ditemukan.');
      }

      const batchColumns = safeJsonParse<SpreadsheetColumn[]>(batchRows[0].columns_json, []);
      const candidateTicketKeys = resolveTicketCandidateKeys(batchColumns);

      const [dutyAgents] = await dbConn.query<
        Array<RowDataPacket & { id: string; name: string }>
      >(
        "SELECT id, name FROM users WHERE role = 'agent' AND is_active = 1 AND is_on_duty = 1 ORDER BY name ASC",
      );

      const requestedIds = new Set((input.agentIds ?? []).filter(Boolean));
      const targetAgents =
        requestedIds.size > 0
          ? dutyAgents.filter((a) => requestedIds.has(a.id))
          : dutyAgents;

      if (targetAgents.length === 0) {
        throw new CxRepositoryError(
          400,
          'NO_ON_DUTY_AGENTS',
          'Tidak ada Agent CX yang berstatus On-Duty untuk menerima distribusi.',
        );
      }

      const [ticketRows] = await dbConn.query<
        Array<RowDataPacket & { id: string; ticket_no: string | null; cells_json: string }>
      >(
        `SELECT id, ticket_no, cells_json FROM cx_tickets
         WHERE batch_id = ? AND is_eliminated = 0 AND distribution_status = 'unassigned'
         ORDER BY row_number ASC FOR UPDATE`,
        [input.batchId],
      );

      if (ticketRows.length === 0) {
        throw new CxRepositoryError(
          400,
          'NO_ELIGIBLE_TICKETS',
          'Tidak ada tiket lolos eliminasi yang menunggu distribusi pada batch ini.',
        );
      }

      const occupiedTicketNos = await this.getOccupiedTicketNos(dbConn);
      const redundantIds: string[] = [];
      const eligiblePool: Array<{ id: string }> = [];
      const seenPoolTicketNos = new Set<string>();

      for (const row of ticketRows) {
        let normNo = normalizeCxTicketNo(row.ticket_no);
        if (!normNo && candidateTicketKeys.length > 0) {
          const parsedCells = safeJsonParse<Record<string, string>>(row.cells_json, {});
          normNo = extractNormalizedTicketNoFromRow(parsedCells, candidateTicketKeys);
        }
        if (normNo && (occupiedTicketNos.has(normNo) || seenPoolTicketNos.has(normNo))) {
          redundantIds.push(row.id);
          continue;
        }
        if (normNo) {
          seenPoolTicketNos.add(normNo);
        }
        eligiblePool.push({ id: row.id });
      }

      autoEliminatedCount = redundantIds.length;
      if (redundantIds.length > 0) {
        for (let i = 0; i < redundantIds.length; i += BATCH_INSERT_SIZE) {
          const chunk = redundantIds.slice(i, i + BATCH_INSERT_SIZE);
          const placeholders = chunk.map(() => '?').join(', ');
          await dbConn.query(
            `UPDATE cx_tickets
             SET is_eliminated = 1,
                 elimination_reason = ?,
                 updated_at = ?
             WHERE id IN (${placeholders})`,
            [AUTO_REDUNDANT_ELIMINATION_REASON, now, ...chunk],
          );
        }
      }

      if (eligiblePool.length === 0) {
        await this.recalculateBatchCounters(dbConn, [input.batchId], now);
        await dbConn.commit();
        committedBeforeThrow = true;
        throw new CxRepositoryError(
          400,
          'NO_ELIGIBLE_TICKETS',
          `Semua ${autoEliminatedCount} tiket otomatis tereliminasi karena sudah masuk bucket atau pernah dikerjakan agent.`,
        );
      }

      const randomizedTickets = shuffleCryptoInPlace([...eligiblePool]);
      const dispatchAgents =
        input.mode === 'round_robin' ? shuffleCryptoInPlace([...targetAgents]) : targetAgents;

      const assignments = new Map<string, string[]>();
      const quotaLeft = new Map<string, number>();

      for (const agent of dispatchAgents) {
        assignments.set(agent.id, []);
        if (input.mode === 'global_quota') {
          const cap = Math.max(0, Math.floor(Number(input.globalQuota ?? 0)));
          quotaLeft.set(agent.id, cap);
        } else if (input.mode === 'per_agent_quota') {
          const cap = Math.max(0, Math.floor(Number(input.perAgentQuotas?.[agent.id] ?? 0)));
          quotaLeft.set(agent.id, cap);
        } else {
          quotaLeft.set(agent.id, Number.MAX_SAFE_INTEGER);
        }
      }

      let cursor = 0;
      for (const ticket of randomizedTickets) {
        let assigned = false;
        for (let attempt = 0; attempt < dispatchAgents.length; attempt += 1) {
          const idx = (cursor + attempt) % dispatchAgents.length;
          const agent = dispatchAgents[idx]!;
          const rem = quotaLeft.get(agent.id) ?? 0;
          if (rem > 0) {
            assignments.get(agent.id)!.push(ticket.id);
            quotaLeft.set(agent.id, rem - 1);
            cursor = (idx + 1) % dispatchAgents.length;
            assigned = true;
            assignedCount += 1;
            break;
          }
        }
        if (!assigned) {
          break;
        }
      }

      remainingUnassignedCount = eligiblePool.length - assignedCount;

      if (assignedCount === 0) {
        throw new CxRepositoryError(
          400,
          'ZERO_QUOTA',
          'Total kuota distribusi bernilai 0 sehingga tidak ada tiket yang terdistribusi.',
        );
      }

      for (const agent of targetAgents) {
        const ids = assignments.get(agent.id) ?? [];
        breakdown.push({ agentId: agent.id, agentName: agent.name, count: ids.length });
        if (ids.length === 0) continue;

        for (let i = 0; i < ids.length; i += BATCH_INSERT_SIZE) {
          const chunk = ids.slice(i, i + BATCH_INSERT_SIZE);
          const placeholders = chunk.map(() => '?').join(', ');
          await dbConn.query(
            `UPDATE cx_tickets
             SET distribution_status = 'assigned',
                 assigned_to_user_id = ?,
                 assigned_by_user_id = ?,
                 assigned_at = ?,
                 updated_at = ?
             WHERE id IN (${placeholders})`,
            [agent.id, input.assignedByUserId, now, now, ...chunk],
          );
        }
      }

      await this.recalculateBatchCounters(dbConn, [input.batchId], now);

      await dbConn.commit();
    } catch (err) {
      if (!committedBeforeThrow) {
        await safeRollback(dbConn);
      }
      throw err;
    } finally {
      safeRelease(dbConn);
    }

    const updatedBatch = await this.getBatchById(input.batchId);
    if (!updatedBatch) {
      throw new Error('Batch tidak ditemukan setelah distribusi.');
    }

    return {
      batch: updatedBatch,
      assignedCount,
      remainingUnassignedCount,
      autoEliminatedCount,
      breakdown,
    };
  }

  /** Deletes one or more bucket tickets (owner agent, Team Leader CX, or Admin) and syncs batch counters. */
  async deleteTickets(
    ticketIds: string[],
    actor: { userId: string; role: UserRole },
  ): Promise<{ deletedCount: number; deletedIds: string[] }> {
    const uniqueIds = Array.from(new Set(ticketIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new CxRepositoryError(
        400,
        'VALIDATION_ERROR',
        'Pilih minimal 1 tiket yang akan dihapus.',
      );
    }

    const now = new Date().toISOString();
    const dbConn = await this.pool.getConnection();
    const deletedIds: string[] = [];

    try {
      await dbConn.beginTransaction();

      const rows: Array<
        RowDataPacket & {
          id: string;
          batch_id: string;
          assigned_to_user_id: string | null;
        }
      > = [];

      for (let i = 0; i < uniqueIds.length; i += BATCH_INSERT_SIZE) {
        const chunk = uniqueIds.slice(i, i + BATCH_INSERT_SIZE);
        const placeholders = chunk.map(() => '?').join(', ');
        const [chunkRows] = await dbConn.query<
          Array<
            RowDataPacket & {
              id: string;
              batch_id: string;
              assigned_to_user_id: string | null;
            }
          >
        >(
          `SELECT id, batch_id, assigned_to_user_id
           FROM cx_tickets
           WHERE id IN (${placeholders})
           FOR UPDATE`,
          chunk,
        );
        rows.push(...chunkRows);
      }

      if (rows.length === 0) {
        throw new CxRepositoryError(404, 'TICKET_NOT_FOUND', 'Tiket CX tidak ditemukan.');
      }

      if (actor.role !== 'admin' && actor.role !== 'team_leader') {
        const unauthorized = rows.some((r) => r.assigned_to_user_id !== actor.userId);
        if (unauthorized) {
          throw new CxRepositoryError(
            403,
            'NOT_TICKET_OWNER',
            'Hanya Agent CX pemilik tiket, Team Leader CX, atau Admin yang dapat menghapus tiket ini.',
          );
        }
      }

      const affectedBatchIds: string[] = [];
      for (const row of rows) {
        deletedIds.push(row.id);
        affectedBatchIds.push(row.batch_id);
      }

      for (let i = 0; i < deletedIds.length; i += BATCH_INSERT_SIZE) {
        const chunk = deletedIds.slice(i, i + BATCH_INSERT_SIZE);
        const placeholders = chunk.map(() => '?').join(', ');
        await dbConn.query(`DELETE FROM cx_tickets WHERE id IN (${placeholders})`, chunk);
      }

      await this.recalculateBatchCounters(dbConn, affectedBatchIds, now);
      await dbConn.commit();
    } catch (err) {
      await safeRollback(dbConn);
      throw err;
    } finally {
      safeRelease(dbConn);
    }

    return {
      deletedCount: deletedIds.length,
      deletedIds,
    };
  }

  async reassignTicket(
    ticketId: string,
    input: string | { mode?: CxReassignMode; toAgentId?: string },
    actorUserId: string,
  ): Promise<CxTicketRecord> {
    const now = new Date().toISOString();
    const opts =
      typeof input === 'string'
        ? { mode: 'manual' as CxReassignMode, toAgentId: input }
        : input;
    const mode: CxReassignMode =
      opts.mode === 'random_on_duty' || opts.mode === 'unassigned' ? opts.mode : 'manual';

    const dbConn = await this.pool.getConnection();
    try {
      await dbConn.beginTransaction();

      const [ticketRows] = await dbConn.query<CxTicketRowDb[]>(
        'SELECT * FROM cx_tickets WHERE id = ? LIMIT 1 FOR UPDATE',
        [ticketId],
      );
      const ticket = ticketRows[0];
      if (!ticket) {
        throw new CxRepositoryError(404, 'TICKET_NOT_FOUND', 'Tiket CX tidak ditemukan.');
      }
      if (ticket.is_eliminated) {
        throw new CxRepositoryError(
          400,
          'TICKET_ELIMINATED',
          'Tiket yang tereliminasi tidak dapat didistribusikan atau di-reassign.',
        );
      }

      if (mode === 'unassigned') {
        await dbConn.query(
          `UPDATE cx_tickets
           SET distribution_status = 'unassigned',
               assigned_to_user_id = NULL,
               assigned_by_user_id = NULL,
               assigned_at = NULL,
               updated_at = ?
           WHERE id = ?`,
          [now, ticketId],
        );
      } else {
        let resolvedAgentId = '';
        if (mode === 'random_on_duty') {
          const [dutyAgents] = await dbConn.query<Array<RowDataPacket & { id: string }>>(
            "SELECT id FROM users WHERE role = 'agent' AND is_active = 1 AND is_on_duty = 1 ORDER BY name ASC",
          );
          if (dutyAgents.length === 0) {
            throw new CxRepositoryError(
              400,
              'NO_ON_DUTY_AGENTS',
              'Belum ada Agent CX yang berstatus Ready / On-Duty untuk menerima tiket acak.',
            );
          }
          const candidates = ticket.assigned_to_user_id
            ? dutyAgents.filter((a) => a.id !== ticket.assigned_to_user_id)
            : dutyAgents;
          if (candidates.length === 0) {
            throw new CxRepositoryError(
              400,
              'NO_OTHER_ON_DUTY_AGENTS',
              'Tidak ada Agent CX lain yang berstatus Ready / On-Duty selain agent saat ini.',
            );
          }
          resolvedAgentId = candidates[crypto.randomInt(candidates.length)]!.id;
        } else {
          const requestedAgentId = (opts.toAgentId ?? '').trim();
          const [agentRows] = await dbConn.query<Array<RowDataPacket & { id: string }>>(
            "SELECT id FROM users WHERE id = ? AND role = 'agent' AND is_active = 1 LIMIT 1",
            [requestedAgentId],
          );
          if (!agentRows[0]) {
            throw new CxRepositoryError(
              404,
              'AGENT_NOT_FOUND',
              'Agent CX tujuan tidak ditemukan atau tidak aktif.',
            );
          }
          resolvedAgentId = requestedAgentId;
        }

        await dbConn.query(
          `UPDATE cx_tickets
           SET distribution_status = 'assigned',
               assigned_to_user_id = ?,
               assigned_by_user_id = ?,
               assigned_at = ?,
               updated_at = ?
           WHERE id = ?`,
          [resolvedAgentId, actorUserId, now, now, ticketId],
        );
      }

      await dbConn.query(
        `UPDATE cx_batches b
         SET distributed_count = (
           SELECT COUNT(*) FROM cx_tickets t
           WHERE t.batch_id = b.id AND t.is_eliminated = 0 AND t.distribution_status = 'assigned'
         ),
         updated_at = ?
         WHERE b.id = ?`,
        [now, ticket.batch_id],
      );

      await dbConn.commit();
    } catch (err) {
      await safeRollback(dbConn);
      throw err;
    } finally {
      safeRelease(dbConn);
    }

    const updated = await this.getTicketById(ticketId);
    if (!updated) {
      throw new Error('Tiket tidak ditemukan setelah reassign.');
    }
    return updated;
  }

  async getTicketById(ticketId: string): Promise<CxTicketRecord | null> {
    const [rows] = await this.pool.query<CxTicketRowDb[]>(
      `SELECT t.*,
              b.batch_name,
              assignee.name AS assigned_to_name,
              updater.name AS form_updated_by_name
       FROM cx_tickets t
       LEFT JOIN cx_batches b ON b.id = t.batch_id
       LEFT JOIN users assignee ON assignee.id = t.assigned_to_user_id
       LEFT JOIN users updater ON updater.id = t.form_updated_by_user_id
       WHERE t.id = ? LIMIT 1`,
      [ticketId],
    );
    return rows[0] ? mapTicket(rows[0]) : null;
  }

  private buildTicketFilterQuery(filters: {
    batchId?: string;
    scope?: 'all' | 'eligible' | 'eliminated' | 'unassigned' | 'assigned' | 'bucket' | 'results';
    assignedToUserId?: string;
    callStatus?: CxCallStatus;
    serviceType?: CxServiceType;
    callOutcome?: CxCallOutcome;
    conformityStatus?: CxConformityStatus;
    nsFollowup?: CxNsFollowupFilter;
    category?: string;
    dateFrom?: string;
    dateTo?: string;
    q?: string;
  }): { whereSql: string; params: unknown[]; orderSql: string } {
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters.batchId) {
      clauses.push('t.batch_id = ?');
      params.push(filters.batchId);
    }

    switch (filters.scope) {
      case 'eligible':
        clauses.push('t.is_eliminated = 0');
        break;
      case 'eliminated':
        clauses.push('t.is_eliminated = 1');
        break;
      case 'unassigned':
        clauses.push("t.is_eliminated = 0 AND t.distribution_status = 'unassigned'");
        break;
      case 'assigned':
        clauses.push("t.is_eliminated = 0 AND t.distribution_status = 'assigned'");
        break;
      case 'bucket':
        clauses.push("t.is_eliminated = 0 AND t.distribution_status = 'assigned'");
        if (!filters.callStatus) {
          clauses.push("t.call_status <> 'disconnected'");
        }
        break;
      case 'results':
        clauses.push(
          "t.is_eliminated = 0 AND t.distribution_status = 'assigned' AND (t.form_submitted_at IS NOT NULL OR t.call_status <> 'pending')",
        );
        break;
      default:
        break;
    }

    if (filters.assignedToUserId) {
      clauses.push('t.assigned_to_user_id = ?');
      params.push(filters.assignedToUserId);
    }
    if (filters.callStatus) {
      clauses.push('t.call_status = ?');
      params.push(filters.callStatus);
    }
    if (filters.serviceType) {
      clauses.push('t.service_type = ?');
      params.push(filters.serviceType);
    }
    if (filters.callOutcome) {
      clauses.push('t.call_outcome = ?');
      params.push(filters.callOutcome);
    }
    if (filters.conformityStatus) {
      clauses.push('t.conformity_status = ?');
      params.push(filters.conformityStatus);
    }
    if (filters.nsFollowup === 'outbound_call') {
      clauses.push("COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (Outbound call)%'");
    } else if (filters.nsFollowup === 'wa_myicon') {
      clauses.push(
        "COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)%'",
      );
    } else if (filters.nsFollowup === 'perlu_ns') {
      clauses.push(
        "(COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (Outbound call)%' OR COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)%')",
      );
    } else if (filters.nsFollowup === 'tidak_perlu') {
      clauses.push("COALESCE(t.form_answers_json, '') LIKE '%Tidak perlu tindak lanjut NS%'");
    } else if (filters.nsFollowup === 'none') {
      clauses.push(
        "(t.form_answers_json IS NULL OR (t.form_answers_json NOT LIKE '%Perlu tindak lanjut NS%' AND t.form_answers_json NOT LIKE '%Tidak perlu tindak lanjut NS%'))",
      );
    }
    if (filters.category?.trim()) {
      const cat = filters.category.trim().toLowerCase();
      const activationSqlExpr =
        "(LOWER(COALESCE(t.source_category, '')) LIKE '%aktivasi%' OR LOWER(COALESCE(t.source_category, '')) LIKE '%activation%' OR LOWER(COALESCE(t.source_category, '')) LIKE '%psb%' OR LOWER(COALESCE(t.source_category, '')) LIKE '%pasang%' OR LOWER(COALESCE(t.source_category, '')) LIKE '%instalasi%' OR LOWER(t.cells_json) LIKE '%\"col_0\":\"installation list\"%')";
      if (cat === 'aktivasi' || cat === 'new_activation') {
        clauses.push(`(t.service_type = 'new_activation' OR (t.service_type IS NULL AND ${activationSqlExpr}))`);
      } else if (cat === 'gangguan' || cat === 'keluhan') {
        clauses.push(`(t.service_type = 'keluhan' OR (t.service_type IS NULL AND NOT ${activationSqlExpr}))`);
      } else {
        clauses.push("LOWER(COALESCE(t.source_category, '')) = LOWER(?)");
        params.push(filters.category.trim());
      }
    }
    if (filters.dateFrom) {
      clauses.push('COALESCE(t.form_submitted_at, t.assigned_at, t.created_at) >= ?');
      params.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      const endBound =
        filters.dateTo.length === 10 ? `${filters.dateTo}T23:59:59.999Z` : filters.dateTo;
      clauses.push('COALESCE(t.form_submitted_at, t.assigned_at, t.created_at) <= ?');
      params.push(endBound);
    }
    if (filters.q?.trim()) {
      const like = `%${filters.q.trim().toLowerCase()}%`;
      clauses.push(
        "(LOWER(t.search_text) LIKE ? OR LOWER(COALESCE(t.agent_notes, '')) LIKE ? OR LOWER(COALESCE(t.discrepancy_reason, '')) LIKE ? OR LOWER(COALESCE(assignee.name, '')) LIKE ?)",
      );
      params.push(like, like, like, like);
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';

    let orderSql = 'ORDER BY t.created_at DESC, t.row_number ASC';
    if (filters.scope === 'results') {
      orderSql = 'ORDER BY COALESCE(t.form_updated_at, t.form_submitted_at, t.assigned_at) DESC, t.row_number ASC';
    } else if (filters.scope === 'bucket') {
      orderSql =
        "ORDER BY FIELD(t.call_status, 'pending', 'callback', 'completed', 'disconnected'), t.assigned_at DESC, t.row_number ASC";
    } else if (filters.batchId) {
      orderSql = 'ORDER BY t.row_number ASC';
    }

    return { whereSql, params, orderSql };
  }

  async queryTickets(filters: {
    batchId?: string;
    scope?: 'all' | 'eligible' | 'eliminated' | 'unassigned' | 'assigned' | 'bucket' | 'results';
    assignedToUserId?: string;
    callStatus?: CxCallStatus;
    serviceType?: CxServiceType;
    callOutcome?: CxCallOutcome;
    conformityStatus?: CxConformityStatus;
    nsFollowup?: CxNsFollowupFilter;
    category?: string;
    dateFrom?: string;
    dateTo?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: CxTicketRecord[];
    totalItems: number;
    page: number;
    pageSize: number;
    totalPages: number;
    statusCounts?: {
      pending: number;
      callback: number;
      completed: number;
      disconnected: number;
    };
    nsCounts?: CxNsFollowupCounts;
  }> {
    await this.cleanupExpiredBatches();
    const pageSize = Math.max(1, Math.min(100, filters.pageSize ?? 25));
    const { whereSql, params, orderSql } = this.buildTicketFilterQuery(filters);

    const [countRows] = await this.pool.query<Array<RowDataPacket & { cnt: number }>>(
      `SELECT COUNT(*) AS cnt
       FROM cx_tickets t
       LEFT JOIN users assignee ON assignee.id = t.assigned_to_user_id
       ${whereSql}`,
      params,
    );
    const totalItems = Number(countRows[0]?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const page = Math.max(1, Math.min(totalPages, filters.page ?? 1));
    const offset = (page - 1) * pageSize;

    const [rows] = await this.pool.query<CxTicketRowDb[]>(
      `SELECT t.*,
              b.batch_name,
              assignee.name AS assigned_to_name,
              updater.name AS form_updated_by_name
       FROM cx_tickets t
       LEFT JOIN cx_batches b ON b.id = t.batch_id
       LEFT JOIN users assignee ON assignee.id = t.assigned_to_user_id
       LEFT JOIN users updater ON updater.id = t.form_updated_by_user_id
       ${whereSql}
       ${orderSql}
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );

    let statusCounts:
      | { pending: number; callback: number; completed: number; disconnected: number }
      | undefined;

    if (filters.scope === 'bucket') {
      // Aggregate per-status bucket tab counts matching current non-status filters
      const summaryFilter = this.buildTicketFilterQuery({
        ...filters,
        scope: 'assigned',
        callStatus: undefined,
      });
      const [statusRows] = await this.pool.query<
        Array<
          RowDataPacket & {
            pending_count: number;
            callback_count: number;
            completed_count: number;
            disconnected_count: number;
          }
        >
      >(
        `SELECT
          COALESCE(SUM(CASE WHEN t.call_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
          COALESCE(SUM(CASE WHEN t.call_status = 'callback' THEN 1 ELSE 0 END), 0) AS callback_count,
          COALESCE(SUM(CASE WHEN t.call_status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
          COALESCE(SUM(CASE WHEN t.call_status = 'disconnected' THEN 1 ELSE 0 END), 0) AS disconnected_count
         FROM cx_tickets t
         LEFT JOIN users assignee ON assignee.id = t.assigned_to_user_id
         ${summaryFilter.whereSql}`,
        summaryFilter.params,
      );
      const stats = statusRows[0];
      statusCounts = {
        pending: Number(stats?.pending_count ?? 0),
        callback: Number(stats?.callback_count ?? 0),
        completed: Number(stats?.completed_count ?? 0),
        disconnected: Number(stats?.disconnected_count ?? 0),
      };
    }

    let nsCounts: CxNsFollowupCounts | undefined;
    if (filters.scope === 'results') {
      const nsFilterSummary = this.buildTicketFilterQuery({
        ...filters,
        nsFollowup: undefined,
      });
      const [nsRows] = await this.pool.query<
        Array<
          RowDataPacket & {
            total_cnt: number;
            outbound_cnt: number;
            wa_cnt: number;
            perlu_cnt: number;
            tidak_perlu_cnt: number;
          }
        >
      >(
        `SELECT
          COUNT(*) AS total_cnt,
          COALESCE(SUM(CASE WHEN COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (Outbound call)%' THEN 1 ELSE 0 END), 0) AS outbound_cnt,
          COALESCE(SUM(CASE WHEN COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)%' THEN 1 ELSE 0 END), 0) AS wa_cnt,
          COALESCE(SUM(CASE WHEN COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (Outbound call)%' OR COALESCE(t.form_answers_json, '') LIKE '%Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)%' THEN 1 ELSE 0 END), 0) AS perlu_cnt,
          COALESCE(SUM(CASE WHEN COALESCE(t.form_answers_json, '') LIKE '%Tidak perlu tindak lanjut NS%' THEN 1 ELSE 0 END), 0) AS tidak_perlu_cnt
         FROM cx_tickets t
         LEFT JOIN users assignee ON assignee.id = t.assigned_to_user_id
         ${nsFilterSummary.whereSql}`,
        nsFilterSummary.params,
      );
      const nsRow = nsRows[0];
      const total = Number(nsRow?.total_cnt ?? 0);
      const perluNs = Number(nsRow?.perlu_cnt ?? 0);
      const tidakPerlu = Number(nsRow?.tidak_perlu_cnt ?? 0);
      nsCounts = {
        total,
        outboundCall: Number(nsRow?.outbound_cnt ?? 0),
        waMyIcon: Number(nsRow?.wa_cnt ?? 0),
        perluNs,
        tidakPerlu,
        belumDiisi: Math.max(0, total - perluNs - tidakPerlu),
      };
    }

    return {
      items: rows.map(mapTicket),
      totalItems,
      page,
      pageSize,
      totalPages,
      ...(statusCounts ? { statusCounts } : {}),
      ...(nsCounts ? { nsCounts } : {}),
    };
  }

  async exportTickets(filters: {
    batchId?: string;
    scope?: 'all' | 'eligible' | 'eliminated' | 'unassigned' | 'assigned' | 'bucket' | 'results';
    assignedToUserId?: string;
    callStatus?: CxCallStatus;
    serviceType?: CxServiceType;
    callOutcome?: CxCallOutcome;
    conformityStatus?: CxConformityStatus;
    nsFollowup?: CxNsFollowupFilter;
    category?: string;
    dateFrom?: string;
    dateTo?: string;
    q?: string;
  }): Promise<{ tickets: CxTicketRecord[]; columns: SpreadsheetColumn[] }> {
    const { whereSql, params, orderSql } = this.buildTicketFilterQuery(filters);

    const [rows] = await this.pool.query<CxTicketRowDb[]>(
      `SELECT t.*,
              b.batch_name,
              assignee.name AS assigned_to_name,
              updater.name AS form_updated_by_name
       FROM cx_tickets t
       LEFT JOIN cx_batches b ON b.id = t.batch_id
       LEFT JOIN users assignee ON assignee.id = t.assigned_to_user_id
       LEFT JOIN users updater ON updater.id = t.form_updated_by_user_id
       ${whereSql}
       ${orderSql}
       LIMIT 20000`,
      params,
    );

    const tickets = rows.map(mapTicket);
    let columns: SpreadsheetColumn[] = [];
    if (filters.batchId) {
      const batch = await this.getBatchById(filters.batchId);
      columns = batch?.columns ?? [];
    } else if (tickets.length > 0) {
      const firstBatch = await this.getBatchById(tickets[0]!.batchId);
      columns = firstBatch?.columns ?? [];
    }

    return { tickets, columns };
  }

  async submitTicketForm(
    ticketId: string,
    payload: {
      serviceType: CxServiceType;
      callOutcome: CxCallOutcome;
      conformityStatus: CxConformityStatus;
      callStatus?: CxCallStatus;
      discrepancyReason?: string | null;
      agentNotes?: string | null;
      callbackAt?: string | null;
      formAnswers?: CxGangguanFormAnswers | null;
    },
    actor: { userId: string; role: UserRole },
  ): Promise<CxTicketRecord> {
    const existing = await this.getTicketById(ticketId);
    if (!existing) {
      throw new CxRepositoryError(404, 'TICKET_NOT_FOUND', 'Tiket CX tidak ditemukan.');
    }
    if (existing.isEliminated || existing.distributionStatus !== 'assigned') {
      throw new CxRepositoryError(
        400,
        'TICKET_NOT_ASSIGNED',
        'Tiket harus berstatus lolos eliminasi dan sudah terdistribusi sebelum pengisian form.',
      );
    }
    if (
      actor.role !== 'admin' &&
      actor.role !== 'team_leader' &&
      existing.assignedToUserId !== actor.userId
    ) {
      throw new CxRepositoryError(
        403,
        'NOT_TICKET_OWNER',
        'Hanya Agent CX pemilik tiket, Team Leader CX, atau Admin yang dapat mengisi atau mengedit form tiket ini.',
      );
    }

    let nextCallStatus: CxCallStatus = payload.callStatus ?? 'completed';
    if (!payload.callStatus) {
      if (payload.callOutcome === 'tersambung') {
        nextCallStatus =
          payload.conformityStatus === 'belum_terkonfirmasi' ? 'callback' : 'completed';
      } else if (payload.callOutcome === 'minta_callback') {
        nextCallStatus = 'callback';
      } else {
        nextCallStatus = 'disconnected';
      }
    }

    const now = new Date().toISOString();
    const submittedAt = existing.formSubmittedAt ?? now;
    const discrepancyReason = payload.discrepancyReason?.trim() || null;
    const agentNotes = payload.agentNotes?.trim() || null;
    const callbackAt = payload.callbackAt?.trim() || null;
    const nextFormAnswers =
      payload.formAnswers !== undefined ? payload.formAnswers : (existing.formAnswers ?? null);
    const formAnswersJson = nextFormAnswers ? JSON.stringify(nextFormAnswers) : null;

    await this.pool.query(
      `UPDATE cx_tickets
       SET call_status = ?,
           service_type = ?,
           call_outcome = ?,
           conformity_status = ?,
           discrepancy_reason = ?,
           agent_notes = ?,
           callback_at = ?,
           form_answers_json = ?,
           form_submitted_at = ?,
           form_updated_at = ?,
           form_updated_by_user_id = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        nextCallStatus,
        payload.serviceType,
        payload.callOutcome,
        payload.conformityStatus,
        discrepancyReason,
        agentNotes,
        callbackAt,
        formAnswersJson,
        submittedAt,
        now,
        actor.userId,
        now,
        ticketId,
      ],
    );

    const updated = await this.getTicketById(ticketId);
    if (!updated) {
      throw new Error('Tiket tidak ditemukan setelah menyimpan form.');
    }
    return updated;
  }

  async getSbuTargetConfig(): Promise<CxSbuTargetConfig> {
    const [rows] = await this.pool.query<
      Array<RowDataPacket & { config_json: string; updated_at: string }>
    >('SELECT config_json, updated_at FROM cx_sbu_target_settings WHERE id = 1 LIMIT 1');
    const row = rows[0];
    if (!row) {
      return buildDefaultSbuTargetConfig();
    }
    const parsed = safeJsonParse<Record<string, unknown>>(row.config_json, {});
    return normalizeSbuTargetConfig({ ...parsed, updatedAt: row.updated_at });
  }

  async updateSbuTargetConfig(
    rawConfig: unknown,
    actorUserId?: string | null,
  ): Promise<CxSbuTargetConfig> {
    const now = new Date().toISOString();
    const normalized = normalizeSbuTargetConfig(rawConfig);
    const persisted: CxSbuTargetConfig = {
      myIconBaselineConnected: normalized.myIconBaselineConnected,
      rows: normalized.rows,
      updatedAt: now,
    };

    await this.pool.query(
      `INSERT INTO cx_sbu_target_settings (id, config_json, updated_by_user_id, updated_at)
       VALUES (1, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         config_json = VALUES(config_json),
         updated_by_user_id = VALUES(updated_by_user_id),
         updated_at = VALUES(updated_at)`,
      [JSON.stringify(persisted), actorUserId ?? null, now],
    );

    return persisted;
  }

  async getDashboardSummary(filters?: {
    batchId?: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<CxDashboardSummary> {
    await this.cleanupExpiredBatches();
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (filters?.batchId) {
      clauses.push('batch_id = ?');
      params.push(filters.batchId);
    }
    if (filters?.dateFrom) {
      clauses.push('created_at >= ?');
      params.push(parseWibDateBound(filters.dateFrom, 'start'));
    }
    if (filters?.dateTo) {
      clauses.push('created_at <= ?');
      params.push(parseWibDateBound(filters.dateTo, 'end'));
    }

    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const eligibleWhereSql =
      clauses.length > 0
        ? `WHERE is_eliminated = 0 AND ${clauses.join(' AND ')}`
        : 'WHERE is_eliminated = 0';

    const mvClauses: string[] = [];
    const mvParams: unknown[] = [];
    if (filters?.dateFrom) {
      mvClauses.push('COALESCE(form_submitted_at, created_at) >= ?');
      mvParams.push(parseWibDateBound(filters.dateFrom, 'start'));
    }
    if (filters?.dateTo) {
      mvClauses.push('COALESCE(form_submitted_at, created_at) <= ?');
      mvParams.push(parseWibDateBound(filters.dateTo, 'end'));
    }
    const mvWhereSql = mvClauses.length > 0 ? `WHERE ${mvClauses.join(' AND ')}` : '';

    const [aggRows] = await this.pool.query<Array<RowDataPacket & Record<string, unknown>>>(
      `SELECT
        COUNT(*) AS total_uploaded,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 THEN 1 ELSE 0 END), 0) AS total_eligible,
        COALESCE(SUM(CASE WHEN is_eliminated = 1 THEN 1 ELSE 0 END), 0) AS total_eliminated,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND distribution_status = 'unassigned' THEN 1 ELSE 0 END), 0) AS total_unassigned,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND distribution_status = 'assigned' THEN 1 ELSE 0 END), 0) AS total_distributed,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND distribution_status = 'assigned' AND call_status = 'pending' THEN 1 ELSE 0 END), 0) AS pending_count,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND distribution_status = 'assigned' AND call_status = 'callback' THEN 1 ELSE 0 END), 0) AS callback_count,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND distribution_status = 'assigned' AND call_status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_count,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND distribution_status = 'assigned' AND call_status = 'disconnected' THEN 1 ELSE 0 END), 0) AS disconnected_count,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND conformity_status = 'sesuai' THEN 1 ELSE 0 END), 0) AS sesuai_count,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND conformity_status = 'tidak_sesuai' THEN 1 ELSE 0 END), 0) AS tidak_sesuai_count,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'keluhan' THEN 1 ELSE 0 END), 0) AS keluhan_total,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'keluhan' AND call_status = 'completed' THEN 1 ELSE 0 END), 0) AS keluhan_completed,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'keluhan' AND conformity_status = 'sesuai' THEN 1 ELSE 0 END), 0) AS keluhan_sesuai,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'keluhan' AND conformity_status = 'tidak_sesuai' THEN 1 ELSE 0 END), 0) AS keluhan_tidak_sesuai,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'new_activation' THEN 1 ELSE 0 END), 0) AS na_total,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'new_activation' AND call_status = 'completed' THEN 1 ELSE 0 END), 0) AS na_completed,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'new_activation' AND conformity_status = 'sesuai' THEN 1 ELSE 0 END), 0) AS na_sesuai,
        COALESCE(SUM(CASE WHEN is_eliminated = 0 AND service_type = 'new_activation' AND conformity_status = 'tidak_sesuai' THEN 1 ELSE 0 END), 0) AS na_tidak_sesuai
       FROM cx_tickets
       ${whereSql}`,
      params,
    );

    const [agents, targetConfig, [eligibleTicketRows], [batchColRows], [mvSurveyRows]] = await Promise.all([
      this.listAgentStatuses(filters),
      this.getSbuTargetConfig(),
      this.pool.query<
        Array<
          RowDataPacket & {
            batch_id: string;
            cells_json: string;
            is_eliminated: number;
            distribution_status: 'unassigned' | 'assigned';
            call_status: CxCallStatus;
            service_type: CxServiceType | null;
            call_outcome: CxCallOutcome | null;
            source_category: string | null;
            form_answers_json: string | null;
            form_submitted_at: string | null;
            form_updated_at: string | null;
            updated_at: string;
          }
        >
      >(
        `SELECT batch_id, cells_json, is_eliminated, distribution_status, call_status,
                service_type, call_outcome, source_category, form_answers_json,
                form_submitted_at, form_updated_at, updated_at
         FROM cx_tickets
         ${eligibleWhereSql}`,
        params,
      ),
      this.pool.query<Array<RowDataPacket & { id: string; columns_json: string }>>(
        'SELECT id, columns_json FROM cx_batches',
      ),
      filters?.batchId
        ? Promise.resolve([[] as Array<RowDataPacket>])
        : this.pool.query<
            Array<
              RowDataPacket & {
                call_status: CxCallStatus;
                call_outcome: CxCallOutcome | null;
                myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
                used_voip: 'ya' | 'tidak' | null;
                voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
                form_answers_json: string | null;
                form_submitted_at: string;
                form_updated_at: string;
                created_at: string;
              }
            >
          >(
            `SELECT call_status, call_outcome, myicon_satisfaction, used_voip,
                    voip_satisfaction, form_answers_json, form_submitted_at,
                    form_updated_at, created_at
             FROM cx_myicon_voip_surveys
             ${mvWhereSql}`,
            mvParams,
          ),
    ]);

    const columnsByBatchId = new Map<string, SpreadsheetColumn[]>();
    for (const b of batchColRows) {
      columnsByBatchId.set(b.id, safeJsonParse<SpreadsheetColumn[]>(b.columns_json, []));
    }

    const analytics = computeCxSbuAndMyIconAnalytics({
      tickets: eligibleTicketRows.map((r) => ({
        batchId: r.batch_id,
        cells: safeJsonParse<Record<string, string>>(r.cells_json, {}),
        isEliminated: Boolean(r.is_eliminated),
        distributionStatus: r.distribution_status,
        callStatus: r.call_status,
        serviceType: r.service_type,
        callOutcome: r.call_outcome,
        sourceCategory: r.source_category,
        formAnswers: safeJsonParse<CxGangguanFormAnswers | null>(r.form_answers_json ?? null, null),
        formSubmittedAt: r.form_submitted_at,
        formUpdatedAt: r.form_updated_at,
        updatedAt: r.updated_at,
      })),
      myIconVoipSurveys: (mvSurveyRows as Array<
        RowDataPacket & {
          call_status: CxCallStatus;
          call_outcome: CxCallOutcome | null;
          myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          used_voip: 'ya' | 'tidak' | null;
          voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          form_answers_json: string | null;
          form_submitted_at: string;
          form_updated_at: string;
          created_at: string;
        }
      >).map((r) => ({
        callStatus: r.call_status,
        callOutcome: r.call_outcome,
        myIconSatisfaction: r.myicon_satisfaction,
        usedVoip: r.used_voip,
        voipSatisfaction: r.voip_satisfaction,
        formAnswers: safeJsonParse<CxMyIconVoipFormAnswers>(r.form_answers_json ?? null, {}),
        formSubmittedAt: r.form_submitted_at,
        formUpdatedAt: r.form_updated_at,
        createdAt: r.created_at,
      })),
      columnsByBatchId,
      targetConfig,
      dateFrom: filters?.dateFrom,
      dateTo: filters?.dateTo,
    });

    const row = aggRows[0] ?? {};

    return {
      totalUploaded: Number(row.total_uploaded ?? 0),
      totalEligible: Number(row.total_eligible ?? 0),
      totalEliminated: Number(row.total_eliminated ?? 0),
      totalUnassigned: Number(row.total_unassigned ?? 0),
      totalDistributed: Number(row.total_distributed ?? 0),
      pendingCount: Number(row.pending_count ?? 0),
      callbackCount: Number(row.callback_count ?? 0),
      completedCount: Number(row.completed_count ?? 0),
      disconnectedCount: Number(row.disconnected_count ?? 0),
      sesuaiCount: Number(row.sesuai_count ?? 0),
      tidakSesuaiCount: Number(row.tidak_sesuai_count ?? 0),
      keluhanStats: {
        total: Number(row.keluhan_total ?? 0),
        completed: Number(row.keluhan_completed ?? 0),
        sesuai: Number(row.keluhan_sesuai ?? 0),
        tidakSesuai: Number(row.keluhan_tidak_sesuai ?? 0),
      },
      newActivationStats: {
        total: Number(row.na_total ?? 0),
        completed: Number(row.na_completed ?? 0),
        sesuai: Number(row.na_sesuai ?? 0),
        tidakSesuai: Number(row.na_tidak_sesuai ?? 0),
      },
      agents,
      sbuTargets: analytics.sbuTargets,
      sbuReport: analytics.sbuReport,
      myIconTrend: analytics.myIconTrend,
    };
  }

  async recordAgentActivity(input: {
    agentUserId: string;
    agentName: string;
    agentUsername: string;
    eventType: CxAgentActivityEventType;
    actorUserId?: string | null;
    actorName?: string | null;
    note?: string | null;
    createdAt?: string;
  }): Promise<CxAgentActivityLog> {
    const id = `cxl_${crypto.randomBytes(6).toString('hex')}`;
    const createdAt = input.createdAt ?? new Date().toISOString();
    const actorUserId = input.actorUserId ?? input.agentUserId;
    const actorName = input.actorName ?? input.agentName;
    const note = input.note?.trim().slice(0, 250) || null;

    await this.pool.query(
      `INSERT INTO cx_agent_activity_logs (
        id, agent_user_id, agent_name, agent_username, event_type,
        actor_user_id, actor_name, note, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.agentUserId,
        input.agentName.slice(0, 120),
        input.agentUsername.slice(0, 80),
        input.eventType,
        actorUserId,
        actorName ? actorName.slice(0, 120) : null,
        note,
        createdAt,
      ],
    );

    return {
      id,
      agentUserId: input.agentUserId,
      agentName: input.agentName,
      agentUsername: input.agentUsername,
      eventType: input.eventType,
      actorUserId,
      actorName,
      note,
      createdAt,
    };
  }

  async listAgentActivityLogs(filters?: {
    agentUserId?: string;
    eventType?: CxAgentActivityEventType;
    dateFrom?: string;
    dateTo?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: CxAgentActivityLog[];
    totalItems: number;
    page: number;
    pageSize: number;
    totalPages: number;
    todayStats: CxAgentActivityTodayStats;
    shifts: CxAgentShiftSession[];
    shiftsTotalItems: number;
    shiftsTotalPages: number;
  }> {
    const pageSize = Math.max(1, Math.min(100, filters?.pageSize ?? 25));
    const baseClauses: string[] = [];
    const baseParams: unknown[] = [];

    if (filters?.agentUserId) {
      baseClauses.push('agent_user_id = ?');
      baseParams.push(filters.agentUserId);
    }
    if (filters?.dateFrom) {
      baseClauses.push('created_at >= ?');
      baseParams.push(parseWibDateBound(filters.dateFrom, 'start'));
    }
    if (filters?.dateTo) {
      baseClauses.push('created_at <= ?');
      baseParams.push(parseWibDateBound(filters.dateTo, 'end'));
    }

    const clauses = [...baseClauses];
    const params = [...baseParams];

    if (filters?.eventType) {
      clauses.push('event_type = ?');
      params.push(filters.eventType);
    }
    if (filters?.q?.trim()) {
      const like = `%${filters.q.trim().toLowerCase()}%`;
      clauses.push(
        "(LOWER(agent_name) LIKE ? OR LOWER(agent_username) LIKE ? OR LOWER(COALESCE(actor_name, '')) LIKE ? OR LOWER(COALESCE(note, '')) LIKE ?)",
      );
      params.push(like, like, like, like);
    }

    const baseWhereSql = baseClauses.length > 0 ? `WHERE ${baseClauses.join(' AND ')}` : '';
    const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const todayCutoffIso = getJakartaDayCutoffIso();

    const [[countRows], [todayRows], [shiftRawRows], [agentDutyRows]] = await Promise.all([
      this.pool.query<Array<RowDataPacket & { cnt: number }>>(
        `SELECT COUNT(*) AS cnt FROM cx_agent_activity_logs ${whereSql}`,
        params,
      ),
      this.pool.query<
        Array<
          RowDataPacket & {
            login_cnt: number | string;
            on_duty_cnt: number | string;
            end_shift_cnt: number | string;
            logout_cnt: number | string;
          }
        >
      >(
        `SELECT
          COALESCE(SUM(CASE WHEN event_type = 'login' THEN 1 ELSE 0 END), 0) AS login_cnt,
          COALESCE(SUM(CASE WHEN event_type = 'on_duty' THEN 1 ELSE 0 END), 0) AS on_duty_cnt,
          COALESCE(SUM(CASE WHEN event_type = 'end_shift' THEN 1 ELSE 0 END), 0) AS end_shift_cnt,
          COALESCE(SUM(CASE WHEN event_type = 'logout' THEN 1 ELSE 0 END), 0) AS logout_cnt
         FROM cx_agent_activity_logs
         WHERE created_at >= ?`,
        [todayCutoffIso],
      ),
      this.pool.query<CxAgentActivityLogRowDb[]>(
        `SELECT * FROM cx_agent_activity_logs ${baseWhereSql} ORDER BY created_at ASC LIMIT 2000`,
        baseParams,
      ),
      this.pool.query<Array<RowDataPacket & { id: string; is_on_duty: number }>>(
        "SELECT id, is_on_duty FROM users WHERE role = 'agent'",
      ),
    ]);

    const totalItems = Number(countRows[0]?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const requestedPage = Math.max(1, filters?.page ?? 1);
    const page = Math.min(totalPages, requestedPage);
    const offset = (page - 1) * pageSize;

    const [rows] = await this.pool.query<CxAgentActivityLogRowDb[]>(
      `SELECT * FROM cx_agent_activity_logs
       ${whereSql}
       ORDER BY created_at DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );

    const activeDutyByAgent = new Map<string, boolean>(
      agentDutyRows.map((a) => [a.id, Boolean(a.is_on_duty)]),
    );
    let shifts = buildCxShiftSessions(
      shiftRawRows.map(mapActivityLogRow),
      activeDutyByAgent,
    );

    if (filters?.eventType) {
      shifts = shifts.filter((s) => {
        if (filters.eventType === 'login') return Boolean(s.loginAt);
        if (filters.eventType === 'on_duty') return Boolean(s.onDutyAt);
        if (filters.eventType === 'end_shift') return Boolean(s.endShiftAt);
        if (filters.eventType === 'logout') return Boolean(s.logoutAt);
        return true;
      });
    }
    if (filters?.q?.trim()) {
      const needle = filters.q.trim().toLowerCase();
      shifts = shifts.filter(
        (s) =>
          s.agentName.toLowerCase().includes(needle) ||
          s.agentUsername.toLowerCase().includes(needle) ||
          (s.actorName ?? '').toLowerCase().includes(needle) ||
          (s.note ?? '').toLowerCase().includes(needle),
      );
    }

    const shiftsTotalItems = shifts.length;
    const shiftsTotalPages = Math.max(1, Math.ceil(shiftsTotalItems / pageSize));
    const shiftPage = Math.min(shiftsTotalPages, requestedPage);
    const shiftOffset = (shiftPage - 1) * pageSize;
    const pagedShifts = shifts.slice(shiftOffset, shiftOffset + pageSize);

    const today = todayRows[0];
    return {
      items: rows.map(mapActivityLogRow),
      totalItems,
      page,
      pageSize,
      totalPages,
      todayStats: {
        loginCount: Number(today?.login_cnt ?? 0),
        onDutyCount: Number(today?.on_duty_cnt ?? 0),
        endShiftCount: Number(today?.end_shift_cnt ?? 0),
        logoutCount: Number(today?.logout_cnt ?? 0),
      },
      shifts: pagedShifts,
      shiftsTotalItems,
      shiftsTotalPages,
    };
  }

  async getReportTemplateConfig(): Promise<CxShiftReportTemplateConfig> {
    const [rows] = await this.pool.query<
      Array<RowDataPacket & { config_json: string; updated_at: string }>
    >('SELECT config_json, updated_at FROM cx_report_template_settings WHERE id = 1 LIMIT 1');
    const row = rows[0];
    if (!row) {
      return normalizeCxReportTemplateConfig(null);
    }
    const parsed = safeJsonParse<Record<string, unknown>>(row.config_json, {});
    return normalizeCxReportTemplateConfig({ ...parsed, updatedAt: row.updated_at });
  }

  async updateReportTemplateConfig(
    rawConfig: unknown,
    actorUserId?: string | null,
  ): Promise<CxShiftReportTemplateConfig> {
    const now = new Date().toISOString();
    const normalized = normalizeCxReportTemplateConfig(rawConfig);
    const persisted: CxShiftReportTemplateConfig = {
      ...normalized,
      updatedAt: now,
    };

    await this.pool.query(
      `INSERT INTO cx_report_template_settings (id, config_json, updated_by_user_id, updated_at)
       VALUES (1, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         config_json = VALUES(config_json),
         updated_by_user_id = VALUES(updated_by_user_id),
         updated_at = VALUES(updated_at)`,
      [JSON.stringify(persisted), actorUserId ?? null, now],
    );

    return persisted;
  }

  async getShiftReportData(filters?: {
    reportDate?: string;
    trendDays?: number;
    dateFrom?: string;
    dateTo?: string;
    scope?: CxShiftReportScope;
    targetAgentId?: string | null;
    batchId?: string | null;
  }): Promise<CxShiftReportData> {
    await this.cleanupExpiredBatches();
    const now = new Date();
    const todayWib = formatWibDateKey(now) ?? '2026-12-29';
    const resolvedReportDate =
      filters?.reportDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.reportDate.trim())
        ? filters.reportDate.trim()
        : todayWib;

    const ticketClauses = ['is_eliminated = 0'];
    const ticketParams: unknown[] = [];
    if (filters?.batchId) {
      ticketClauses.push('batch_id = ?');
      ticketParams.push(filters.batchId);
    }
    if (filters?.scope === 'agent' && filters.targetAgentId) {
      ticketClauses.push('assigned_to_user_id = ?');
      ticketParams.push(filters.targetAgentId);
    }

    const mvClauses: string[] = [];
    const mvParams: unknown[] = [];
    if (filters?.scope === 'agent' && filters.targetAgentId) {
      mvClauses.push('agent_user_id = ?');
      mvParams.push(filters.targetAgentId);
    }
    const mvWhereSql = mvClauses.length > 0 ? `WHERE ${mvClauses.join(' AND ')}` : '';

    const [[ticketRows], [mvSurveyRows], [agentRows], [logRows], templateConfig] = await Promise.all([
      this.pool.query<
        Array<
          RowDataPacket & {
            batch_id: string;
            cells_json: string;
            is_eliminated: number;
            distribution_status: 'unassigned' | 'assigned';
            assigned_to_user_id: string | null;
            assigned_at: string | null;
            call_status: CxCallStatus;
            service_type: CxServiceType | null;
            call_outcome: CxCallOutcome | null;
            source_category: string | null;
            form_answers_json: string | null;
            form_submitted_at: string | null;
            form_updated_at: string | null;
            updated_at: string;
          }
        >
      >(
        `SELECT batch_id, cells_json, is_eliminated, distribution_status,
                assigned_to_user_id, assigned_at, call_status, service_type,
                call_outcome, source_category, form_answers_json,
                form_submitted_at, form_updated_at, updated_at
         FROM cx_tickets
         WHERE ${ticketClauses.join(' AND ')}`,
        ticketParams,
      ),
      filters?.batchId
        ? Promise.resolve([[] as Array<RowDataPacket>])
        : this.pool.query<
            Array<
              RowDataPacket & {
                agent_user_id: string;
                call_status: CxCallStatus;
                call_outcome: CxCallOutcome | null;
                myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
                used_voip: 'ya' | 'tidak' | null;
                voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
                status_kelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
                form_answers_json: string | null;
                form_submitted_at: string;
                form_updated_at: string;
                created_at: string;
              }
            >
          >(
            `SELECT agent_user_id, call_status, call_outcome, myicon_satisfaction,
                    used_voip, voip_satisfaction, status_kelengkapan,
                    form_answers_json, form_submitted_at, form_updated_at, created_at
             FROM cx_myicon_voip_surveys
             ${mvWhereSql}`,
            mvParams,
          ),
      this.pool.query<
        Array<
          RowDataPacket & {
            id: string;
            name: string;
            is_active: number;
            is_on_duty: number;
          }
        >
      >("SELECT id, name, is_active, is_on_duty FROM users WHERE role = 'agent'"),
      this.pool.query<
        Array<
          RowDataPacket & {
            agent_user_id: string;
            agent_name: string;
            event_type: CxAgentActivityEventType;
            created_at: string;
          }
        >
      >(
        `SELECT agent_user_id, agent_name, event_type, created_at
         FROM cx_agent_activity_logs
         WHERE event_type IN ('on_duty', 'end_shift')
           AND created_at >= ?
           AND created_at <= ?`,
        [
          parseWibDateBound(resolvedReportDate, 'start'),
          parseWibDateBound(resolvedReportDate, 'end'),
        ],
      ),
      this.getReportTemplateConfig(),
    ]);

    return computeCxShiftReportData({
      tickets: ticketRows.map((r) => ({
        batchId: r.batch_id,
        cells: safeJsonParse<Record<string, string>>(r.cells_json, {}),
        isEliminated: Boolean(r.is_eliminated),
        distributionStatus: r.distribution_status,
        assignedToUserId: r.assigned_to_user_id,
        assignedAt: r.assigned_at,
        callStatus: r.call_status,
        serviceType: r.service_type,
        callOutcome: r.call_outcome,
        sourceCategory: r.source_category,
        formAnswers: safeJsonParse<CxGangguanFormAnswers | null>(r.form_answers_json ?? null, null),
        formSubmittedAt: r.form_submitted_at,
        formUpdatedAt: r.form_updated_at,
        updatedAt: r.updated_at,
      })),
      myIconVoipSurveys: (mvSurveyRows as Array<
        RowDataPacket & {
          agent_user_id: string;
          call_status: CxCallStatus;
          call_outcome: CxCallOutcome | null;
          myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          used_voip: 'ya' | 'tidak' | null;
          voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          status_kelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
          form_answers_json: string | null;
          form_submitted_at: string;
          form_updated_at: string;
          created_at: string;
        }
      >).map((r) => ({
        agentUserId: r.agent_user_id,
        callStatus: r.call_status,
        callOutcome: r.call_outcome,
        myIconSatisfaction: r.myicon_satisfaction,
        usedVoip: r.used_voip,
        voipSatisfaction: r.voip_satisfaction,
        statusKelengkapan: r.status_kelengkapan,
        formAnswers: safeJsonParse<CxMyIconVoipFormAnswers>(r.form_answers_json ?? null, {}),
        formSubmittedAt: r.form_submitted_at,
        formUpdatedAt: r.form_updated_at,
        createdAt: r.created_at,
      })),
      agents: agentRows.map((a) => ({
        id: a.id,
        name: a.name,
        isActive: Boolean(a.is_active),
        isOnDuty: Boolean(a.is_on_duty),
      })),
      activityLogs: logRows.map((l) => ({
        agentUserId: l.agent_user_id,
        agentName: l.agent_name,
        eventType: l.event_type,
        createdAt: l.created_at,
      })),
      templateConfig,
      reportDate: resolvedReportDate,
      trendDays: filters?.trendDays,
      dateFrom: filters?.dateFrom,
      dateTo: filters?.dateTo,
      scope: filters?.scope,
      targetAgentId: filters?.targetAgentId,
      batchId: filters?.batchId,
      now,
    });
  }

  private deriveMyIconVoipDbFields(
    callOutcome: CxCallOutcome,
    formAnswers: CxMyIconVoipFormAnswers,
  ): {
    myiconSatisfaction: CxMyIconVoipSatisfactionStatus | null;
    usedVoip: 'ya' | 'tidak' | null;
    voipSatisfaction: CxMyIconVoipSatisfactionStatus | null;
    statusKelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
  } {
    const isConnected = callOutcome === 'tersambung' && formAnswers.berhasilTerhubung !== 'Tidak';
    const myiconSatisfaction: CxMyIconVoipSatisfactionStatus | null =
      isConnected && formAnswers.kepuasanMyIcon === 'Puas'
        ? 'puas'
        : isConnected && formAnswers.kepuasanMyIcon === 'Tidak puas'
          ? 'tidak_puas'
          : null;
    const usedVoip: 'ya' | 'tidak' | null =
      isConnected && formAnswers.pernahGunakanVoip === 'Ya'
        ? 'ya'
        : isConnected && formAnswers.pernahGunakanVoip === 'Tidak'
          ? 'tidak'
          : null;
    const voipSatisfaction: CxMyIconVoipSatisfactionStatus | null =
      usedVoip === 'ya' && formAnswers.puasKualitasSuaraVoip === 'Ya'
        ? 'puas'
        : usedVoip === 'ya' && formAnswers.puasKualitasSuaraVoip === 'Tidak'
          ? 'tidak_puas'
          : null;
    const statusKelengkapan =
      formAnswers.statusKelengkapan === 'Lengkap' ||
      formAnswers.statusKelengkapan === 'Tidak lengkap'
        ? formAnswers.statusKelengkapan
        : null;
    return {
      myiconSatisfaction,
      usedVoip,
      voipSatisfaction,
      statusKelengkapan,
    };
  }

  private mapMyIconVoipSurveyRow(
    r: RowDataPacket & {
      id: string;
      agent_user_id: string;
      agent_name: string | null;
      joined_agent_name?: string | null;
      customer_name: string;
      customer_phone: string;
      id_pelanggan: string;
      id_permohonan: string;
      sbu: string;
      call_status: CxCallStatus;
      call_outcome: CxCallOutcome | null;
      myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
      used_voip: 'ya' | 'tidak' | null;
      voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
      status_kelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
      agent_notes: string | null;
      callback_at: string | null;
      form_answers_json: string;
      form_submitted_at: string;
      form_updated_at: string;
      form_updated_by_user_id: string | null;
      form_updated_by_name?: string | null;
      created_at: string;
      updated_at: string;
    },
  ): CxMyIconVoipSurveyRecord {
    return {
      id: r.id,
      agentUserId: r.agent_user_id,
      agentName: r.joined_agent_name || r.agent_name || null,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      idPelanggan: r.id_pelanggan,
      idPermohonan: r.id_permohonan,
      sbu: r.sbu,
      callStatus: r.call_status,
      callOutcome: r.call_outcome,
      myIconSatisfaction: r.myicon_satisfaction,
      usedVoip: r.used_voip,
      voipSatisfaction: r.voip_satisfaction,
      statusKelengkapan: r.status_kelengkapan,
      agentNotes: r.agent_notes,
      callbackAt: r.callback_at,
      formAnswers: safeJsonParse<CxMyIconVoipFormAnswers>(r.form_answers_json, {}),
      formSubmittedAt: r.form_submitted_at,
      formUpdatedAt: r.form_updated_at,
      formUpdatedByUserId: r.form_updated_by_user_id,
      formUpdatedByName: r.form_updated_by_name ?? null,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  async getMyIconVoipSurveyById(id: string): Promise<CxMyIconVoipSurveyRecord | null> {
    const [rows] = await this.pool.query<
      Array<
        RowDataPacket & {
          id: string;
          agent_user_id: string;
          agent_name: string | null;
          joined_agent_name: string | null;
          customer_name: string;
          customer_phone: string;
          id_pelanggan: string;
          id_permohonan: string;
          sbu: string;
          call_status: CxCallStatus;
          call_outcome: CxCallOutcome | null;
          myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          used_voip: 'ya' | 'tidak' | null;
          voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          status_kelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
          agent_notes: string | null;
          callback_at: string | null;
          form_answers_json: string;
          form_submitted_at: string;
          form_updated_at: string;
          form_updated_by_user_id: string | null;
          form_updated_by_name: string | null;
          created_at: string;
          updated_at: string;
        }
      >
    >(
      `SELECT mv.*,
              u.name AS joined_agent_name,
              updater.name AS form_updated_by_name
       FROM cx_myicon_voip_surveys mv
       LEFT JOIN users u ON u.id = mv.agent_user_id
       LEFT JOIN users updater ON updater.id = mv.form_updated_by_user_id
       WHERE mv.id = ?
       LIMIT 1`,
      [id],
    );
    const row = rows[0];
    return row ? this.mapMyIconVoipSurveyRow(row) : null;
  }

  async createMyIconVoipSurvey(
    payload: {
      customerName: string;
      customerPhone: string;
      idPelanggan: string;
      idPermohonan: string;
      sbu: string;
      callStatus?: CxCallStatus;
      callOutcome: CxCallOutcome;
      agentNotes?: string | null;
      callbackAt?: string | null;
      formAnswers: CxMyIconVoipFormAnswers;
    },
    actor: { userId: string; userName?: string | null; role: UserRole },
  ): Promise<CxMyIconVoipSurveyRecord> {
    const id = `cxmv_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    const callStatus: CxCallStatus =
      payload.callStatus ??
      (payload.callOutcome === 'tersambung'
        ? 'completed'
        : payload.callOutcome === 'minta_callback'
          ? 'callback'
          : 'disconnected');
    const derived = this.deriveMyIconVoipDbFields(payload.callOutcome, payload.formAnswers);
    const agentName =
      actor.userName?.trim() || payload.formAnswers.namaOnlineCso?.trim() || null;

    await this.pool.query(
      `INSERT INTO cx_myicon_voip_surveys (
        id, agent_user_id, agent_name, customer_name, customer_phone,
        id_pelanggan, id_permohonan, sbu, call_status, call_outcome,
        myicon_satisfaction, used_voip, voip_satisfaction, status_kelengkapan,
        agent_notes, callback_at, form_answers_json, form_submitted_at,
        form_updated_at, form_updated_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        actor.userId,
        agentName,
        payload.customerName.trim(),
        payload.customerPhone.trim(),
        payload.idPelanggan.trim(),
        payload.idPermohonan.trim(),
        payload.sbu.trim(),
        callStatus,
        payload.callOutcome,
        derived.myiconSatisfaction,
        derived.usedVoip,
        derived.voipSatisfaction,
        derived.statusKelengkapan,
        payload.agentNotes?.trim() || null,
        callStatus === 'callback' ? payload.callbackAt?.trim() || null : null,
        JSON.stringify(payload.formAnswers ?? {}),
        now,
        now,
        actor.userId,
        now,
        now,
      ],
    );

    const created = await this.getMyIconVoipSurveyById(id);
    if (!created) {
      throw new Error('Gagal membaca kembali data Rating MyICON+ & VoIP setelah simpan.');
    }
    return created;
  }

  async updateMyIconVoipSurvey(
    surveyId: string,
    payload: {
      customerName: string;
      customerPhone: string;
      idPelanggan: string;
      idPermohonan: string;
      sbu: string;
      callStatus?: CxCallStatus;
      callOutcome: CxCallOutcome;
      agentNotes?: string | null;
      callbackAt?: string | null;
      formAnswers: CxMyIconVoipFormAnswers;
    },
    actor: { userId: string; role: UserRole },
  ): Promise<CxMyIconVoipSurveyRecord> {
    const existing = await this.getMyIconVoipSurveyById(surveyId);
    if (!existing) {
      throw new CxRepositoryError(404, 'SURVEY_NOT_FOUND', 'Data Rating MyICON+ & VoIP tidak ditemukan.');
    }
    if (
      actor.role !== 'admin' &&
      actor.role !== 'team_leader' &&
      existing.agentUserId !== actor.userId
    ) {
      throw new CxRepositoryError(
        403,
        'NOT_SURVEY_OWNER',
        'Hanya Agent CX pemilik data, Team Leader CX, atau Admin yang dapat mengubah pengisian ini.',
      );
    }

    const now = new Date().toISOString();
    const callStatus: CxCallStatus =
      payload.callStatus ??
      (payload.callOutcome === 'tersambung'
        ? 'completed'
        : payload.callOutcome === 'minta_callback'
          ? 'callback'
          : 'disconnected');
    const derived = this.deriveMyIconVoipDbFields(payload.callOutcome, payload.formAnswers);

    await this.pool.query(
      `UPDATE cx_myicon_voip_surveys
       SET customer_name = ?,
           customer_phone = ?,
           id_pelanggan = ?,
           id_permohonan = ?,
           sbu = ?,
           call_status = ?,
           call_outcome = ?,
           myicon_satisfaction = ?,
           used_voip = ?,
           voip_satisfaction = ?,
           status_kelengkapan = ?,
           agent_notes = ?,
           callback_at = ?,
           form_answers_json = ?,
           form_updated_at = ?,
           form_updated_by_user_id = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        payload.customerName.trim(),
        payload.customerPhone.trim(),
        payload.idPelanggan.trim(),
        payload.idPermohonan.trim(),
        payload.sbu.trim(),
        callStatus,
        payload.callOutcome,
        derived.myiconSatisfaction,
        derived.usedVoip,
        derived.voipSatisfaction,
        derived.statusKelengkapan,
        payload.agentNotes?.trim() || null,
        callStatus === 'callback' ? payload.callbackAt?.trim() || null : null,
        JSON.stringify(payload.formAnswers ?? {}),
        now,
        actor.userId,
        now,
        surveyId,
      ],
    );

    const updated = await this.getMyIconVoipSurveyById(surveyId);
    if (!updated) {
      throw new Error('Data Rating MyICON+ & VoIP tidak ditemukan setelah diperbarui.');
    }
    return updated;
  }

  async deleteMyIconVoipSurveys(
    surveyIds: string[],
    actor: { userId: string; role: UserRole },
  ): Promise<{ deletedCount: number; deletedIds: string[] }> {
    const uniqueIds = Array.from(new Set(surveyIds.map((id) => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new CxRepositoryError(400, 'VALIDATION_ERROR', 'Pilih minimal satu data survei.');
    }

    const placeholders = uniqueIds.map(() => '?').join(', ');
    const [existingRows] = await this.pool.query<
      Array<RowDataPacket & { id: string; agent_user_id: string }>
    >(
      `SELECT id, agent_user_id FROM cx_myicon_voip_surveys WHERE id IN (${placeholders})`,
      uniqueIds,
    );

    if (existingRows.length === 0) {
      throw new CxRepositoryError(404, 'SURVEY_NOT_FOUND', 'Data survei tidak ditemukan.');
    }

    if (actor.role === 'agent') {
      const hasUnauthorized = existingRows.some((r) => r.agent_user_id !== actor.userId);
      if (hasUnauthorized) {
        throw new CxRepositoryError(
          403,
          'FORBIDDEN',
          'Agent CX hanya dapat menghapus data Rating MyICON+ & VoIP miliknya sendiri.',
        );
      }
    }

    const existingIds = existingRows.map((r) => r.id);
    const delPlaceholders = existingIds.map(() => '?').join(', ');
    await this.pool.query(
      `DELETE FROM cx_myicon_voip_surveys WHERE id IN (${delPlaceholders})`,
      existingIds,
    );
    return {
      deletedCount: existingIds.length,
      deletedIds: existingIds,
    };
  }

  private buildMyIconVoipFilterQuery(filters: {
    agentUserId?: string;
    callStatus?: CxCallStatus;
    myIconSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    voipSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    dateFrom?: string;
    dateTo?: string;
    q?: string;
  }): {
    whereSql: string;
    params: unknown[];
    summaryWhereSql: string;
    summaryParams: unknown[];
  } {
    const clauses: string[] = [];
    const params: unknown[] = [];
    const summaryClauses: string[] = [];
    const summaryParams: unknown[] = [];

    const pushBoth = (clause: string, ...vals: unknown[]) => {
      clauses.push(clause);
      params.push(...vals);
      summaryClauses.push(clause);
      summaryParams.push(...vals);
    };

    if (filters.agentUserId) {
      pushBoth('mv.agent_user_id = ?', filters.agentUserId);
    }
    if (filters.dateFrom) {
      pushBoth('COALESCE(mv.form_submitted_at, mv.created_at) >= ?', parseWibDateBound(filters.dateFrom, 'start'));
    }
    if (filters.dateTo) {
      pushBoth('COALESCE(mv.form_submitted_at, mv.created_at) <= ?', parseWibDateBound(filters.dateTo, 'end'));
    }
    if (filters.q && filters.q.trim()) {
      const pattern = `%${filters.q.trim().toLowerCase()}%`;
      pushBoth(
        `(LOWER(mv.customer_name) LIKE ? OR LOWER(mv.id_pelanggan) LIKE ? OR LOWER(mv.id_permohonan) LIKE ? OR LOWER(mv.customer_phone) LIKE ? OR LOWER(mv.sbu) LIKE ? OR LOWER(COALESCE(mv.agent_notes, '')) LIKE ?)`,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
        pattern,
      );
    }

    if (filters.callStatus) {
      clauses.push('mv.call_status = ?');
      params.push(filters.callStatus);
    }
    if (filters.myIconSatisfaction === 'none') {
      clauses.push('mv.myicon_satisfaction IS NULL');
    } else if (filters.myIconSatisfaction) {
      clauses.push('mv.myicon_satisfaction = ?');
      params.push(filters.myIconSatisfaction);
    }
    if (filters.voipSatisfaction === 'none') {
      clauses.push('mv.voip_satisfaction IS NULL');
    } else if (filters.voipSatisfaction) {
      clauses.push('mv.voip_satisfaction = ?');
      params.push(filters.voipSatisfaction);
    }

    return {
      whereSql: clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '',
      params,
      summaryWhereSql: summaryClauses.length > 0 ? `WHERE ${summaryClauses.join(' AND ')}` : '',
      summaryParams,
    };
  }

  async listMyIconVoipSurveys(filters: {
    agentUserId?: string;
    callStatus?: CxCallStatus;
    myIconSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    voipSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    dateFrom?: string;
    dateTo?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{
    items: CxMyIconVoipSurveyRecord[];
    totalItems: number;
    page: number;
    pageSize: number;
    totalPages: number;
    stats: CxMyIconVoipSurveyStats;
  }> {
    const pageSize = Math.min(100, Math.max(1, Number(filters.pageSize ?? 20)));
    const requestedPage = Math.max(1, Number(filters.page ?? 1));
    const { whereSql, params, summaryWhereSql, summaryParams } =
      this.buildMyIconVoipFilterQuery(filters);

    const [[countRows], [statsRows]] = await Promise.all([
      this.pool.query<Array<RowDataPacket & { cnt: number }>>(
        `SELECT COUNT(*) AS cnt FROM cx_myicon_voip_surveys mv ${whereSql}`,
        params,
      ),
      this.pool.query<Array<RowDataPacket & Record<string, unknown>>>(
        `SELECT
          COUNT(*) AS total,
          COALESCE(SUM(CASE WHEN mv.call_status = 'completed' THEN 1 ELSE 0 END), 0) AS completed_cnt,
          COALESCE(SUM(CASE WHEN mv.call_status = 'callback' THEN 1 ELSE 0 END), 0) AS callback_cnt,
          COALESCE(SUM(CASE WHEN mv.call_status = 'disconnected' THEN 1 ELSE 0 END), 0) AS disconnected_cnt,
          COALESCE(SUM(CASE WHEN mv.call_outcome = 'tersambung' AND mv.call_status <> 'disconnected' THEN 1 ELSE 0 END), 0) AS connected_cnt,
          COALESCE(SUM(CASE WHEN mv.myicon_satisfaction = 'puas' THEN 1 ELSE 0 END), 0) AS puas_myicon_cnt,
          COALESCE(SUM(CASE WHEN mv.myicon_satisfaction = 'tidak_puas' THEN 1 ELSE 0 END), 0) AS tidak_puas_myicon_cnt,
          COALESCE(SUM(CASE WHEN mv.used_voip = 'ya' THEN 1 ELSE 0 END), 0) AS voip_used_cnt,
          COALESCE(SUM(CASE WHEN mv.voip_satisfaction = 'puas' THEN 1 ELSE 0 END), 0) AS voip_puas_cnt,
          COALESCE(SUM(CASE WHEN mv.voip_satisfaction = 'tidak_puas' THEN 1 ELSE 0 END), 0) AS voip_tidak_puas_cnt
         FROM cx_myicon_voip_surveys mv
         ${summaryWhereSql}`,
        summaryParams,
      ),
    ]);

    const totalItems = Number(countRows[0]?.cnt ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const page = Math.min(requestedPage, totalPages);
    const offset = (page - 1) * pageSize;

    const [rows] = await this.pool.query<
      Array<
        RowDataPacket & {
          id: string;
          agent_user_id: string;
          agent_name: string | null;
          joined_agent_name: string | null;
          customer_name: string;
          customer_phone: string;
          id_pelanggan: string;
          id_permohonan: string;
          sbu: string;
          call_status: CxCallStatus;
          call_outcome: CxCallOutcome | null;
          myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          used_voip: 'ya' | 'tidak' | null;
          voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          status_kelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
          agent_notes: string | null;
          callback_at: string | null;
          form_answers_json: string;
          form_submitted_at: string;
          form_updated_at: string;
          form_updated_by_user_id: string | null;
          form_updated_by_name: string | null;
          created_at: string;
          updated_at: string;
        }
      >
    >(
      `SELECT mv.*,
              u.name AS joined_agent_name,
              updater.name AS form_updated_by_name
       FROM cx_myicon_voip_surveys mv
       LEFT JOIN users u ON u.id = mv.agent_user_id
       LEFT JOIN users updater ON updater.id = mv.form_updated_by_user_id
       ${whereSql}
       ORDER BY COALESCE(mv.form_updated_at, mv.form_submitted_at, mv.created_at) DESC
       LIMIT ? OFFSET ?`,
      [...params, pageSize, offset],
    );

    const st = statsRows[0] ?? {};
    return {
      items: rows.map((r) => this.mapMyIconVoipSurveyRow(r)),
      totalItems,
      page,
      pageSize,
      totalPages,
      stats: {
        total: Number(st.total ?? 0),
        completed: Number(st.completed_cnt ?? 0),
        callback: Number(st.callback_cnt ?? 0),
        disconnected: Number(st.disconnected_cnt ?? 0),
        connected: Number(st.connected_cnt ?? 0),
        puasMyIcon: Number(st.puas_myicon_cnt ?? 0),
        tidakPuasMyIcon: Number(st.tidak_puas_myicon_cnt ?? 0),
        voipUsed: Number(st.voip_used_cnt ?? 0),
        voipPuas: Number(st.voip_puas_cnt ?? 0),
        voipTidakPuas: Number(st.voip_tidak_puas_cnt ?? 0),
      },
    };
  }

  async exportMyIconVoipSurveys(filters: {
    agentUserId?: string;
    callStatus?: CxCallStatus;
    myIconSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    voipSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    dateFrom?: string;
    dateTo?: string;
    q?: string;
  }): Promise<CxMyIconVoipSurveyRecord[]> {
    const { whereSql, params } = this.buildMyIconVoipFilterQuery(filters);
    const [rows] = await this.pool.query<
      Array<
        RowDataPacket & {
          id: string;
          agent_user_id: string;
          agent_name: string | null;
          joined_agent_name: string | null;
          customer_name: string;
          customer_phone: string;
          id_pelanggan: string;
          id_permohonan: string;
          sbu: string;
          call_status: CxCallStatus;
          call_outcome: CxCallOutcome | null;
          myicon_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          used_voip: 'ya' | 'tidak' | null;
          voip_satisfaction: CxMyIconVoipSatisfactionStatus | null;
          status_kelengkapan: 'Lengkap' | 'Tidak lengkap' | null;
          agent_notes: string | null;
          callback_at: string | null;
          form_answers_json: string;
          form_submitted_at: string;
          form_updated_at: string;
          form_updated_by_user_id: string | null;
          form_updated_by_name: string | null;
          created_at: string;
          updated_at: string;
        }
      >
    >(
      `SELECT mv.*,
              u.name AS joined_agent_name,
              updater.name AS form_updated_by_name
       FROM cx_myicon_voip_surveys mv
       LEFT JOIN users u ON u.id = mv.agent_user_id
       LEFT JOIN users updater ON updater.id = mv.form_updated_by_user_id
       ${whereSql}
       ORDER BY COALESCE(mv.form_updated_at, mv.form_submitted_at, mv.created_at) DESC
       LIMIT 20000`,
      params,
    );
    return rows.map((r) => this.mapMyIconVoipSurveyRow(r));
  }
}

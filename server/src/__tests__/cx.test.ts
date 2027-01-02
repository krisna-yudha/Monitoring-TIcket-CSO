import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import type { ServerConfig } from '../config/env.js';
import { chunkByByteBudget } from '../db/database.js';
import type { Pool, PoolConnection } from 'mysql2/promise';
import {
  CxRepository,
  CxRepositoryError,
  buildCxShiftSessions,
  getJakartaDayCutoffIso,
} from '../repositories/cxRepository.js';
import type { SpreadsheetRepository } from '../repositories/spreadsheetRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { hashPassword } from '../services/authService.js';
import { WorksheetCacheService } from '../services/cacheService.js';
import {
  AUTO_REDUNDANT_ELIMINATION_REASON,
  evaluateCxElimination,
  extractNormalizedTicketNoFromRow,
  normalizeCxTicketNo,
  resolveTicketCandidateKeys,
} from '../services/cxEliminationService.js';
import {
  buildCxResultsCsv,
  buildCxResultsWorkbook,
  buildMyIconVoipSurveyCsv,
  buildMyIconVoipSurveyWorkbook,
  combineParsedExcelWorksheets,
  parseXlsxBuffer,
} from '../services/cxExcelService.js';
import { computeCxSbuAndMyIconAnalytics } from '../utils/cxDashboardAnalytics.js';
import {
  buildDefaultSbuTargetConfig,
  normalizeSbuTargetConfig,
} from '../utils/cxSbuTargets.js';
import {
  computeCxShiftReportData,
  normalizeCxReportTemplateConfig,
} from '../utils/cxShiftReport.js';
import { SpreadsheetSyncService } from '../services/spreadsheetSyncService.js';
import type {
  CxAgentActivityEventType,
  CxAgentActivityLog,
  CxBatchRecord,
  CxCallOutcome,
  CxCallStatus,
  CxColumnMapping,
  CxDashboardSummary,
  CxDistributionMode,
  CxEliminationConfig,
  CxEliminationPreset,
  CxGangguanFormAnswers,
  CxMyIconVoipFormAnswers,
  CxMyIconVoipSatisfactionStatus,
  CxMyIconVoipSurveyRecord,
  CxNsFollowupCounts,
  CxNsFollowupFilter,
  CxSbuTargetConfig,
  CxShiftReportScope,
  CxTicketRecord,
  SpreadsheetColumn,
  UserRecord,
  UserRole,
} from '../types/domain.js';

async function buildSampleXlsxBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Tiket CX');
  ws.addRow(['No Tiket', 'Nama Customer', 'No HP', 'Kategori', 'Status']);
  ws.addRow(['TKT-001', 'Andi Wijaya', '0811111111', 'Keluhan', 'Open']);
  ws.addRow(['TKT-002', 'Budi Santoso', '0822222222', 'New Activation', 'Open']);
  ws.addRow(['TKT-001', 'Andi Duplikat', '0811111111', 'Keluhan', 'Open']);
  ws.addRow(['TKT-003', 'Caca', '', 'Keluhan', 'Closed']);
  ws.addRow(['TKT-004', 'Dedi', '0844444444', 'New Activation', 'Open']);
  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

function createCxTestEnv() {
  const config: ServerConfig = {
    port: 3001,
    corsOrigins: ['http://localhost:5173'],
    db: { host: '127.0.0.1', port: 3306, user: 'root', password: '', database: 'eskal_sheets' },
    authSecret: 'test-secret-key-for-cx-vitest-123456',
    tokenTtlHours: 12,
    seedAdminPassword: 'admin123',
    seedCsoPassword: 'cso123',
    seedAgentPassword: 'agent123',
    syncCacheTtlMs: 10000,
    schedulerEnabled: false,
  };

  const now = new Date().toISOString();
  const users = new Map<string, { user: UserRecord; passwordHash: string }>();

  const seedUser = (u: UserRecord, pw: string) => {
    users.set(u.username, { user: u, passwordHash: hashPassword(pw) });
  };

  seedUser(
    {
      id: 'usr_admin',
      name: 'Admin',
      username: 'admin',
      role: 'admin',
      subRole: null,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    },
    'admin123',
  );
  seedUser(
    {
      id: 'usr_cso',
      name: 'Petugas CSO',
      username: 'cso',
      role: 'cso',
      subRole: null,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    },
    'cso123',
  );
  seedUser(
    {
      id: 'usr_agent_1',
      name: 'Agent Satu',
      username: 'agent1',
      role: 'agent',
      subRole: 'Agent Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    },
    'agent123',
  );
  seedUser(
    {
      id: 'usr_agent_2',
      name: 'Agent Dua',
      username: 'agent2',
      role: 'agent',
      subRole: 'Agent Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    },
    'agent123',
  );
  seedUser(
    {
      id: 'usr_tl_1',
      name: 'Andi Team Leader CX',
      username: 'tl_cx',
      role: 'team_leader',
      subRole: 'Team Leader Customer Experience',
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    },
    'tl123',
  );

  const userRepo = {
    async findByUsernameWithSecret(username: string) {
      return users.get(username.toLowerCase()) ?? null;
    },
    async findById(id: string) {
      for (const item of users.values()) {
        if (item.user.id === id) return item.user;
      }
      return null;
    },
    async listUsers() {
      return Array.from(users.values()).map((i) => i.user);
    },
    async updateDutyStatus(id: string, isOnDuty: boolean) {
      for (const [k, item] of users.entries()) {
        if (item.user.id === id) {
          const updated = { ...item.user, isOnDuty, updatedAt: new Date().toISOString() };
          users.set(k, { ...item, user: updated });
          return updated;
        }
      }
      return null;
    },
  } as unknown as UserRepository;

  const batches = new Map<string, CxBatchRecord>();
  const tickets = new Map<string, CxTicketRecord>();
  const myIconVoipSurveys = new Map<string, CxMyIconVoipSurveyRecord>();
  const presets = new Map<string, CxEliminationPreset>();
  const activityLogs: CxAgentActivityLog[] = [];
  let sbuTargetConfig: CxSbuTargetConfig = buildDefaultSbuTargetConfig();

  const listAgentStatuses = async () => {
    return Array.from(users.values())
      .map((i) => i.user)
      .filter((u) => u.role === 'agent' && u.isActive)
      .map((u) => {
        const assigned = Array.from(tickets.values()).filter((t) => t.assignedToUserId === u.id);
        return {
          id: u.id,
          name: u.name,
          username: u.username,
          subRole: u.subRole,
          isOnDuty: u.isOnDuty,
          pendingCount: assigned.filter((t) => t.callStatus === 'pending').length,
          callbackCount: assigned.filter((t) => t.callStatus === 'callback').length,
          completedCount: assigned.filter((t) => t.callStatus === 'completed').length,
          disconnectedCount: assigned.filter((t) => t.callStatus === 'disconnected').length,
          sesuaiCount: assigned.filter((t) => t.conformityStatus === 'sesuai').length,
          tidakSesuaiCount: assigned.filter((t) => t.conformityStatus === 'tidak_sesuai').length,
          totalAssignedCount: assigned.length,
        };
      });
  };

  const getOccupiedTicketNos = () => {
    const set = new Set<string>();
    for (const t of tickets.values()) {
      if (
        !t.isEliminated &&
        (t.distributionStatus === 'assigned' ||
          t.formSubmittedAt !== null ||
          t.callStatus !== 'pending')
      ) {
        const norm = normalizeCxTicketNo(t.ticketNo);
        if (norm) set.add(norm);
      }
    }
    return set;
  };

  const recalculateFakeBatch = (batchId: string) => {
    const batch = batches.get(batchId);
    if (!batch) return;
    const batchTickets = Array.from(tickets.values()).filter((t) => t.batchId === batchId);
    batch.totalRows = batchTickets.length;
    batch.eligibleCount = batchTickets.filter((t) => !t.isEliminated).length;
    batch.eliminatedCount = batchTickets.filter((t) => t.isEliminated).length;
    batch.distributedCount = batchTickets.filter(
      (t) => !t.isEliminated && t.distributionStatus === 'assigned',
    ).length;
  };

  let reportTemplateConfig = normalizeCxReportTemplateConfig(null);

  const cxRepo = {
    async createBatchWithTickets(input: {
      batchName: string;
      fileName: string;
      sheetName: string;
      uploadedByUserId: string;
      columns: SpreadsheetColumn[];
      columnMapping: CxColumnMapping;
      eliminationConfig: CxEliminationConfig;
      rows: Array<{ rowNumber: number; cells: Record<string, string> }>;
    }) {
      const id = `cxb_${batches.size + 1}`;
      const evaluated = evaluateCxElimination(
      input.rows,
      input.columns,
      input.eliminationConfig,
      getOccupiedTicketNos(),
    );
      const batch: CxBatchRecord = {
        id,
        batchName: input.batchName,
        fileName: input.fileName,
        sheetName: input.sheetName,
        uploadedByUserId: input.uploadedByUserId,
        columns: input.columns,
        columnMapping: input.columnMapping,
        eliminationConfig: input.eliminationConfig,
        totalRows: evaluated.totalRows,
        eligibleCount: evaluated.eligibleCount,
        eliminatedCount: evaluated.eliminatedCount,
        distributedCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      batches.set(id, batch);

      for (const row of evaluated.rows) {
        const tid = `cxt_${tickets.size + 1}`;
        const t: CxTicketRecord = {
          id: tid,
          batchId: id,
          batchName: batch.batchName,
          rowNumber: row.rowNumber,
          cells: row.cells,
          ticketNo: input.columnMapping.ticketNoKey ? row.cells[input.columnMapping.ticketNoKey] || null : null,
          customerName: input.columnMapping.customerNameKey
            ? row.cells[input.columnMapping.customerNameKey] || null
            : null,
          customerPhone: input.columnMapping.customerPhoneKey
            ? row.cells[input.columnMapping.customerPhoneKey] || null
            : null,
          sourceCategory: input.columnMapping.categoryKey
            ? row.cells[input.columnMapping.categoryKey] || null
            : null,
          sourceDate: input.columnMapping.dateKey ? row.cells[input.columnMapping.dateKey] || null : null,
          isEliminated: row.isEliminated,
          eliminationReason: row.eliminationReason,
          distributionStatus: 'unassigned',
          assignedToUserId: null,
          assignedToName: null,
          assignedByUserId: null,
          assignedAt: null,
          callStatus: 'pending',
          serviceType: null,
          callOutcome: null,
          conformityStatus: null,
          discrepancyReason: null,
          agentNotes: null,
          callbackAt: null,
          formSubmittedAt: null,
          formUpdatedAt: null,
          formUpdatedByUserId: null,
          formUpdatedByName: null,
          createdAt: now,
          updatedAt: now,
        };
        tickets.set(tid, t);
      }

      return batch;
    },
    async listBatches() {
      return Array.from(batches.values());
    },
    async getBatchById(id: string) {
      return batches.get(id) ?? null;
    },
    async getBatchColumnValues(id: string) {
      const batch = batches.get(id);
      if (!batch) throw new CxRepositoryError(404, 'BATCH_NOT_FOUND', 'Batch tidak ditemukan.');
      return {};
    },
    async listPresets() {
      return Array.from(presets.values());
    },
    async createPreset(input: { name: string; config: CxEliminationConfig; createdByUserId: string }) {
      const p: CxEliminationPreset = {
        id: `cxp_${presets.size + 1}`,
        name: input.name,
        config: input.config,
        createdByUserId: input.createdByUserId,
        createdAt: now,
        updatedAt: now,
      };
      presets.set(p.id, p);
      return p;
    },
    async deletePreset(id: string) {
      return presets.delete(id);
    },
    listAgentStatuses,
    async getOccupiedTicketNos() {
      return getOccupiedTicketNos();
    },

    async distributeBatchTickets(input: {
      batchId: string;
      mode: CxDistributionMode;
      agentIds?: string[];
      globalQuota?: number;
      perAgentQuotas?: Record<string, number>;
      assignedByUserId: string;
    }) {
      const batch = batches.get(input.batchId);
      if (!batch) throw new CxRepositoryError(404, 'BATCH_NOT_FOUND', 'Batch tidak ditemukan.');

      const dutyAgents = Array.from(users.values())
        .map((i) => i.user)
        .filter((u) => u.role === 'agent' && u.isActive && u.isOnDuty);
      const targets =
        input.agentIds && input.agentIds.length > 0
          ? dutyAgents.filter((a) => input.agentIds!.includes(a.id))
          : dutyAgents;
      if (targets.length === 0) {
        throw new CxRepositoryError(400, 'NO_ON_DUTY_AGENTS', 'Tidak ada Agent CX On-Duty.');
      }

      const rawPool = Array.from(tickets.values()).filter(
        (t) => t.batchId === input.batchId && !t.isEliminated && t.distributionStatus === 'unassigned',
      );
      if (rawPool.length === 0) {
        throw new CxRepositoryError(400, 'NO_ELIGIBLE_TICKETS', 'Tidak ada tiket tersedia.');
      }

      const occupiedTicketNos = getOccupiedTicketNos();
      const candidateKeys = resolveTicketCandidateKeys(batch.columns);
      const seenPool = new Set<string>();
      const pool: CxTicketRecord[] = [];
      let autoEliminatedCount = 0;

      for (const ticket of rawPool) {
        const normNo =
          normalizeCxTicketNo(ticket.ticketNo) ||
          (candidateKeys.length > 0
            ? extractNormalizedTicketNoFromRow(ticket.cells, candidateKeys)
            : '');
        if (normNo && (occupiedTicketNos.has(normNo) || seenPool.has(normNo))) {
          ticket.isEliminated = true;
          ticket.eliminationReason = AUTO_REDUNDANT_ELIMINATION_REASON;
          autoEliminatedCount += 1;
          continue;
        }
        if (normNo) seenPool.add(normNo);
        pool.push(ticket);
      }

      if (pool.length === 0) {
        recalculateFakeBatch(input.batchId);
        throw new CxRepositoryError(
          400,
          'NO_ELIGIBLE_TICKETS',
          `Semua ${autoEliminatedCount} tiket otomatis tereliminasi karena sudah masuk bucket atau pernah dikerjakan agent.`,
        );
      }

      const counts = new Map<string, number>(targets.map((a) => [a.id, 0]));
      const quotaLeft = new Map<string, number>(
        targets.map((a) => [
          a.id,
          input.mode === 'global_quota'
            ? Number(input.globalQuota ?? 0)
            : input.mode === 'per_agent_quota'
              ? Number(input.perAgentQuotas?.[a.id] ?? 0)
              : Number.MAX_SAFE_INTEGER,
        ]),
      );

      let cursor = 0;
      let assignedCount = 0;
      for (const ticket of pool) {
        for (let attempt = 0; attempt < targets.length; attempt += 1) {
          const idx = (cursor + attempt) % targets.length;
          const agent = targets[idx]!;
          const rem = quotaLeft.get(agent.id) ?? 0;
          if (rem > 0) {
            ticket.distributionStatus = 'assigned';
            ticket.assignedToUserId = agent.id;
            ticket.assignedToName = agent.name;
            ticket.assignedByUserId = input.assignedByUserId;
            ticket.assignedAt = now;
            counts.set(agent.id, (counts.get(agent.id) ?? 0) + 1);
            quotaLeft.set(agent.id, rem - 1);
            cursor = (idx + 1) % targets.length;
            assignedCount += 1;
            break;
          }
        }
      }

      if (assignedCount === 0) {
        throw new CxRepositoryError(400, 'ZERO_QUOTA', 'Kuota distribusi bernilai 0.');
      }

      recalculateFakeBatch(input.batchId);

      return {
        batch,
        assignedCount,
        remainingUnassignedCount: pool.length - assignedCount,
        autoEliminatedCount,
        breakdown: targets.map((a) => ({
          agentId: a.id,
          agentName: a.name,
          count: counts.get(a.id) ?? 0,
        })),
      };
    },

    async deleteTickets(ticketIds: string[], actor: { userId: string; role: string }) {
      const uniqueIds = Array.from(new Set(ticketIds.map((id) => id.trim()).filter(Boolean)));
      if (uniqueIds.length === 0) {
        throw new CxRepositoryError(400, 'VALIDATION_ERROR', 'Pilih minimal 1 tiket yang akan dihapus.');
      }
      const found = uniqueIds
        .map((id) => tickets.get(id))
        .filter((t): t is CxTicketRecord => Boolean(t));
      if (found.length === 0) {
        throw new CxRepositoryError(404, 'TICKET_NOT_FOUND', 'Tiket CX tidak ditemukan.');
      }
      if (actor.role !== 'admin' && actor.role !== 'team_leader') {
        if (found.some((t) => t.assignedToUserId !== actor.userId)) {
          throw new CxRepositoryError(
            403,
            'NOT_TICKET_OWNER',
            'Hanya Agent CX pemilik tiket, Team Leader CX, atau Admin yang dapat menghapus tiket ini.',
          );
        }
      }
      const affectedBatches = new Set<string>();
      const deletedIds: string[] = [];
      for (const item of found) {
        affectedBatches.add(item.batchId);
        tickets.delete(item.id);
        deletedIds.push(item.id);
      }
      for (const bId of affectedBatches) {
        recalculateFakeBatch(bId);
      }
      return {
        deletedCount: deletedIds.length,
        deletedIds,
      };
    },
    async reassignTicket(
      ticketId: string,
      input: string | { mode?: 'manual' | 'random_on_duty' | 'unassigned'; toAgentId?: string },
      actorUserId: string,
    ) {
      const ticket = tickets.get(ticketId);
      if (!ticket) throw new CxRepositoryError(404, 'TICKET_NOT_FOUND', 'Tiket tidak ditemukan.');
      const opts =
        typeof input === 'string'
          ? { mode: 'manual' as const, toAgentId: input }
          : input;
      const mode =
        opts.mode === 'random_on_duty' || opts.mode === 'unassigned' ? opts.mode : 'manual';

      if (mode === 'unassigned') {
        ticket.distributionStatus = 'unassigned';
        ticket.assignedToUserId = null;
        ticket.assignedToName = null;
        ticket.assignedByUserId = null;
        ticket.assignedAt = null;
      } else {
        const allUsers = Array.from(users.values()).map((i) => i.user);
        let target: (typeof allUsers)[number] | undefined;
        if (mode === 'random_on_duty') {
          const dutyAgents = allUsers.filter((u) => u.role === 'agent' && u.isActive && u.isOnDuty);
          if (dutyAgents.length === 0) {
            throw new CxRepositoryError(
              400,
              'NO_ON_DUTY_AGENTS',
              'Belum ada Agent CX yang berstatus Ready / On-Duty untuk menerima tiket acak.',
            );
          }
          const candidates = ticket.assignedToUserId
            ? dutyAgents.filter((u) => u.id !== ticket.assignedToUserId)
            : dutyAgents;
          if (candidates.length === 0) {
            throw new CxRepositoryError(
              400,
              'NO_OTHER_ON_DUTY_AGENTS',
              'Tidak ada Agent CX lain yang berstatus Ready / On-Duty selain agent saat ini.',
            );
          }
          target = candidates[crypto.randomInt(candidates.length)];
        } else {
          target = Array.from(users.values())
            .map((i) => i.user)
            .find((u) => u.id === opts.toAgentId && u.role === 'agent' && u.isActive);
          if (!target) throw new CxRepositoryError(404, 'AGENT_NOT_FOUND', 'Agent tujuan tidak valid.');
        }
        ticket.distributionStatus = 'assigned';
        ticket.assignedToUserId = target!.id;
        ticket.assignedToName = target!.name;
        ticket.assignedByUserId = actorUserId;
        ticket.assignedAt = now;
      }

      const batch = batches.get(ticket.batchId);
      if (batch) {
        batch.distributedCount = Array.from(tickets.values()).filter(
          (t) => t.batchId === batch.id && !t.isEliminated && t.distributionStatus === 'assigned',
        ).length;
      }
      return ticket;
    },
    async queryTickets(filters: {
      batchId?: string;
      scope?: string;
      assignedToUserId?: string;
      callStatus?: CxTicketRecord['callStatus'];
      nsFollowup?: CxNsFollowupFilter;
      page?: number;
      pageSize?: number;
    }) {
      let items = Array.from(tickets.values());
      if (filters.batchId) items = items.filter((t) => t.batchId === filters.batchId);
      if (filters.assignedToUserId) {
        items = items.filter((t) => t.assignedToUserId === filters.assignedToUserId);
      }

      const bucketSummaryItems =
        filters.scope === 'bucket'
          ? items.filter((t) => !t.isEliminated && t.distributionStatus === 'assigned')
          : [];
      const statusCounts =
        filters.scope === 'bucket'
          ? {
              pending: bucketSummaryItems.filter((t) => t.callStatus === 'pending').length,
              callback: bucketSummaryItems.filter((t) => t.callStatus === 'callback').length,
              completed: bucketSummaryItems.filter((t) => t.callStatus === 'completed').length,
              disconnected: bucketSummaryItems.filter((t) => t.callStatus === 'disconnected')
                .length,
            }
          : undefined;

      if (filters.scope === 'eligible') items = items.filter((t) => !t.isEliminated);
      if (filters.scope === 'eliminated') items = items.filter((t) => t.isEliminated);
      if (filters.scope === 'assigned') {
        items = items.filter((t) => !t.isEliminated && t.distributionStatus === 'assigned');
      }
      if (filters.scope === 'bucket') {
        items = items.filter((t) => !t.isEliminated && t.distributionStatus === 'assigned');
        if (!filters.callStatus) {
          items = items.filter((t) => t.callStatus !== 'disconnected');
        }
      }
      if (filters.scope === 'results') {
        items = items.filter((t) => !t.isEliminated && t.formSubmittedAt !== null);
      }
      if (filters.callStatus) {
        items = items.filter((t) => t.callStatus === filters.callStatus);
      }

      const hasNsOption = (t: CxTicketRecord, needle: RegExp) =>
        (t.formAnswers?.tindakLanjutNs ?? []).some((v) => needle.test(v));

      let nsCounts: CxNsFollowupCounts | undefined;
      if (filters.scope === 'results') {
        const outboundCall = items.filter((t) => hasNsOption(t, /outbound\s*call/i)).length;
        const waMyIcon = items.filter((t) => hasNsOption(t, /wa\s*-?\s*tindak\s*lanjut/i)).length;
        const perluNs = items.filter(
          (t) =>
            hasNsOption(t, /outbound\s*call/i) ||
            hasNsOption(t, /wa\s*-?\s*tindak\s*lanjut/i),
        ).length;
        const tidakPerlu = items.filter((t) => hasNsOption(t, /tidak\s+perlu/i)).length;
        nsCounts = {
          total: items.length,
          outboundCall,
          waMyIcon,
          perluNs,
          tidakPerlu,
          belumDiisi: Math.max(0, items.length - perluNs - tidakPerlu),
        };
      }

      if (filters.nsFollowup === 'outbound_call') {
        items = items.filter((t) => hasNsOption(t, /outbound\s*call/i));
      } else if (filters.nsFollowup === 'wa_myicon') {
        items = items.filter((t) => hasNsOption(t, /wa\s*-?\s*tindak\s*lanjut/i));
      } else if (filters.nsFollowup === 'perlu_ns') {
        items = items.filter(
          (t) =>
            hasNsOption(t, /outbound\s*call/i) ||
            hasNsOption(t, /wa\s*-?\s*tindak\s*lanjut/i),
        );
      } else if (filters.nsFollowup === 'tidak_perlu') {
        items = items.filter((t) => hasNsOption(t, /tidak\s+perlu/i));
      } else if (filters.nsFollowup === 'none') {
        items = items.filter((t) => (t.formAnswers?.tindakLanjutNs ?? []).length === 0);
      }

      return {
        items,
        totalItems: items.length,
        page: 1,
        pageSize: filters.pageSize ?? 25,
        totalPages: 1,
        ...(statusCounts ? { statusCounts } : {}),
        ...(nsCounts ? { nsCounts } : {}),
      };
    },
    async exportTickets(filters: { nsFollowup?: CxNsFollowupFilter } = {}) {
      let items = Array.from(tickets.values()).filter((t) => t.formSubmittedAt !== null);
      const hasNsOption = (t: CxTicketRecord, needle: RegExp) =>
        (t.formAnswers?.tindakLanjutNs ?? []).some((v) => needle.test(v));
      if (filters.nsFollowup === 'outbound_call') {
        items = items.filter((t) => hasNsOption(t, /outbound\s*call/i));
      } else if (filters.nsFollowup === 'wa_myicon') {
        items = items.filter((t) => hasNsOption(t, /wa\s*-?\s*tindak\s*lanjut/i));
      } else if (filters.nsFollowup === 'tidak_perlu') {
        items = items.filter((t) => hasNsOption(t, /tidak\s+perlu/i));
      }
      const firstBatch = Array.from(batches.values())[0];
      return { tickets: items, columns: firstBatch?.columns ?? [] };
    },
    async submitTicketForm(
      ticketId: string,
      payload: {
        serviceType: 'keluhan' | 'new_activation';
        callOutcome: CxTicketRecord['callOutcome'];
        conformityStatus: CxTicketRecord['conformityStatus'];
        callStatus?: CxTicketRecord['callStatus'];
        discrepancyReason?: string | null;
        agentNotes?: string | null;
        callbackAt?: string | null;
        formAnswers?: CxGangguanFormAnswers | null;
      },
      actor: { userId: string; role: 'admin' | 'cso' | 'agent' | 'team_leader' },
    ) {
      const t = tickets.get(ticketId);
      if (!t) throw new CxRepositoryError(404, 'TICKET_NOT_FOUND', 'Tiket tidak ditemukan.');
      if (actor.role !== 'admin' && actor.role !== 'team_leader' && t.assignedToUserId !== actor.userId) {
        throw new CxRepositoryError(403, 'NOT_TICKET_OWNER', 'Bukan pemilik tiket.');
      }
      t.serviceType = payload.serviceType;
      t.callOutcome = payload.callOutcome;
      t.conformityStatus = payload.conformityStatus;
      t.callStatus =
        payload.callStatus ??
        (payload.callOutcome === 'tersambung'
          ? 'completed'
          : payload.callOutcome === 'minta_callback'
            ? 'callback'
            : 'disconnected');
      t.discrepancyReason = payload.discrepancyReason ?? null;
      t.agentNotes = payload.agentNotes ?? null;
      t.callbackAt = payload.callbackAt ?? null;
      if (payload.formAnswers !== undefined) {
        t.formAnswers = payload.formAnswers;
      }
      t.formSubmittedAt = t.formSubmittedAt ?? now;
      t.formUpdatedAt = now;
      t.formUpdatedByUserId = actor.userId;
      return t;
    },
    async getSbuTargetConfig() {
      return sbuTargetConfig;
    },
    async updateSbuTargetConfig(raw: unknown) {
      sbuTargetConfig = normalizeSbuTargetConfig({
        ...(raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}),
        updatedAt: new Date().toISOString(),
      });
      return sbuTargetConfig;
    },
    async getDashboardSummary(filters?: {
      batchId?: string;
      dateFrom?: string;
      dateTo?: string;
    }): Promise<CxDashboardSummary> {
      const all = Array.from(tickets.values()).filter((t) =>
        filters?.batchId ? t.batchId === filters.batchId : true,
      );
      const eligible = all.filter((t) => !t.isEliminated);
      const assigned = eligible.filter((t) => t.distributionStatus === 'assigned');
      const columnsByBatchId = new Map<string, SpreadsheetColumn[]>();
      for (const [id, batch] of batches.entries()) {
        columnsByBatchId.set(id, batch.columns);
      }
      const sbuAnalytics = computeCxSbuAndMyIconAnalytics({
        tickets: eligible,
        myIconVoipSurveys: filters?.batchId ? [] : Array.from(myIconVoipSurveys.values()),
        columnsByBatchId,
        targetConfig: sbuTargetConfig,
        dateFrom: filters?.dateFrom,
        dateTo: filters?.dateTo,
      });
      return {
        totalUploaded: all.length,
        totalEligible: eligible.length,
        totalEliminated: all.filter((t) => t.isEliminated).length,
        totalUnassigned: eligible.filter((t) => t.distributionStatus === 'unassigned').length,
        totalDistributed: assigned.length,
        pendingCount: assigned.filter((t) => t.callStatus === 'pending').length,
        callbackCount: assigned.filter((t) => t.callStatus === 'callback').length,
        completedCount: assigned.filter((t) => t.callStatus === 'completed').length,
        disconnectedCount: assigned.filter((t) => t.callStatus === 'disconnected').length,
        sesuaiCount: eligible.filter((t) => t.conformityStatus === 'sesuai').length,
        tidakSesuaiCount: eligible.filter((t) => t.conformityStatus === 'tidak_sesuai').length,
        keluhanStats: {
          total: eligible.filter((t) => t.serviceType === 'keluhan').length,
          completed: eligible.filter(
            (t) => t.serviceType === 'keluhan' && t.callStatus === 'completed',
          ).length,
          sesuai: eligible.filter(
            (t) => t.serviceType === 'keluhan' && t.conformityStatus === 'sesuai',
          ).length,
          tidakSesuai: eligible.filter(
            (t) => t.serviceType === 'keluhan' && t.conformityStatus === 'tidak_sesuai',
          ).length,
        },
        newActivationStats: {
          total: eligible.filter((t) => t.serviceType === 'new_activation').length,
          completed: eligible.filter(
            (t) => t.serviceType === 'new_activation' && t.callStatus === 'completed',
          ).length,
          sesuai: eligible.filter(
            (t) => t.serviceType === 'new_activation' && t.conformityStatus === 'sesuai',
          ).length,
          tidakSesuai: eligible.filter(
            (t) => t.serviceType === 'new_activation' && t.conformityStatus === 'tidak_sesuai',
          ).length,
        },
        agents: await listAgentStatuses(),
        sbuTargets: sbuAnalytics.sbuTargets,
        sbuReport: sbuAnalytics.sbuReport,
        myIconTrend: sbuAnalytics.myIconTrend,
      };
    },
    async recordAgentActivity(input: {
      agentUserId: string;
      agentName: string;
      agentUsername: string;
      eventType: CxAgentActivityEventType;
      actorUserId?: string | null;
      actorName?: string | null;
      note?: string | null;
    }) {
      const log: CxAgentActivityLog = {
        id: `cxl_${activityLogs.length + 1}`,
        agentUserId: input.agentUserId,
        agentName: input.agentName,
        agentUsername: input.agentUsername,
        eventType: input.eventType,
        actorUserId: input.actorUserId ?? input.agentUserId,
        actorName: input.actorName ?? input.agentName,
        note: input.note ?? null,
        createdAt: new Date().toISOString(),
      };
      activityLogs.unshift(log);
      return log;
    },
    async listAgentActivityLogs(filters?: {
      agentUserId?: string;
      eventType?: CxAgentActivityEventType;
      q?: string;
    }) {
      let items = [...activityLogs];
      if (filters?.agentUserId) {
        items = items.filter((l) => l.agentUserId === filters.agentUserId);
      }
      if (filters?.eventType) {
        items = items.filter((l) => l.eventType === filters.eventType);
      }
      if (filters?.q?.trim()) {
        const needle = filters.q.trim().toLowerCase();
        items = items.filter(
          (l) =>
            l.agentName.toLowerCase().includes(needle) ||
            l.agentUsername.toLowerCase().includes(needle) ||
            (l.note ?? '').toLowerCase().includes(needle),
        );
      }
      const activeDutyByAgent = new Map(
        Array.from(users.values())
          .filter((i) => i.user.role === 'agent')
          .map((i) => [i.user.id, i.user.isOnDuty]),
      );
      const shifts = buildCxShiftSessions(activityLogs, activeDutyByAgent);
      return {
        items,
        totalItems: items.length,
        page: 1,
        pageSize: 25,
        totalPages: 1,
        todayStats: {
          loginCount: activityLogs.filter((l) => l.eventType === 'login').length,
          onDutyCount: activityLogs.filter((l) => l.eventType === 'on_duty').length,
          endShiftCount: activityLogs.filter((l) => l.eventType === 'end_shift').length,
          logoutCount: activityLogs.filter((l) => l.eventType === 'logout').length,
        },
        shifts,
        shiftsTotalItems: shifts.length,
        shiftsTotalPages: 1,
      };
    },
    async getReportTemplateConfig() {
      return reportTemplateConfig;
    },
    async updateReportTemplateConfig(rawConfig: unknown) {
      reportTemplateConfig = {
        ...normalizeCxReportTemplateConfig(rawConfig),
        updatedAt: new Date().toISOString(),
      };
      return reportTemplateConfig;
    },
    async getShiftReportData(filters?: {
      reportDate?: string;
      trendDays?: number;
      dateFrom?: string;
      dateTo?: string;
      scope?: CxShiftReportScope;
      targetAgentId?: string | null;
      batchId?: string | null;
    }) {
      return computeCxShiftReportData({
        tickets: Array.from(tickets.values()),
        myIconVoipSurveys: filters?.batchId ? [] : Array.from(myIconVoipSurveys.values()),
        agents: Array.from(users.values())
          .map((i) => i.user)
          .filter((u) => u.role === 'agent'),
        activityLogs,
        templateConfig: reportTemplateConfig,
        reportDate: filters?.reportDate,
        trendDays: filters?.trendDays,
        dateFrom: filters?.dateFrom,
        dateTo: filters?.dateTo,
        scope: filters?.scope,
        targetAgentId: filters?.targetAgentId,
        batchId: filters?.batchId,
      });
    },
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
    ) {
      const id = `cxmv_${myIconVoipSurveys.size + 1}`;
      const ts = new Date().toISOString();
      const callStatus: CxCallStatus =
        payload.callStatus ??
        (payload.callOutcome === 'tersambung'
          ? 'completed'
          : payload.callOutcome === 'minta_callback'
            ? 'callback'
            : 'disconnected');
      const isConnected =
        payload.callOutcome === 'tersambung' && payload.formAnswers.berhasilTerhubung !== 'Tidak';
      const myIconSatisfaction: CxMyIconVoipSatisfactionStatus | null =
        isConnected && payload.formAnswers.kepuasanMyIcon === 'Puas'
          ? 'puas'
          : isConnected && payload.formAnswers.kepuasanMyIcon === 'Tidak puas'
            ? 'tidak_puas'
            : null;
      const usedVoip =
        isConnected && payload.formAnswers.pernahGunakanVoip === 'Ya'
          ? 'ya'
          : isConnected && payload.formAnswers.pernahGunakanVoip === 'Tidak'
            ? 'tidak'
            : null;
      const voipSatisfaction: CxMyIconVoipSatisfactionStatus | null =
        usedVoip === 'ya' && payload.formAnswers.puasKualitasSuaraVoip === 'Ya'
          ? 'puas'
          : usedVoip === 'ya' && payload.formAnswers.puasKualitasSuaraVoip === 'Tidak'
            ? 'tidak_puas'
            : null;
      const record: CxMyIconVoipSurveyRecord = {
        id,
        agentUserId: actor.userId,
        agentName: actor.userName ?? payload.formAnswers.namaOnlineCso ?? null,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        idPelanggan: payload.idPelanggan,
        idPermohonan: payload.idPermohonan,
        sbu: payload.sbu,
        callStatus,
        callOutcome: payload.callOutcome,
        myIconSatisfaction,
        usedVoip,
        voipSatisfaction,
        statusKelengkapan: payload.formAnswers.statusKelengkapan ?? null,
        agentNotes: payload.agentNotes ?? null,
        callbackAt: callStatus === 'callback' ? (payload.callbackAt ?? null) : null,
        formAnswers: payload.formAnswers,
        formSubmittedAt: ts,
        formUpdatedAt: ts,
        formUpdatedByUserId: actor.userId,
        formUpdatedByName: actor.userName ?? null,
        createdAt: ts,
        updatedAt: ts,
      };
      myIconVoipSurveys.set(id, record);
      return record;
    },
    async updateMyIconVoipSurvey(
      id: string,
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
    ) {
      const existing = myIconVoipSurveys.get(id);
      if (!existing) throw new CxRepositoryError(404, 'SURVEY_NOT_FOUND', 'Not found');
      if (actor.role !== 'admin' && actor.role !== 'team_leader' && existing.agentUserId !== actor.userId) {
        throw new CxRepositoryError(403, 'NOT_SURVEY_OWNER', 'Forbidden');
      }
      const ts = new Date().toISOString();
      const callStatus = payload.callStatus ?? existing.callStatus;
      const isConnected =
        payload.callOutcome === 'tersambung' && payload.formAnswers.berhasilTerhubung !== 'Tidak';
      const updated: CxMyIconVoipSurveyRecord = {
        ...existing,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        idPelanggan: payload.idPelanggan,
        idPermohonan: payload.idPermohonan,
        sbu: payload.sbu,
        callStatus,
        callOutcome: payload.callOutcome,
        myIconSatisfaction:
          isConnected && payload.formAnswers.kepuasanMyIcon === 'Puas'
            ? 'puas'
            : isConnected && payload.formAnswers.kepuasanMyIcon === 'Tidak puas'
              ? 'tidak_puas'
              : null,
        usedVoip:
          isConnected && payload.formAnswers.pernahGunakanVoip === 'Ya'
            ? 'ya'
            : isConnected && payload.formAnswers.pernahGunakanVoip === 'Tidak'
              ? 'tidak'
              : null,
        voipSatisfaction:
          isConnected &&
          payload.formAnswers.pernahGunakanVoip === 'Ya' &&
          payload.formAnswers.puasKualitasSuaraVoip === 'Ya'
            ? 'puas'
            : isConnected &&
                payload.formAnswers.pernahGunakanVoip === 'Ya' &&
                payload.formAnswers.puasKualitasSuaraVoip === 'Tidak'
              ? 'tidak_puas'
              : null,
        statusKelengkapan: payload.formAnswers.statusKelengkapan ?? null,
        agentNotes: payload.agentNotes ?? null,
        callbackAt: callStatus === 'callback' ? (payload.callbackAt ?? null) : null,
        formAnswers: payload.formAnswers,
        formUpdatedAt: ts,
        updatedAt: ts,
      };
      myIconVoipSurveys.set(id, updated);
      return updated;
    },
    async deleteMyIconVoipSurveys(ids: string[], actor: { userId: string; role: UserRole }) {
      const deletedIds: string[] = [];
      for (const id of ids) {
        const existing = myIconVoipSurveys.get(id);
        if (!existing) continue;
        if (actor.role === 'agent' && existing.agentUserId !== actor.userId) {
          throw new CxRepositoryError(403, 'FORBIDDEN', 'Forbidden');
        }
        myIconVoipSurveys.delete(id);
        deletedIds.push(id);
      }
      if (deletedIds.length === 0) throw new CxRepositoryError(404, 'SURVEY_NOT_FOUND', 'Not found');
      return { deletedCount: deletedIds.length, deletedIds };
    },
    async listMyIconVoipSurveys(filters: {
      agentUserId?: string;
      callStatus?: CxCallStatus;
      myIconSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
      voipSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
      q?: string;
      page?: number;
      pageSize?: number;
    }) {
      const base = Array.from(myIconVoipSurveys.values()).filter((item) => {
        if (filters.agentUserId && item.agentUserId !== filters.agentUserId) return false;
        if (filters.q?.trim()) {
          const needle = filters.q.trim().toLowerCase();
          if (
            !item.customerName.toLowerCase().includes(needle) &&
            !item.idPelanggan.toLowerCase().includes(needle) &&
            !item.idPermohonan.toLowerCase().includes(needle) &&
            !item.sbu.toLowerCase().includes(needle)
          ) {
            return false;
          }
        }
        return true;
      });
      const filtered = base.filter((item) => {
        if (filters.callStatus && item.callStatus !== filters.callStatus) return false;
        if (filters.myIconSatisfaction === 'none' && item.myIconSatisfaction !== null) return false;
        if (
          filters.myIconSatisfaction &&
          filters.myIconSatisfaction !== 'none' &&
          item.myIconSatisfaction !== filters.myIconSatisfaction
        ) {
          return false;
        }
        if (filters.voipSatisfaction === 'none' && item.voipSatisfaction !== null) return false;
        if (
          filters.voipSatisfaction &&
          filters.voipSatisfaction !== 'none' &&
          item.voipSatisfaction !== filters.voipSatisfaction
        ) {
          return false;
        }
        return true;
      });
      return {
        items: filtered,
        totalItems: filtered.length,
        page: 1,
        pageSize: 20,
        totalPages: 1,
        stats: {
          total: base.length,
          completed: base.filter((i) => i.callStatus === 'completed').length,
          callback: base.filter((i) => i.callStatus === 'callback').length,
          disconnected: base.filter((i) => i.callStatus === 'disconnected').length,
          connected: base.filter(
            (i) => i.callOutcome === 'tersambung' && i.callStatus !== 'disconnected',
          ).length,
          puasMyIcon: base.filter((i) => i.myIconSatisfaction === 'puas').length,
          tidakPuasMyIcon: base.filter((i) => i.myIconSatisfaction === 'tidak_puas').length,
          voipUsed: base.filter((i) => i.usedVoip === 'ya').length,
          voipPuas: base.filter((i) => i.voipSatisfaction === 'puas').length,
          voipTidakPuas: base.filter((i) => i.voipSatisfaction === 'tidak_puas').length,
        },
      };
    },
    async exportMyIconVoipSurveys(filters: {
      agentUserId?: string;
      callStatus?: CxCallStatus;
      myIconSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
      voipSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
      q?: string;
    }) {
      return Array.from(myIconVoipSurveys.values()).filter((item) => {
        if (filters.agentUserId && item.agentUserId !== filters.agentUserId) return false;
        if (filters.callStatus && item.callStatus !== filters.callStatus) return false;
        if (filters.myIconSatisfaction === 'none' && item.myIconSatisfaction !== null) return false;
        if (
          filters.myIconSatisfaction &&
          filters.myIconSatisfaction !== 'none' &&
          item.myIconSatisfaction !== filters.myIconSatisfaction
        ) {
          return false;
        }
        if (filters.voipSatisfaction === 'none' && item.voipSatisfaction !== null) return false;
        if (
          filters.voipSatisfaction &&
          filters.voipSatisfaction !== 'none' &&
          item.voipSatisfaction !== filters.voipSatisfaction
        ) {
          return false;
        }
        if (filters.q?.trim()) {
          const needle = filters.q.trim().toLowerCase();
          if (
            !item.customerName.toLowerCase().includes(needle) &&
            !item.idPelanggan.toLowerCase().includes(needle) &&
            !item.idPermohonan.toLowerCase().includes(needle) &&
            !item.sbu.toLowerCase().includes(needle)
          ) {
            return false;
          }
        }
        return true;
      });
    },
  } as unknown as CxRepository;

  const spreadsheetRepo = {} as SpreadsheetRepository;
  const cache = new WorksheetCacheService(10000);
  const syncService = new SpreadsheetSyncService(spreadsheetRepo, cache);
  const app = createApp({ config, userRepo, spreadsheetRepo, cxRepo, syncService, cache });

  return { app };
}

describe('CX Excel Service, Elimination Engine, and /api/cx Workflow', () => {
  it('parses dynamic .xlsx headers, auto-maps columns, and evaluates elimination rules', async () => {
    const buffer = await buildSampleXlsxBuffer();
    const parsed = await parseXlsxBuffer(buffer);

    expect(parsed.sheetNames).toEqual(['Tiket CX']);
    expect(parsed.columns.map((c) => c.label)).toEqual([
      'No Tiket',
      'Nama Customer',
      'No HP',
      'Kategori',
      'Status',
    ]);
    expect(parsed.rows).toHaveLength(5);
    expect(parsed.suggestedMapping.ticketNoKey).toBe('col_0');
    expect(parsed.suggestedMapping.customerNameKey).toBe('col_1');
    expect(parsed.suggestedMapping.customerPhoneKey).toBe('col_2');
    expect(parsed.suggestedMapping.categoryKey).toBe('col_3');

    const result = evaluateCxElimination(parsed.rows, parsed.columns, {
      dedupeByKeys: ['col_0'],
      requiredNonEmptyKeys: ['col_2'],
      filterMode: 'eliminate_matching',
      filterRules: [
        {
          id: 'r1',
          columnKey: 'col_4',
          operator: 'equals',
          values: ['Closed'],
          reason: 'Status sudah Closed',
        },
      ],
    });

    expect(result.totalRows).toBe(5);
    expect(result.eligibleCount).toBe(3); // TKT-001, TKT-002, TKT-004
    expect(result.eliminatedCount).toBe(2); // TKT-001 dup, TKT-003 empty phone
    expect(result.rows[2]?.isEliminated).toBe(true);
    expect(result.rows[2]?.eliminationReason).toContain('duplikat');
    expect(result.rows[3]?.isEliminated).toBe(true);
    expect(result.rows[3]?.eliminationReason).toContain('kosong');
  });

  it('neutralizes formula injection in CX exports (.xlsx and .csv)', async () => {
    const cols: SpreadsheetColumn[] = [
      { key: 'col_0', label: 'No Tiket', rawLabel: 'No Tiket', index: 0, isUnnamed: false },
    ];
    const tickets: CxTicketRecord[] = [
      {
        id: 't1',
        batchId: 'b1',
        batchName: 'Batch 1',
        rowNumber: 1,
        cells: { col_0: '=CMD("calc")' },
        ticketNo: '=CMD("calc")',
        customerName: 'User',
        customerPhone: '0812',
        sourceCategory: 'Keluhan',
        sourceDate: null,
        isEliminated: false,
        eliminationReason: null,
        distributionStatus: 'assigned',
        assignedToUserId: 'u1',
        assignedToName: 'Agent 1',
        assignedByUserId: 'u1',
        assignedAt: '2026-12-23T00:00:00.000Z',
        callStatus: 'completed',
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        discrepancyReason: null,
        agentNotes: '+1234',
        callbackAt: null,
        formSubmittedAt: '2026-12-23T01:00:00.000Z',
        formUpdatedAt: '2026-12-23T01:00:00.000Z',
        formUpdatedByUserId: 'u1',
        createdAt: '2026-12-23T00:00:00.000Z',
        updatedAt: '2026-12-23T01:00:00.000Z',
      },
    ];

    const csv = buildCxResultsCsv(tickets, cols);
    expect(csv).toContain("'=CMD");
    expect(csv).toContain("'+1234");

    const xlsxBuf = await buildCxResultsWorkbook(tickets, cols);
    expect(xlsxBuf.byteLength).toBeGreaterThan(100);
  });

  it('exports Aktivasi GForm columns & separate worksheets for mixed Gangguan and Aktivasi results', async () => {
    const cols: SpreadsheetColumn[] = [
      { key: 'col_0', label: 'Sumber Data', rawLabel: 'Sumber Data', index: 0, isUnnamed: false },
    ];
    const aktivasiTicket: CxTicketRecord = {
      id: 't_akt_1',
      batchId: 'b1',
      batchName: 'Batch Combined',
      rowNumber: 1,
      cells: { col_0: 'Installation List' },
      ticketNo: 'B260911',
      customerName: 'SITI AMINAH',
      customerPhone: '08139998887',
      sourceCategory: 'AKTIVASI',
      sourceDate: null,
      isEliminated: false,
      eliminationReason: null,
      distributionStatus: 'assigned',
      assignedToUserId: 'u1',
      assignedToName: 'Rina CX',
      assignedByUserId: 'u1',
      assignedAt: '2026-12-25T00:00:00.000Z',
      callStatus: 'completed',
      serviceType: 'new_activation',
      callOutcome: 'tersambung',
      conformityStatus: 'sesuai',
      discrepancyReason: null,
      agentNotes: 'Aktivasi berjalan lancar',
      callbackAt: null,
      formAnswers: {
        formVersion: 'aktivasi_v1',
        namaOnlineCso: 'Rina CX',
        namaPelanggan: 'SITI AMINAH',
        noTelepon: '08139998887',
        idPelanggan: '31120099887',
        idPermohonan: 'B260911',
        sbu: 'Jawa Tengah',
        berhasilTerhubung: 'Ya',
        greetingStatus: 'Benar',
        bersediaSurvei: 'Bersedia',
        layananBisaDigunakan: 'Bisa',
        mudahMendaftar: 'Ya',
        mediaPendaftaran: 'PLN Mobile',
        petugasCepatSurveiInstalasi: 'Ya',
        petugasMintaBiayaTip: 'Tidak',
        penjelasanKetentuanBerlangganan: 'Ya',
        realisasiPemasangan: '1 - 3 hari',
        pemasanganPerangkatRapi: 'Ya',
        petugasRamahSopan: 'Ya',
        petugasPakaiSeragamApd: 'Ya',
        kecepatanSesuaiPaket: 'Ya',
        pernahHubungiCc: 'Tidak',
        csatScore: 4,
        npsScore: 10,
        saranIconnet: 'Sudah baik',
        statusKelengkapan: 'Lengkap',
        keteranganTambahan: 'Aktivasi selesai sesuai form',
        tindakLanjutNs: ['Tidak perlu tindak lanjut NS'],
      },
      formSubmittedAt: '2026-12-25T01:00:00.000Z',
      formUpdatedAt: '2026-12-25T01:00:00.000Z',
      formUpdatedByUserId: 'u1',
      createdAt: '2026-12-25T00:00:00.000Z',
      updatedAt: '2026-12-25T01:00:00.000Z',
    };

    const gangguanTicket: CxTicketRecord = {
      ...aktivasiTicket,
      id: 't_gng_1',
      cells: { col_0: 'List Ticketing Retail' },
      ticketNo: 'RPH79KJ3',
      sourceCategory: 'GANGGUAN',
      serviceType: 'keluhan',
      formAnswers: {
        formVersion: 'gangguan_v1',
        namaOnlineCso: 'Rina CX',
        namaPelanggan: 'FAIZAL AKBAR',
        noTelepon: '08123456789',
        idPelanggan: '121000465307',
        idTiket: 'RPH79KJ3',
        sbu: 'Jawa Barat',
        berhasilTerhubung: 'Ya',
        greetingStatus: 'Benar',
        kondisiInternet: 'Normal',
      },
    };

    // Aktivasi-only CSV uses dedicated Aktivasi GForm headers in exact diagram sequence (without MyICON+ columns)
    const aktivasiCsv = buildCxResultsCsv([aktivasiTicket], cols, {
      serviceType: 'new_activation',
    });
    const aktivasiHeader = aktivasiCsv.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
    expect(aktivasiHeader.startsWith(
      'Timestamp,Nama Online CSO,Nama Pelanggan,No telepon,ID Pelanggan,ID Permohonan,SBU,Apakah berhasil terhubung ?',
    )).toBe(true);
    expect(aktivasiHeader).not.toContain('MyICON+');
    expect(aktivasiHeader).not.toContain('menghubungkan akun');
    expect(aktivasiCsv).toContain('PLN Mobile');
    expect(aktivasiCsv).toContain('1 - 3 hari');
    expect(aktivasiCsv).toContain('B260911');

    // Mixed XLSX produces strictly separated per-form sheets (Survei Gangguan & Survei Aktivasi) without mixing headers
    const mixedBuf = await buildCxResultsWorkbook([gangguanTicket, aktivasiTicket], cols);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(mixedBuf as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual([
      'Survei Gangguan',
      'Survei Aktivasi',
    ]);
    const gngSheet = wb.getWorksheet('Survei Gangguan');
    expect(gngSheet?.rowCount).toBe(2);
    expect(gngSheet?.getRow(1).values).toContain('ID Tiket');
    expect(gngSheet?.getRow(1).values).not.toContain('Media apa yang digunakan untuk pendaftaran?');
    expect(gngSheet?.getRow(2).values).toContain('RPH79KJ3');

    const aktSheet = wb.getWorksheet('Survei Aktivasi');
    expect(aktSheet?.rowCount).toBe(2);
    expect(aktSheet?.getRow(1).values).toContain('ID Permohonan');
    expect(aktSheet?.getRow(1).values).toContain('Media apa yang digunakan untuk pendaftaran?');
    expect(aktSheet?.getRow(1).values).not.toContain(
      'Apakah Bapak/Ibu sudah mengunduh aplikasi MyICON+ ?',
    );
    expect(aktSheet?.getRow(1).values).not.toContain(
      'Apakah saat ini internet di rumah sudah normal ?',
    );
    expect(aktSheet?.getRow(2).values).toContain('PLN Mobile');
    expect(aktSheet?.getRow(2).values).toContain('B260911');
  });

  it('parses UTF-16LE TSV .xls files matching InstallationList and ListTicketingRetail structures', async () => {
    const installTsv = [
      'idpermohonanproduk\tidpermohonan\tnama\ttanggalpermohonan\tnamasbu\tteleponhp\tprovinsi\tnamaproduk\tstatuspermohonan\ttipemutasi\tstatuspa\ttanggalaktivasi',
      'B260715\tB111026\tBudi\t2026-07-15\tJAKARTA\t+628123\t\u0000\tICONNET - 20 MBPS\tCLOSE WON\tAKTIVASI\tdone\t2026-12-23 14:32',
    ].join('\n');
    const installBuf = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(installTsv, 'utf16le'),
    ]);
    const parsedInstall = await parseXlsxBuffer(installBuf);
    expect(parsedInstall.columns).toHaveLength(12);
    expect(parsedInstall.rows).toHaveLength(1);
    expect(parsedInstall.rows[0]?.cells.col_6).toBe(''); // null byte stripped
    expect(parsedInstall.suggestedMapping).toEqual({
      ticketNoKey: 'col_1',
      customerPhoneKey: 'col_5',
      categoryKey: 'col_9',
      dateKey: 'col_11',
      customerNameKey: 'col_2',
    });

    const retailTsv = [
      'idTiket\tidPelanggan\tnamaPelanggan\tnamaKelompok\tnamaKondisi\tstatus\twaktuGangguan\tproduk\twaktuLapor\twaktuGangguan',
      'RPH79KJ3\t1210004\tFAIZAL AKBAR\tGANGGUAN\tLINK LOSS\tTICKET CLOSE\t2026-12-21 19:53\tICONNET - 100 MBPS\t2026-12-21 19:53\t2026-12-21 19:53',
    ].join('\n');
    const retailBuf = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(retailTsv, 'utf16le'),
    ]);
    const parsedRetail = await parseXlsxBuffer(retailBuf);
    expect(parsedRetail.columns.map((c) => c.label)).toContain('waktuGangguan (2)');
    expect(parsedRetail.suggestedMapping).toEqual({
      ticketNoKey: 'col_0',
      customerPhoneKey: null,
      categoryKey: 'col_3',
      dateKey: 'col_8',
      customerNameKey: 'col_2',
    });

    const combined = combineParsedExcelWorksheets([
      { fileName: 'InstallationList_test.xls', parsed: parsedInstall },
      { fileName: 'ListTicketingRetail_test.xls', parsed: parsedRetail },
    ]);
    expect(combined.rows).toHaveLength(2);
    expect(combined.rows[0]?.cells.col_0).toBe('Installation List');
    expect(combined.rows[0]?.cells.col_1).toBe('B111026');
    expect(combined.rows[0]?.cells.col_5).toBe('AKTIVASI');
    expect(combined.rows[1]?.cells.col_0).toBe('List Ticketing Retail');
    expect(combined.rows[1]?.cells.col_1).toBe('RPH79KJ3');
    expect(combined.rows[1]?.cells.col_5).toBe('GANGGUAN');

    const installWithDisposisiTsv = [
      'idpermohonanproduk\tidpermohonan\tnama\ttanggalpermohonan\tnamasbu\tteleponhp\tprovinsi\tnamaproduk\tstatuspermohonan\ttipemutasi\tstatuspa\ttanggaldisposisipersonil\ttanggalaktivasi',
      'B260715\tB111026\tBudi\t2026-07-15\tJAKARTA\t+628123\t\u0000\tICONNET - 20 MBPS\tCLOSE WON\tAKTIVASI\tdone\t2026-12-22 15:25:25\t2026-12-23 14:32',
    ].join('\n');
    const parsedInstallWithDisposisi = await parseXlsxBuffer(
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(installWithDisposisiTsv, 'utf16le')]),
    );
    expect(parsedInstallWithDisposisi.suggestedMapping.dateKey).toBe('col_11');
    const disposisiCombined = combineParsedExcelWorksheets([
      { fileName: 'InstallationList_test.xls', parsed: parsedInstallWithDisposisi },
      { fileName: 'ListTicketingRetail_test.xls', parsed: parsedRetail },
    ]);
    // Activation rows use tanggaldisposisipersonil for unified Tanggal (col_11), while Gangguan keeps waktuLapor
    expect(disposisiCombined.rows[0]?.cells.col_11).toBe('2026-12-22 15:25:25');
    expect(disposisiCombined.rows[1]?.cells.col_11).toBe('2026-12-21 19:53');

    // Encrypted hex customer names in InstallationList must not pollute unified Nama Customer (col_3)
    const encInstallBuf = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(
        'idpermohonanproduk\tidpermohonan\tnama\ttipemutasi\nP9\tA12122612220018\t0X02000000B0E9B6B2B692AD4AF784F27667C4A0B6\tAKTIVASI\n',
        'utf16le',
      ),
    ]);
    const parsedEnc = await parseXlsxBuffer(encInstallBuf);
    const encCombined = combineParsedExcelWorksheets([
      { fileName: 'InstallationList_test.xls', parsed: parsedEnc },
      { fileName: 'ListTicketingRetail_test.xls', parsed: parsedRetail },
    ]);
    expect(encCombined.rows[0]?.cells.col_3).toBe('');
  });

  it('combines 2 uploaded files in /api/cx/upload/preview and /api/cx/batches', async () => {
    const { app } = createCxTestEnv();
    const tlRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    const tlToken = tlRes.body.token as string;

    const agent1Res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    const agent1Token = agent1Res.body.token as string;

    const installTsv = [
      'idpermohonanproduk\tidpermohonan\tnama\tteleponhp\ttipemutasi\tstatuspermohonan\ttanggalaktivasi',
      'P1\tPERM-1\tAndi\t08111\tAKTIVASI\tCLOSE WON\t2026-12-23',
      'P2\tPERM-2\tBudi\t08112\tDEAKTIVASI\tCLOSE WON\t2026-12-23',
      'P3\tPERM-3\tCaca\t08113\tRELOKASI\tCLOSE WON\t2026-12-23',
    ].join('\n');
    const installBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(installTsv, 'utf16le')]);

    const retailTsv = [
      'idTiket\tidPelanggan\tnamaPelanggan\tnamaPelapor\tnamaKelompok\tstatus\twaktuLapor',
      'RPH1\t12100\tSiti\tSiti\tGANGGUAN\tTICKET CLOSE\t2026-12-22',
      'RPH2\t12101\tDedi\tMITRA - AGUNG\tGANGGUAN\tTICKET CLOSE\t2026-12-22',
      'RPH3\t12102\tEko\tDIAN SBU 123\tGANGGUAN\tTICKET CLOSE\t2026-12-22',
      'RPH4\t12103\tFajar\tBUMDES JAYA\tGANGGUAN\tTICKET CLOSE\t2026-12-22',
      'RPH5\t\tNON PELANGGAN\tUmum\tGANGGUAN\tTICKET CLOSE\t2026-12-22',
    ].join('\n');
    const retailBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(retailTsv, 'utf16le')]);

    // Agent CX (even when Ready) cannot access Upload & Elimination endpoints (Team Leader / Admin only)
    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({ isOnDuty: true });

    const blockedPreview = await request(app)
      .post('/api/cx/upload/preview')
      .set('Authorization', `Bearer ${agent1Token}`)
      .attach('files', installBuf, 'InstallationList_test.xls');
    expect(blockedPreview.status).toBe(403);
    expect(blockedPreview.body.error.code).toBe('FORBIDDEN');

    const blockedBatchCreate = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${agent1Token}`)
      .field('batchName', 'Blocked Batch')
      .attach('files', installBuf, 'InstallationList_test.xls');
    expect(blockedBatchCreate.status).toBe(403);
    expect(blockedBatchCreate.body.error.code).toBe('FORBIDDEN');

    const previewRes = await request(app)
      .post('/api/cx/upload/preview')
      .set('Authorization', `Bearer ${tlToken}`)
      .attach('files', installBuf, 'InstallationList_test.xls')
      .attach('files', retailBuf, 'ListTicketingRetail_test.xls');
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.files).toHaveLength(2);
    expect(previewRes.body.totalRows).toBe(8);
    expect(previewRes.body.suggestedEliminationConfig.filterRules).toHaveLength(3);
    expect(previewRes.body.suggestedEliminationSummary).toEqual({
      totalRows: 8,
      eligibleCount: 2,
      eliminatedCount: 6,
      autoEliminatedRedundantCount: 0,
    });

    const batchRes = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Combined CX Batch')
      .field('eliminationConfig', JSON.stringify(previewRes.body.suggestedEliminationConfig))
      .attach('files', installBuf, 'InstallationList_test.xls')
      .attach('files', retailBuf, 'ListTicketingRetail_test.xls');
    expect(batchRes.status).toBe(201);
    expect(batchRes.body.batch.totalRows).toBe(8);
    expect(batchRes.body.batch.eligibleCount).toBe(2);
    expect(batchRes.body.batch.eliminatedCount).toBe(6);
  });

  it('splits large payloads via chunkByByteBudget to respect MariaDB max_allowed_packet', () => {
    const rows = Array.from({ length: 12 }, (_, idx) => ({ id: idx, bytes: 100 * 1024 }));
    const chunks = chunkByByteBudget(rows, (r) => r.bytes, 100, 320 * 1024);
    expect(chunks.map((c) => c.length)).toEqual([3, 3, 3, 3]);

    // Single oversized row still forms a 1-item chunk cleanly without dropping or looping
    const huge = [{ id: 1, bytes: 900 * 1024 }, { id: 2, bytes: 200 * 1024 }];
    expect(chunkByByteBudget(huge, (r) => r.bytes, 100, 320 * 1024).map((c) => c.length)).toEqual([
      1,
      1,
    ]);
  });

  it('runs end-to-end CX workflow via API and blocks CSO access', async () => {
    const { app } = createCxTestEnv();

    const csoRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'cso', password: 'cso123' });
    const csoToken = csoRes.body.token as string;

    const agent1Res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    const agent1Token = agent1Res.body.token as string;

    const agent2Res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent2', password: 'agent123' });
    const agent2Token = agent2Res.body.token as string;

    const tlRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    const tlToken = tlRes.body.token as string;

    const adminRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin', password: 'admin123' });
    const adminToken = adminRes.body.token as string;

    // CSO is strictly blocked from CX routes
    const csoBlocked = await request(app)
      .get('/api/cx/dashboard')
      .set('Authorization', `Bearer ${csoToken}`);
    expect(csoBlocked.status).toBe(403);

    // Agent 1 is strictly blocked from Upload/Distribution regardless of Ready status,
    // and Belum Ready blocks Bucket/work endpoints with AGENT_NOT_READY
    const xlsxBuffer = await buildSampleXlsxBuffer();
    const blockedUpload = await request(app)
      .post('/api/cx/upload/preview')
      .set('Authorization', `Bearer ${agent1Token}`)
      .attach('file', xlsxBuffer, 'cx-sample.xlsx');
    expect(blockedUpload.status).toBe(403);
    expect(blockedUpload.body.error.code).toBe('FORBIDDEN');

    const blockedBucket = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${agent1Token}`);
    expect(blockedBucket.status).toBe(403);
    expect(blockedBucket.body.error.code).toBe('AGENT_NOT_READY');

    // Dashboard summary & duty toggle remain allowed while Belum Ready
    const dashWhileNotReady = await request(app)
      .get('/api/cx/dashboard')
      .set('Authorization', `Bearer ${agent1Token}`);
    expect(dashWhileNotReady.status).toBe(200);

    // Admin uploads preview & creates batch with elimination config
    const previewRes = await request(app)
      .post('/api/cx/upload/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('file', xlsxBuffer, 'cx-sample.xlsx');
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.totalRows).toBe(5);

    const eliminationConfig: CxEliminationConfig = {
      dedupeByKeys: ['col_0'],
      requiredNonEmptyKeys: ['col_2'],
      filterMode: 'eliminate_matching',
      filterRules: [],
    };
    const batchRes = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${adminToken}`)
      .field('batchName', 'Batch Test 1')
      .field('eliminationConfig', JSON.stringify(eliminationConfig))
      .attach('file', xlsxBuffer, 'cx-sample.xlsx');
    expect(batchRes.status).toBe(201);
    expect(batchRes.body.batch.eligibleCount).toBe(3);
    expect(batchRes.body.batch.eliminatedCount).toBe(2);
    const batchId = batchRes.body.batch.id as string;

    // Distribute fails if no agent is Ready Akun (On-Duty)
    const noDutyDist = await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'round_robin' });
    expect(noDutyDist.status).toBe(400);
    expect(noDutyDist.body.error.code).toBe('NO_ON_DUTY_AGENTS');

    // Both Agent 1 and Agent 2 activate Ready Akun
    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({ isOnDuty: true });
    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${agent2Token}`)
      .send({ isOnDuty: true });

    // Ready Agent CX still CANNOT call presets, batch elimination details, or distribute (Team Leader / Admin only),
    // but CAN list batch metadata for Bucket / Results date filters
    const agentListBatches = await request(app)
      .get('/api/cx/batches')
      .set('Authorization', `Bearer ${agent1Token}`);
    expect(agentListBatches.status).toBe(200);

    const agentPresetBlocked = await request(app)
      .post('/api/cx/presets')
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({ name: 'Blocked Preset', config: eliminationConfig });
    expect(agentPresetBlocked.status).toBe(403);
    expect(agentPresetBlocked.body.error.code).toBe('FORBIDDEN');

    const agentDistBlocked = await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({ mode: 'round_robin' });
    expect(agentDistBlocked.status).toBe(403);
    expect(agentDistBlocked.body.error.code).toBe('FORBIDDEN');

    // Team Leader CX creates elimination preset & distributes tickets evenly
    const presetRes = await request(app)
      .post('/api/cx/presets')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ name: 'Preset Dedupe + HP', config: eliminationConfig });
    expect(presetRes.status).toBe(201);

    // Distribute with globalQuota=1 -> 2 tickets distributed, 1 remains unassigned
    const quotaDist = await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'global_quota', globalQuota: 1 });
    expect(quotaDist.status).toBe(200);
    expect(quotaDist.body.assignedCount).toBe(2);
    expect(quotaDist.body.remainingUnassignedCount).toBe(1);

    // Distribute remaining 1 with round_robin -> total 3 distributed
    const rrDist = await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin' });
    expect(rrDist.status).toBe(200);
    expect(rrDist.body.assignedCount).toBe(1);

    // Agent 1 fetches own bucket (2 tickets assigned)
    const bucket1 = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${agent1Token}`);
    expect(bucket1.status).toBe(200);
    expect(bucket1.body.items).toHaveLength(2);
    const ticketId1 = bucket1.body.items[0].id as string;
    const ticketId2 = bucket1.body.items[1].id as string;

    // Submitting Tidak Terhubung moves ticketId2 out of main bucket into disconnected recap
    const discSubmit = await request(app)
      .patch(`/api/cx/tickets/${ticketId2}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tidak_diangkat',
        conformityStatus: 'belum_terkonfirmasi',
        agentNotes: 'Tidak diangkat 3x',
      });
    expect(discSubmit.status).toBe(200);
    expect(discSubmit.body.ticket.callStatus).toBe('disconnected');

    const activeBucketAfterDisc = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${agent1Token}`);
    expect(activeBucketAfterDisc.body.items).toHaveLength(1);
    expect(activeBucketAfterDisc.body.items[0].id).toBe(ticketId1);
    expect(activeBucketAfterDisc.body.statusCounts).toEqual({
      pending: 1,
      callback: 0,
      completed: 0,
      disconnected: 1,
    });

    const discRecap = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me&callStatus=disconnected')
      .set('Authorization', `Bearer ${agent1Token}`);
    expect(discRecap.body.items).toHaveLength(1);
    expect(discRecap.body.items[0].id).toBe(ticketId2);

    // Agent 2 CANNOT edit Agent 1's ticket form
    const forbiddenEdit = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/form`)
      .set('Authorization', `Bearer ${agent2Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
      });
    expect(forbiddenEdit.status).toBe(403);

    // Agent 1 submits form (Tidak Sesuai requires reason)
    const missingReason = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'tidak_sesuai',
      });
    expect(missingReason.status).toBe(400);

    const submitOk = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'tidak_sesuai',
        discrepancyReason: 'Bandwidth belum sesuai paket',
        agentNotes: 'Customer minta dicek ulang',
        formAnswers: {
          formVersion: 'gangguan_v1',
          namaOnlineCso: 'Agent Satu',
          sbu: 'Jawa Barat',
          berhasilTerhubung: 'Ya',
          greetingStatus: 'Benar',
          kondisiInternet: 'Normal tapi kendala',
          adaPetugasDatang: 'Ada petugas yang datang',
          petugasMenghubungiSebelumDatang: 'Ya',
          lamaPetugasDatang: '2 hari',
          petugasMintaBiayaTip: 'Tidak',
          csatScore: 3,
          npsScore: 8,
          statusKelengkapan: 'Lengkap',
          keteranganTambahan: 'Customer minta dicek ulang',
          tindakLanjutNs: ['Perlu tindak lanjut NS (Outbound call)'],
        },
      });
    expect(submitOk.status).toBe(200);
    expect(submitOk.body.ticket.callStatus).toBe('completed');
    expect(submitOk.body.ticket.formAnswers?.sbu).toBe('Jawa Barat');

    // Agent 2 CAN view team results (including Agent 1's submission & Tidak Terhubung submission)
    const teamResults = await request(app)
      .get('/api/cx/tickets?scope=results')
      .set('Authorization', `Bearer ${agent2Token}`);
    expect(teamResults.status).toBe(200);
    expect(teamResults.body.items).toHaveLength(2);
    expect(
      teamResults.body.items.some(
        (item: CxTicketRecord) => item.discrepancyReason === 'Bandwidth belum sesuai paket',
      ),
    ).toBe(true);

    // Agent CX cannot manually reassign tickets (Team Leader / Admin only)
    const agentReassignBlocked = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/reassign`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({ toAgentId: 'usr_agent_2' });
    expect(agentReassignBlocked.status).toBe(403);
    expect(agentReassignBlocked.body.error.code).toBe('FORBIDDEN');

    // Admin can monitor dashboard & manually reassign ticket to Agent 2
    const adminDash = await request(app)
      .get('/api/cx/dashboard')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminDash.status).toBe(200);
    expect(adminDash.body.summary.tidakSesuaiCount).toBe(1);
    expect(adminDash.body.summary.disconnectedCount).toBe(1);
    expect(adminDash.body.summary.keluhanStats.tidakSesuai).toBe(1);

    const reassignRes = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ toAgentId: 'usr_agent_2' });
    expect(reassignRes.status).toBe(200);
    expect(reassignRes.body.ticket.assignedToUserId).toBe('usr_agent_2');

    // Reassign with mode='random_on_duty' picks another On-Duty agent (usr_agent_1)
    const randomReassignRes = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'random_on_duty' });
    expect(randomReassignRes.status).toBe(200);
    expect(randomReassignRes.body.ticket.assignedToUserId).toBe('usr_agent_1');

    // Reassign with mode='unassigned' moves ticket back to Queue (Pool), then random_on_duty picks an On-Duty agent
    const queueRes = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'unassigned' });
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.ticket.distributionStatus).toBe('unassigned');
    expect(queueRes.body.ticket.assignedToUserId).toBeNull();

    const requeueAssignRes = await request(app)
      .patch(`/api/cx/tickets/${ticketId1}/reassign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ mode: 'random_on_duty' });
    expect(requeueAssignRes.status).toBe(200);
    expect(requeueAssignRes.body.ticket.distributionStatus).toBe('assigned');
    expect(['usr_agent_1', 'usr_agent_2']).toContain(requeueAssignRes.body.ticket.assignedToUserId);

    // Export CSV & XLSX includes GForm spreadsheet headers first & submitted answers
    const csvExport = await request(app)
      .get('/api/cx/results/export?format=csv')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvExport.status).toBe(200);
    const headerLine = csvExport.text.replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '';
    expect(headerLine.startsWith(
      'Timestamp,Nama Online CSO,Nama Pelanggan,No telepon,ID Pelanggan,ID Tiket,SBU,Apakah berhasil terhubung ?',
    )).toBe(true);
    expect(csvExport.text).toContain('Bandwidth belum sesuai paket');
    expect(csvExport.text).toContain('Normal tapi kendala');
    expect(csvExport.text).toContain('Berapa lama petugas datang setelah pelaporan disampaikan?');
    expect(csvExport.text).toContain('2 hari');
    expect(csvExport.text).toContain('Perlu tindak lanjut NS (Outbound call)');

    // Agent 1 cannot read Admin activity logs (403); Agent 2 triggers explicit end_shift & Agent 1 logout auto end-shift
    const blockedAgentLogs = await request(app)
      .get('/api/cx/agent-logs')
      .set('Authorization', `Bearer ${agent1Token}`);
    expect(blockedAgentLogs.status).toBe(403);

    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${agent2Token}`)
      .send({ isOnDuty: false });

    // Agent 1 was still On-Duty when logging out -> automatically set Off-Duty & logged as end_shift
    await request(app)
      .post('/api/auth/logout')
      .set('Authorization', `Bearer ${agent1Token}`);

    const adminLogs = await request(app)
      .get('/api/cx/agent-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminLogs.status).toBe(200);
    expect(adminLogs.body.todayStats.loginCount).toBe(2);
    expect(adminLogs.body.todayStats.onDutyCount).toBe(2);
    expect(adminLogs.body.todayStats.endShiftCount).toBe(2);
    expect(
      adminLogs.body.items.some(
        (item: CxAgentActivityLog) =>
          item.agentUserId === 'usr_agent_1' &&
          item.eventType === 'end_shift' &&
          item.note === 'End shift otomatis saat logout',
      ),
    ).toBe(true);
    expect(
      adminLogs.body.items.some(
        (item: CxAgentActivityLog) =>
          item.agentUserId === 'usr_agent_2' && item.eventType === 'on_duty',
      ),
    ).toBe(true);
    expect(adminLogs.body.shifts).toHaveLength(2);
    expect(
      adminLogs.body.shifts.every(
        (s: { loginAt: string | null; onDutyAt: string | null; endShiftAt: string | null }) =>
          Boolean(s.loginAt && s.onDutyAt && s.endShiftAt),
      ),
    ).toBe(true);

    // Pure shift pairing calculates exact duration and open On-Duty sessions across agents
    const activeMap = new Map<string, boolean>([
      ['usr_agent_1', false],
      ['usr_agent_2', true],
    ]);
    const paired = buildCxShiftSessions(
      [
        {
          id: 'l1',
          agentUserId: 'usr_agent_1',
          agentName: 'Agent Satu',
          agentUsername: 'agent1',
          eventType: 'login',
          actorUserId: 'usr_agent_1',
          actorName: 'Agent Satu',
          note: null,
          createdAt: '2026-12-25T01:00:00.000Z', // 08:00 WIB
        },
        {
          id: 'l2',
          agentUserId: 'usr_agent_1',
          agentName: 'Agent Satu',
          agentUsername: 'agent1',
          eventType: 'on_duty',
          actorUserId: 'usr_agent_1',
          actorName: 'Agent Satu',
          note: 'Mulai On-Duty',
          createdAt: '2026-12-25T01:05:00.000Z', // 08:05 WIB
        },
        {
          id: 'l3',
          agentUserId: 'usr_agent_1',
          agentName: 'Agent Satu',
          agentUsername: 'agent1',
          eventType: 'end_shift',
          actorUserId: 'usr_agent_1',
          actorName: 'Agent Satu',
          note: 'Selesai',
          createdAt: '2026-12-25T03:20:00.000Z', // 10:20 WIB (2j 15m = 8100s)
        },
        {
          id: 'l4',
          agentUserId: 'usr_agent_2',
          agentName: 'Agent Dua',
          agentUsername: 'agent2',
          eventType: 'on_duty',
          actorUserId: 'usr_agent_2',
          actorName: 'Agent Dua',
          note: 'Shift Siang',
          createdAt: '2026-12-25T04:00:00.000Z', // 11:00 WIB
        },
      ],
      activeMap,
      Date.parse('2026-12-25T05:00:00.000Z'), // 12:00 WIB
    );

    expect(paired).toHaveLength(2);
    const activeShift = paired.find((s) => s.agentUserId === 'usr_agent_2')!;
    const endedShift = paired.find((s) => s.agentUserId === 'usr_agent_1')!;
    expect(activeShift.status).toBe('on_duty');
    expect(activeShift.isCurrentlyOnDuty).toBe(true);
    expect(activeShift.onDutyAt).toBe('2026-12-25T04:00:00.000Z');
    expect(activeShift.endShiftAt).toBeNull();
    expect(activeShift.durationSeconds).toBe(3600);

    expect(endedShift.status).toBe('ended');
    expect(endedShift.loginAt).toBe('2026-12-25T01:00:00.000Z');
    expect(endedShift.onDutyAt).toBe('2026-12-25T01:05:00.000Z');
    expect(endedShift.endShiftAt).toBe('2026-12-25T03:20:00.000Z');
    expect(endedShift.durationSeconds).toBe(8100);
  });

  it('purges previous-WIB-day eliminated & unassigned tickets while keeping distributed tickets intact', async () => {
    // 25 Des 2026 05:20:15 WIB -> cutoff 25 Des 2026 00:00:00 WIB = 2026-12-24T17:00:00.000Z
    const nowWib = new Date('2026-12-25T05:20:15+07:00');
    const cutoff = getJakartaDayCutoffIso(nowWib);
    expect(cutoff).toBe('2026-12-24T17:00:00.000Z');

    interface MockBatchRow {
      id: string;
      created_at: string;
      total_rows: number;
      eligible_count: number;
      eliminated_count: number;
      distributed_count: number;
      updated_at: string;
    }
    interface MockTicketRow {
      id: string;
      batch_id: string;
      is_eliminated: number;
      distribution_status: 'unassigned' | 'assigned';
      updated_at: string;
    }

    const dbBatches: MockBatchRow[] = [
      {
        // Uploaded yesterday 24 Des 12:25 WIB
        id: 'batch_yesterday_mixed',
        created_at: new Date('2026-12-24T12:25:14+07:00').toISOString(),
        total_rows: 5,
        eligible_count: 4,
        eliminated_count: 1,
        distributed_count: 2,
        updated_at: '2026-12-24T05:25:14.000Z',
      },
      {
        // Uploaded yesterday 24 Des 23:55 WIB with 0 distributed tickets
        id: 'batch_yesterday_empty',
        created_at: new Date('2026-12-24T23:55:00+07:00').toISOString(),
        total_rows: 2,
        eligible_count: 1,
        eliminated_count: 1,
        distributed_count: 0,
        updated_at: '2026-12-24T16:55:00.000Z',
      },
      {
        // Uploaded today 25 Des 00:05 WIB -> must stay untouched
        id: 'batch_today',
        created_at: new Date('2026-12-25T00:05:00+07:00').toISOString(),
        total_rows: 3,
        eligible_count: 2,
        eliminated_count: 1,
        distributed_count: 1,
        updated_at: '2026-12-24T17:05:00.000Z',
      },
    ];

    let dbTickets: MockTicketRow[] = [
      { id: 't_ym_elim', batch_id: 'batch_yesterday_mixed', is_eliminated: 1, distribution_status: 'unassigned', updated_at: '2026-12-24T05:25:14.000Z' },
      { id: 't_ym_pool', batch_id: 'batch_yesterday_mixed', is_eliminated: 0, distribution_status: 'unassigned', updated_at: '2026-12-24T05:25:14.000Z' },
      { id: 't_ym_requeued_today', batch_id: 'batch_yesterday_mixed', is_eliminated: 0, distribution_status: 'unassigned', updated_at: '2026-12-24T17:30:00.000Z' },
      { id: 't_ym_dist_1', batch_id: 'batch_yesterday_mixed', is_eliminated: 0, distribution_status: 'assigned', updated_at: '2026-12-24T05:25:14.000Z' },
      { id: 't_ym_dist_2', batch_id: 'batch_yesterday_mixed', is_eliminated: 0, distribution_status: 'assigned', updated_at: '2026-12-24T05:25:14.000Z' },
      { id: 't_ye_elim', batch_id: 'batch_yesterday_empty', is_eliminated: 1, distribution_status: 'unassigned', updated_at: '2026-12-24T16:55:00.000Z' },
      { id: 't_ye_pool', batch_id: 'batch_yesterday_empty', is_eliminated: 0, distribution_status: 'unassigned', updated_at: '2026-12-24T16:55:00.000Z' },
      { id: 't_td_elim', batch_id: 'batch_today', is_eliminated: 1, distribution_status: 'unassigned', updated_at: '2026-12-24T17:05:00.000Z' },
      { id: 't_td_pool', batch_id: 'batch_today', is_eliminated: 0, distribution_status: 'unassigned', updated_at: '2026-12-24T17:05:00.000Z' },
      { id: 't_td_dist', batch_id: 'batch_today', is_eliminated: 0, distribution_status: 'assigned', updated_at: '2026-12-24T17:05:00.000Z' },
    ];

    const runQuery = async (sql: string, params: unknown[] = []): Promise<[unknown, unknown[]]> => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT id FROM cx_batches WHERE created_at < ?')) {
        const cut = String(params[0]);
        const hits = dbBatches
          .filter(
            (b) =>
              b.created_at < cut &&
              (b.eliminated_count > 0 ||
                b.eligible_count !== b.distributed_count ||
                b.total_rows !== b.distributed_count ||
                b.distributed_count === 0),
          )
          .map((b) => ({ id: b.id }));
        return [hits, []];
      }
      if (normalized.startsWith('SELECT id, created_at FROM cx_batches WHERE id = ? LIMIT 1 FOR UPDATE')) {
        const found = dbBatches.find((b) => b.id === String(params[0]));
        return [found ? [{ id: found.id, created_at: found.created_at }] : [], []];
      }
      if (normalized.startsWith('DELETE FROM cx_tickets WHERE batch_id = ?')) {
        const batchId = String(params[0]);
        const cut = String(params[1]);
        const before = dbTickets.length;
        dbTickets = dbTickets.filter(
          (t) =>
            !(
              t.batch_id === batchId &&
              (t.is_eliminated === 1 || (t.distribution_status !== 'assigned' && t.updated_at < cut))
            ),
        );
        return [{ affectedRows: before - dbTickets.length }, []];
      }
      if (normalized.startsWith('SELECT COUNT(*) AS surviving_cnt')) {
        const batchId = String(params[0]);
        const surviving = dbTickets.filter((t) => t.batch_id === batchId && t.is_eliminated === 0);
        const assignedCnt = surviving.filter((t) => t.distribution_status === 'assigned').length;
        return [[{ surviving_cnt: surviving.length, assigned_cnt: assignedCnt }], []];
      }
      if (normalized.startsWith('DELETE FROM cx_batches WHERE id = ?')) {
        const batchId = String(params[0]);
        const idx = dbBatches.findIndex((b) => b.id === batchId);
        if (idx >= 0) dbBatches.splice(idx, 1);
        return [{ affectedRows: idx >= 0 ? 1 : 0 }, []];
      }
      if (normalized.startsWith('UPDATE cx_batches SET total_rows = ?')) {
        const [tot, elig, dist, updAt, batchId] = params;
        const target = dbBatches.find((b) => b.id === String(batchId));
        if (target) {
          target.total_rows = Number(tot);
          target.eligible_count = Number(elig);
          target.eliminated_count = 0;
          target.distributed_count = Number(dist);
          target.updated_at = String(updAt);
        }
        return [{ affectedRows: target ? 1 : 0 }, []];
      }
      throw new Error(`Unexpected SQL in test mock: ${normalized}`);
    };

    const fakeConn = {
      beginTransaction: async () => undefined,
      commit: async () => undefined,
      rollback: async () => undefined,
      release: () => undefined,
      query: runQuery,
    } as unknown as PoolConnection;

    const fakePool = {
      query: runQuery,
      getConnection: async () => fakeConn,
    } as unknown as Pool;

    const repo = new CxRepository(fakePool);
    const result = await repo.cleanupExpiredBatches(nowWib);

    expect(result.purgedTicketsCount).toBe(4); // 2 from mixed + 2 from empty yesterday
    expect(result.deletedBatchesCount).toBe(1); // empty yesterday batch removed
    expect(result.cleanedBatchIds).toEqual(['batch_yesterday_mixed', 'batch_yesterday_empty']);

    // Distributed tickets & today's queued tickets from yesterday remain; today's batch remains untouched
    expect(dbTickets.map((t) => t.id)).toEqual([
      't_ym_requeued_today',
      't_ym_dist_1',
      't_ym_dist_2',
      't_td_elim',
      't_td_pool',
      't_td_dist',
    ]);
    expect(dbBatches.map((b) => b.id)).toEqual(['batch_yesterday_mixed', 'batch_today']);
    expect(dbBatches[0]).toMatchObject({
      total_rows: 3,
      eligible_count: 3,
      eliminated_count: 0,
      distributed_count: 2,
    });

    // Running cleanup a second time on the same day keeps yesterday-mixed untouched on tickets
    const secondRun = await repo.cleanupExpiredBatches(nowWib);
    expect(secondRun.purgedTicketsCount).toBe(0);
    expect(secondRun.deletedBatchesCount).toBe(0);
  });

  it('allows Team Leader CX to upload, activate Off-Duty agents, distribute, monitor dashboard/logs, edit & export results without personal Ready lock', async () => {
    const { app } = createCxTestEnv();

    const tlLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    expect(tlLogin.status).toBe(200);
    expect(tlLogin.body.user.role).toBe('team_leader');
    const tlToken = tlLogin.body.token as string;

    // 1. Upload & create batch without needing personal On-Duty toggle
    const workbookBuf = await buildSampleXlsxBuffer();
    const createBatchRes = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Tarikan Pagi TL')
      .attach('file', workbookBuf, 'tarikan_tl.xlsx');
    expect(createBatchRes.status).toBe(201);
    const batchId = createBatchRes.body.batch.id as string;

    // 2. Activate Off-Duty agent1 so agent can work, and verify audit log records Team Leader CX
    const setDutyRes = await request(app)
      .patch('/api/cx/agents/usr_agent_1/duty')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ isOnDuty: true });
    expect(setDutyRes.status).toBe(200);
    expect(setDutyRes.body.user.isOnDuty).toBe(true);

    const logsRes = await request(app)
      .get('/api/cx/agent-logs')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(logsRes.status).toBe(200);
    expect(
      logsRes.body.items.some(
        (item: CxAgentActivityLog) =>
          item.agentUserId === 'usr_agent_1' &&
          item.eventType === 'on_duty' &&
          item.note === 'On-Duty diaktifkan oleh Team Leader CX',
      ),
    ).toBe(true);

    // 3. Distribute to activated agent & monitor dashboard (team_leader excluded from Agent workload list)
    const distRes = await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin', agentIds: ['usr_agent_1'] });
    expect(distRes.status).toBe(200);
    expect(distRes.body.assignedCount).toBeGreaterThan(0);

    const dashRes = await request(app)
      .get('/api/cx/dashboard')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.summary.totalDistributed).toBe(distRes.body.assignedCount);
    expect(
      dashRes.body.summary.agents.some((a: { id: string }) => a.id === 'usr_tl_1'),
    ).toBe(false);

    // 4. Fetch assigned ticket, submit/update survey via TL authority, and export Excel report
    const ticketsRes = await request(app)
      .get(`/api/cx/tickets?batchId=${batchId}&scope=assigned`)
      .set('Authorization', `Bearer ${tlToken}`);
    expect(ticketsRes.status).toBe(200);
    const firstTicketId = ticketsRes.body.items[0].id as string;

    const editRes = await request(app)
      .patch(`/api/cx/tickets/${firstTicketId}/form`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        agentNotes: 'Diverifikasi Team Leader CX',
      });
    expect(editRes.status).toBe(200);

    const exportRes = await request(app)
      .get('/api/cx/results/export?format=csv')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.text).toContain('Diverifikasi Team Leader CX');
  });

  it('enforces per-SBU sampling (namasbu), customizable SBU targets, and MyICON+ / Callback dashboard rules', async () => {
    const { app } = createCxTestEnv();

    const tlRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    const tlToken = tlRes.body.token as string;

    const agent1Res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    const agent1Token = agent1Res.body.token as string;

    // Agent cannot overwrite SBU target config; Team Leader CX can inspect defaults & customize
    const agentPutBlocked = await request(app)
      .put('/api/cx/sbu-targets')
      .set('Authorization', `Bearer ${agent1Token}`)
      .send(buildDefaultSbuTargetConfig());
    expect(agentPutBlocked.status).toBe(403);

    const getTargetsRes = await request(app)
      .get('/api/cx/sbu-targets')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(getTargetsRes.status).toBe(200);
    expect(getTargetsRes.body.config.myIconBaselineConnected).toBe(0);
    expect(getTargetsRes.body.config.rows).toHaveLength(10);

    // Customize Bali & Nusa Tenggara baseline + baseline MyICON+ slightly then restore default
    const customCfg = buildDefaultSbuTargetConfig();
    customCfg.myIconBaselineConnected = 2200;
    const putTargetsRes = await request(app)
      .put('/api/cx/sbu-targets')
      .set('Authorization', `Bearer ${tlToken}`)
      .send(customCfg);
    expect(putTargetsRes.status).toBe(200);
    expect(putTargetsRes.body.config.myIconBaselineConnected).toBe(2200);

    // Build combined Excel rows exceeding Bali quota (16) and Jakarta quota (25) using real `namasbu` labels
    const installLines = ['idpermohonanproduk\tidpermohonan\tnama\ttipemutasi\tnamasbu\ttanggaldisposisipersonil'];
    for (let i = 1; i <= 30; i += 1) {
      installLines.push(`PA-${i}\tA-JKT-${i}\tPelanggan Akt ${i}\tAKTIVASI\tJAKARTA & BANTEN\t2026-12-29 10:00:00`);
    }
    installLines.push('PA-REL\tA-REL-1\tSkip Relokasi\tRELOKASI\tJAKARTA & BANTEN\t2026-12-29 10:00:00');
    const installBuf = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(installLines.join('\n'), 'utf16le'),
    ]);

    const retailLines = ['idTiket\tidPelanggan\tnamaPelanggan\tnamaPelapor\tnamaKelompok\tnamasbu\twaktuLapor'];
    for (let i = 1; i <= 25; i += 1) {
      retailLines.push(`RPH-${i}\t1200${i}\tPelanggan Bali ${i}\tPelanggan\tGANGGUAN\tBALI & NUSA TENGGARA\t2026-12-29 09:00`);
    }
    retailLines.push('RPH-SBU\t12099\tSkip SBU\tSBU JATENG\tGANGGUAN\tBALI & NUSA TENGGARA\t2026-12-29 09:00');
    const retailBuf = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from(retailLines.join('\n'), 'utf16le'),
    ]);

    // Preview samples exact quotas: Jakarta Aktivasi = 25 (from 30), Bali Gangguan = 16 (from 25)
    const previewRes = await request(app)
      .post('/api/cx/upload/preview')
      .set('Authorization', `Bearer ${tlToken}`)
      .attach('files', installBuf, 'InstallationList_sbu.xls')
      .attach('files', retailBuf, 'ListTicketingRetail_sbu.xls');
    expect(previewRes.status).toBe(200);
    expect(previewRes.body.samplingSummary.enabled).toBe(true);
    expect(previewRes.body.samplingSummary.totals.gangguanSelected).toBe(16);
    expect(previewRes.body.samplingSummary.totals.aktivasiSelected).toBe(25);
    expect(previewRes.body.samplingSummary.totals.totalSelected).toBe(41);
    expect(previewRes.body.previewRows).toHaveLength(41);

    // Commit batch using exact previewed eliminationConfig (same seed -> same 41 rows)
    const batchRes = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'SBU Sampling Batch')
      .field('eliminationConfig', JSON.stringify(previewRes.body.suggestedEliminationConfig))
      .attach('files', installBuf, 'InstallationList_sbu.xls')
      .attach('files', retailBuf, 'ListTicketingRetail_sbu.xls');
    expect(batchRes.status).toBe(201);
    expect(batchRes.body.batch.eligibleCount).toBe(41);
    const batchId = batchRes.body.batch.id as string;

    // Activate Agent 1 and distribute randomly
    await request(app)
      .patch('/api/cx/agents/usr_agent_1/duty')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ isOnDuty: true });
    const distRes = await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin', agentIds: ['usr_agent_1'] });
    expect(distRes.status).toBe(200);
    expect(distRes.body.assignedCount).toBe(41);

    const bucketRes = await request(app)
      .get(`/api/cx/tickets?batchId=${batchId}&scope=assigned&pageSize=100`)
      .set('Authorization', `Bearer ${agent1Token}`);
    const items = bucketRes.body.items as CxTicketRecord[];
    const gangTickets = items.filter((t) => (t.ticketNo ?? '').startsWith('RPH-'));
    const aktTickets = items.filter((t) => (t.ticketNo ?? '').startsWith('A-JKT-'));
    expect(gangTickets).toHaveLength(16);
    expect(aktTickets).toHaveLength(25);

    // 1. Gangguan Completed FULL final survey + MyICON Berhasil -> counts Call (+1), Success (+1), MyICON (+1)
    await request(app)
      .patch(`/api/cx/tickets/${gangTickets[0]!.id}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        formAnswers: {
          formVersion: 'gangguan_v1',
          sbu: 'Bali dan Nusa Tenggara',
          berhasilTerhubung: 'Ya',
          icrmSudahHubungkanMyIcon: 'Belum',
          statusHubungkanAkun: 'Berhasil',
          csatScore: 4,
          npsScore: 9,
          statusKelengkapan: 'Lengkap',
        },
      });

    // 2. Gangguan Callback (masih dalam form / terputus Cut Off) where MyICON+ was guided Berhasil -> counts Call (+1), MyICON (+1), NOT Success Call
    await request(app)
      .patch(`/api/cx/tickets/${gangTickets[1]!.id}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'belum_terkonfirmasi',
        callStatus: 'callback',
        formAnswers: {
          formVersion: 'gangguan_v1',
          sbu: 'Bali dan Nusa Tenggara',
          berhasilTerhubung: 'Ya',
          icrmSudahHubungkanMyIcon: 'Belum',
          statusHubungkanAkun: 'Berhasil',
          cutOffFromSection: 'sec_24',
          statusKelengkapan: 'Tidak lengkap',
        },
      });

    // 3. Gangguan Callback that FAILED later (disconnected) even with old statusHubungkanAkun='Berhasil' / puasMyIcon='Ya' -> EXCLUDED!
    await request(app)
      .patch(`/api/cx/tickets/${gangTickets[2]!.id}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tidak_diangkat',
        conformityStatus: 'belum_terkonfirmasi',
        callStatus: 'disconnected',
        formAnswers: {
          formVersion: 'gangguan_v1',
          sbu: 'Bali dan Nusa Tenggara',
          berhasilTerhubung: 'Tidak',
          puasMyIcon: 'Ya',
          statusHubungkanAkun: 'Berhasil',
          statusKelengkapan: 'Tidak lengkap',
        },
      });

    // 3b. Gangguan with existing MyICON+ account marked Puas='Ya' -> counts Call (+1), Success (+1), Puas (+1)
    await request(app)
      .patch(`/api/cx/tickets/${gangTickets[3]!.id}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        formAnswers: {
          formVersion: 'gangguan_v1',
          sbu: 'Bali dan Nusa Tenggara',
          berhasilTerhubung: 'Ya',
          icrmSudahHubungkanMyIcon: 'Sudah',
          puasMyIcon: 'Ya',
          csatScore: 4,
          npsScore: 9,
          statusKelengkapan: 'Lengkap',
        },
      });

    // 3c. Gangguan callback with existing MyICON+ account marked Puas='Tidak' -> counts Call (+1), Tidak Puas (+1)
    await request(app)
      .patch(`/api/cx/tickets/${gangTickets[4]!.id}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'belum_terkonfirmasi',
        callStatus: 'callback',
        formAnswers: {
          formVersion: 'gangguan_v1',
          sbu: 'Bali dan Nusa Tenggara',
          berhasilTerhubung: 'Ya',
          icrmSudahHubungkanMyIcon: 'Sudah',
          puasMyIcon: 'Tidak',
          statusKelengkapan: 'Tidak lengkap',
        },
      });

    // 4. Aktivasi Completed connected call that exited early ("Belum normal" / no CSAT & Tidak lengkap) -> counts Call (+1), NOT Success Call
    await request(app)
      .patch(`/api/cx/tickets/${aktTickets[0]!.id}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'new_activation',
        callOutcome: 'tersambung',
        conformityStatus: 'tidak_sesuai',
        discrepancyReason: 'Layanan belum bisa digunakan',
        callStatus: 'completed',
        formAnswers: {
          formVersion: 'aktivasi_v1',
          sbu: 'Jakarta dan Banten',
          berhasilTerhubung: 'Ya',
          layananBisaDigunakan: 'Tidak bisa',
          statusKelengkapan: 'Tidak lengkap',
        },
      });

    // 5. Aktivasi Completed FULL final survey -> counts Call (+1) AND Success Call (+1)
    await request(app)
      .patch(`/api/cx/tickets/${aktTickets[1]!.id}/form`)
      .set('Authorization', `Bearer ${agent1Token}`)
      .send({
        serviceType: 'new_activation',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        formAnswers: {
          formVersion: 'aktivasi_v1',
          sbu: 'Jakarta dan Banten',
          berhasilTerhubung: 'Ya',
          layananBisaDigunakan: 'Bisa',
          csatScore: 4,
          npsScore: 10,
          statusKelengkapan: 'Lengkap',
        },
      });

    const dashRes = await request(app)
      .get(`/api/cx/dashboard?batchId=${batchId}`)
      .set('Authorization', `Bearer ${tlToken}`);
    expect(dashRes.status).toBe(200);

    const { sbuReport, myIconTrend } = dashRes.body.summary;
    const baliGang = sbuReport.gangguan.rows.find((r: { sbu: string }) => r.sbu === 'Bali dan Nusa Tenggara');
    expect(baliGang.pencapaianCall).toBe(4); // gang[0], gang[1], gang[3], gang[4]; excludes gang[2] disconnected
    expect(baliGang.pencapaianSuccessCall).toBe(2); // gang[0] + gang[3]
    expect(baliGang.successCallPct).toBe(50);

    const jktAkt = sbuReport.aktivasi.rows.find((r: { sbu: string }) => r.sbu === 'Jakarta dan Banten');
    expect(jktAkt.pencapaianCall).toBe(2);
    expect(jktAkt.pencapaianSuccessCall).toBe(1);
    expect(jktAkt.successCallPct).toBe(50);

    expect(sbuReport.combined.totals.targetSampling).toBe(400);
    expect(sbuReport.combined.totals.targetSuccessCall).toBe(27);
    expect(sbuReport.combined.totals.pencapaianCall).toBe(6);
    expect(sbuReport.combined.totals.pencapaianSuccessCall).toBe(3);
    expect(sbuReport.combined.totals.successCallPct).toBe(50);

    // Red line (`dailyConnected` / `totalCallConnected`) = all connected calls (`6`),
    // while Blue bars (`cumulativeConnected` / `totalNewConnected`) = MyICON+ form links (`2`, incl. active callback, excl. disconnected)
    // and MyICON+ satisfaction series count `puasMyIcon='Ya'` (`1`) vs `Tidak` (`1`), excluding disconnected gang[2].
    expect(myIconTrend.baselineConnected).toBe(2200);
    expect(myIconTrend.totalCallConnected).toBe(6);
    expect(myIconTrend.totalNewConnected).toBe(2);
    expect(myIconTrend.totalSatisfied).toBe(1);
    expect(myIconTrend.totalUnsatisfied).toBe(1);
    expect(myIconTrend.currentAccumulation).toBe(2202);
    expect(myIconTrend.points.length).toBeGreaterThanOrEqual(7);
    const todayPoint = myIconTrend.points[myIconTrend.points.length - 1];
    expect(todayPoint.dailyConnected).toBe(6);
    expect(todayPoint.dailyMyIconAdded).toBe(2);
    expect(todayPoint.myIconSatisfied).toBe(1);
    expect(todayPoint.myIconUnsatisfied).toBe(1);
    expect(todayPoint.cumulativeConnected).toBe(2202);
  });

  it('auto-eliminates tickets already in an agent bucket or previously worked during preview, upload, and distribution', async () => {
    const { app } = createCxTestEnv();

    const tlLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    expect(tlLogin.status).toBe(200);
    const tlToken = tlLogin.body.token as string;

    const agLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    expect(agLogin.status).toBe(200);
    const agToken = agLogin.body.token as string;

    await request(app)
      .patch('/api/cx/agents/usr_agent_1/duty')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ isOnDuty: true });

    const makeWorkbook = async (ticketNos: string[]) => {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet('Tiket');
      ws.addRow(['No Tiket', 'Nama Customer', 'No HP', 'Kategori', 'Status']);
      ticketNos.forEach((no, idx) => {
        ws.addRow([no, `Pelanggan ${idx + 1}`, `081200001${idx}`, 'Gangguan', 'Open']);
      });
      return Buffer.from(await wb.xlsx.writeBuffer());
    };

    // 1. Batch 1: TKT-100 & TKT-200 distributed to agent1; mark TKT-100 worked (completed)
    const buf1 = await makeWorkbook(['TKT-100', 'TKT-200']);
    const batch1Res = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Batch 1')
      .attach('file', buf1, 'batch1.xlsx');
    expect(batch1Res.status).toBe(201);
    const batch1Id = batch1Res.body.batch.id as string;

    const dist1Res = await request(app)
      .post(`/api/cx/batches/${batch1Id}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin', agentIds: ['usr_agent_1'] });
    expect(dist1Res.status).toBe(200);
    expect(dist1Res.body.assignedCount).toBe(2);

    const bucketRes = await request(app)
      .get(`/api/cx/tickets?batchId=${batch1Id}&scope=bucket&assignedTo=me`)
      .set('Authorization', `Bearer ${agToken}`);
    expect(bucketRes.status).toBe(200);
    const tkt100 = (bucketRes.body.items as CxTicketRecord[]).find((t) => t.ticketNo === 'TKT-100');
    expect(tkt100).toBeTruthy();

    const submitRes = await request(app)
      .patch(`/api/cx/tickets/${tkt100!.id}/form`)
      .set('Authorization', `Bearer ${agToken}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
      });
    expect(submitRes.status).toBe(200);

    // 2. Preview & Upload Batch 2 containing worked TKT-100, bucketed TKT-200, and fresh TKT-300
    const buf2 = await makeWorkbook(['TKT-100', 'TKT-200', 'TKT-300']);
    const preview2Res = await request(app)
      .post('/api/cx/upload/preview')
      .set('Authorization', `Bearer ${tlToken}`)
      .attach('file', buf2, 'batch2.xlsx');
    expect(preview2Res.status).toBe(200);
    expect(preview2Res.body.suggestedEliminationSummary.autoEliminatedRedundantCount).toBe(2);
    expect(preview2Res.body.suggestedEliminationSummary.eligibleCount).toBe(1);
    expect(preview2Res.body.suggestedEliminationSummary.eliminatedCount).toBe(2);

    const batch2Res = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Batch 2')
      .attach('file', buf2, 'batch2.xlsx');
    expect(batch2Res.status).toBe(201);
    expect(batch2Res.body.batch.eligibleCount).toBe(1);
    expect(batch2Res.body.batch.eliminatedCount).toBe(2);

    const batch2ElimRes = await request(app)
      .get(`/api/cx/tickets?batchId=${batch2Res.body.batch.id}&scope=eliminated`)
      .set('Authorization', `Bearer ${tlToken}`);
    expect(batch2ElimRes.status).toBe(200);
    expect(batch2ElimRes.body.items).toHaveLength(2);
    expect(
      (batch2ElimRes.body.items as CxTicketRecord[]).every(
        (t) => t.eliminationReason === AUTO_REDUNDANT_ELIMINATION_REASON,
      ),
    ).toBe(true);

    // 3. Distribution-time anti-redundancy across pending batches and intra-pool duplicates
    const buf3 = await makeWorkbook(['TKT-400', 'TKT-500']);
    const buf4 = await makeWorkbook(['TKT-400', 'TKT-400', 'TKT-500', 'TKT-600']);
    const buf5 = await makeWorkbook(['TKT-600']);

    const b3Res = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Batch 3')
      .attach('file', buf3, 'batch3.xlsx');
    const b4Res = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Batch 4')
      .attach('file', buf4, 'batch4.xlsx');
    const b5Res = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Batch 5')
      .attach('file', buf5, 'batch5.xlsx');
    expect(b3Res.status).toBe(201);
    expect(b4Res.status).toBe(201);
    expect(b5Res.status).toBe(201);

    // Distribute Batch 3 first -> occupies TKT-400 & TKT-500
    const dist3Res = await request(app)
      .post(`/api/cx/batches/${b3Res.body.batch.id}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin', agentIds: ['usr_agent_1'] });
    expect(dist3Res.status).toBe(200);
    expect(dist3Res.body.assignedCount).toBe(2);

    // Distribute Batch 4 -> TKT-400 (x2) & TKT-500 auto-eliminated, only TKT-600 distributed
    const dist4Res = await request(app)
      .post(`/api/cx/batches/${b4Res.body.batch.id}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin', agentIds: ['usr_agent_1'] });
    expect(dist4Res.status).toBe(200);
    expect(dist4Res.body.assignedCount).toBe(1);
    expect(dist4Res.body.autoEliminatedCount).toBe(3);
    expect(dist4Res.body.batch.eligibleCount).toBe(1);
    expect(dist4Res.body.batch.eliminatedCount).toBe(3);
    expect(dist4Res.body.batch.distributedCount).toBe(1);

    // Distribute Batch 5 (only TKT-600, now occupied) -> 400 NO_ELIGIBLE_TICKETS and auto-eliminates it
    const dist5Res = await request(app)
      .post(`/api/cx/batches/${b5Res.body.batch.id}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin', agentIds: ['usr_agent_1'] });
    expect(dist5Res.status).toBe(400);
    expect(dist5Res.body.error.code).toBe('NO_ELIGIBLE_TICKETS');

    const b5BatchesRes = await request(app)
      .get('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`);
    const b5After = (b5BatchesRes.body.batches as CxBatchRecord[]).find(
      (b) => b.id === b5Res.body.batch.id,
    );
    expect(b5After?.eligibleCount).toBe(0);
    expect(b5After?.eliminatedCount).toBe(1);
  });

  it('allows deleting single/bulk bucket tickets with owner checks, updates batch totals, and frees deleted ticket numbers', async () => {
    const { app } = createCxTestEnv();

    const tlLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    const ag1Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    const ag2Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent2', password: 'agent123' });

    const tlToken = tlLogin.body.token as string;
    const ag1Token = ag1Login.body.token as string;
    const ag2Token = ag2Login.body.token as string;

    await request(app)
      .patch('/api/cx/agents/usr_agent_1/duty')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ isOnDuty: true });
    await request(app)
      .patch('/api/cx/agents/usr_agent_2/duty')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ isOnDuty: true });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tiket');
    ws.addRow(['No Tiket', 'Nama Customer', 'No HP', 'Kategori', 'Status']);
    ws.addRow(['TKT-DEL-1', 'Satu', '08111', 'Gangguan', 'Open']);
    ws.addRow(['TKT-DEL-2', 'Dua', '08222', 'Gangguan', 'Open']);
    ws.addRow(['TKT-DEL-3', 'Tiga', '08333', 'Gangguan', 'Open']);
    ws.addRow(['TKT-DEL-4', 'Empat', '08444', 'Gangguan', 'Open']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const batchRes = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Batch Delete Test')
      .attach('file', buf, 'delete_test.xlsx');
    expect(batchRes.status).toBe(201);
    const batchId = batchRes.body.batch.id as string;

    const distRes = await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({
        mode: 'per_agent_quota',
        agentIds: ['usr_agent_1', 'usr_agent_2'],
        perAgentQuotas: { usr_agent_1: 3, usr_agent_2: 1 },
      });
    expect(distRes.status).toBe(200);
    expect(distRes.body.assignedCount).toBe(4);

    const ag1Bucket = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${ag1Token}`);
    const ag2Bucket = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${ag2Token}`);
    const ag1Items = ag1Bucket.body.items as CxTicketRecord[];
    const ag2Items = ag2Bucket.body.items as CxTicketRecord[];
    expect(ag1Items).toHaveLength(3);
    expect(ag2Items).toHaveLength(1);

    // Agent 2 cannot delete Agent 1's ticket (single or mixed bulk)
    const forbidSingle = await request(app)
      .delete(`/api/cx/tickets/${ag1Items[0]!.id}`)
      .set('Authorization', `Bearer ${ag2Token}`);
    expect(forbidSingle.status).toBe(403);

    const forbidMixedBulk = await request(app)
      .post('/api/cx/tickets/bulk-delete')
      .set('Authorization', `Bearer ${ag2Token}`)
      .send({ ticketIds: [ag2Items[0]!.id, ag1Items[0]!.id] });
    expect(forbidMixedBulk.status).toBe(403);

    // Single delete by owner Agent 1 succeeds
    const deletedTicketNo = ag1Items[0]!.ticketNo!;
    const delSingleRes = await request(app)
      .delete(`/api/cx/tickets/${ag1Items[0]!.id}`)
      .set('Authorization', `Bearer ${ag1Token}`);
    expect(delSingleRes.status).toBe(200);
    expect(delSingleRes.body.deletedCount).toBe(1);

    // Bulk delete remaining 2 tickets by owner Agent 1 succeeds
    const delBulkRes = await request(app)
      .post('/api/cx/tickets/bulk-delete')
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({ ticketIds: [ag1Items[1]!.id, ag1Items[2]!.id] });
    expect(delBulkRes.status).toBe(200);
    expect(delBulkRes.body.deletedCount).toBe(2);

    // Deleted ticket number can now be re-uploaded without redundancy elimination
    const reupWb = new ExcelJS.Workbook();
    const reupWs = reupWb.addWorksheet('Tiket');
    reupWs.addRow(['No Tiket', 'Nama Customer', 'No HP', 'Kategori', 'Status']);
    reupWs.addRow([deletedTicketNo, 'Satu Lagi', '08111', 'Gangguan', 'Open']);
    reupWs.addRow([ag2Items[0]!.ticketNo!, 'Masih Di Agent 2', '08444', 'Gangguan', 'Open']);
    const reupBuf = Buffer.from(await reupWb.xlsx.writeBuffer());

    const rePreviewRes = await request(app)
      .post('/api/cx/upload/preview')
      .set('Authorization', `Bearer ${tlToken}`)
      .attach('file', reupBuf, 'reupload.xlsx');
    expect(rePreviewRes.status).toBe(200);
    expect(rePreviewRes.body.suggestedEliminationSummary.autoEliminatedRedundantCount).toBe(1);
    expect(rePreviewRes.body.suggestedEliminationSummary.eligibleCount).toBe(1);

    // Team Leader CX can delete Agent 2's ticket even as supervisor, leaving 0 distributed tickets
    const tlDelRes = await request(app)
      .delete(`/api/cx/tickets/${ag2Items[0]!.id}`)
      .set('Authorization', `Bearer ${tlToken}`);
    expect(tlDelRes.status).toBe(200);

    const batchesAfter = await request(app)
      .get('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`);
    const batchAfter = (batchesAfter.body.batches as CxBatchRecord[]).find((b) => b.id === batchId);
    expect(batchAfter?.totalRows).toBe(0);
    expect(batchAfter?.eligibleCount).toBe(0);
    expect(batchAfter?.distributedCount).toBe(0);
  });

  it('generates flexible Off-Duty shift report even after agent ends shift, persists TL template defaults, and exports Excel workbook', async () => {
    const { app } = createCxTestEnv();

    const tlLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    const ag1Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    const ag2Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent2', password: 'agent123' });

    const tlToken = tlLogin.body.token as string;
    const ag1Token = ag1Login.body.token as string;
    const ag2Token = ag2Login.body.token as string;

    // Both Agent 1 and Agent 2 go On-Duty today
    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({ isOnDuty: true });
    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${ag2Token}`)
      .send({ isOnDuty: true });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Tiket');
    ws.addRow(['No Tiket', 'Nama Customer', 'No HP', 'Kategori', 'Status']);
    ws.addRow(['A-RPT-1', 'Akt Satu', '08111', 'New Activation', 'CLOSE WON']);
    ws.addRow(['G-RPT-1', 'Ggn Satu', '08222', 'Gangguan', 'Open']);
    ws.addRow(['G-RPT-2', 'Ggn Dua', '08333', 'Gangguan', 'Open']);
    const buf = Buffer.from(await wb.xlsx.writeBuffer());

    const batchRes = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Shift Report Batch')
      .attach('file', buf, 'shift_report.xlsx');
    expect(batchRes.status).toBe(201);
    const batchId = batchRes.body.batch.id as string;

    await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({
        mode: 'per_agent_quota',
        agentIds: ['usr_agent_1', 'usr_agent_2'],
        perAgentQuotas: { usr_agent_1: 2, usr_agent_2: 1 },
      });

    const ag1Bucket = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${ag1Token}`);
    const ag2Bucket = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${ag2Token}`);

    const ag1Items = ag1Bucket.body.items as CxTicketRecord[];
    const ag2Items = ag2Bucket.body.items as CxTicketRecord[];

    const submitComplete = (token: string, ticket: CxTicketRecord, extra?: Partial<CxGangguanFormAnswers>) => {
      const isAkt = (ticket.ticketNo ?? '').startsWith('A-');
      return request(app)
        .patch(`/api/cx/tickets/${ticket.id}/form`)
        .set('Authorization', `Bearer ${token}`)
        .send({
          serviceType: isAkt ? 'new_activation' : 'keluhan',
          callOutcome: 'tersambung',
          conformityStatus: 'sesuai',
          callStatus: 'completed',
          formAnswers: {
            formVersion: isAkt ? 'aktivasi_v1' : 'gangguan_v1',
            berhasilTerhubung: 'Ya',
            csatScore: 4,
            npsScore: 10,
            statusKelengkapan: 'Lengkap',
            ...extra,
          },
        });
    };

    for (const item of ag1Items) {
      await submitComplete(ag1Token, item, {
        statusHubungkanAkun: 'Berhasil',
        puasMyIcon: 'Ya',
      });
    }
    for (const item of ag2Items) {
      await submitComplete(ag2Token, item, {
        puasMyIcon: 'Tidak',
      });
    }

    // Agent 1 goes Off-Duty (End Shift)
    const offRes = await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({ isOnDuty: false });
    expect(offRes.status).toBe(200);
    expect(offRes.body.user.isOnDuty).toBe(false);

    // Off-Duty Agent 1 can still access Team & Personal shift report + defaults
    const teamReportRes = await request(app)
      .get('/api/cx/shift-report?scope=team&trendDays=7')
      .set('Authorization', `Bearer ${ag1Token}`);
    expect(teamReportRes.status).toBe(200);
    const teamReport = teamReportRes.body.report;
    expect(teamReport.existingSurvey.aktivasiSuccess).toBe(1);
    expect(teamReport.existingSurvey.aktivasiRespondensi).toBe(1);
    expect(teamReport.existingSurvey.gangguanSuccess).toBe(2);
    expect(teamReport.existingSurvey.gangguanRespondensi).toBe(2);
    expect(teamReport.existingSurvey.totalSuccess).toBe(3);
    expect(teamReport.existingSurvey.totalRespondensi).toBe(3);
    expect(teamReport.officerCount).toBe(2);
    expect(teamReport.dailyPoints).toHaveLength(7);
    const todayPoint = teamReport.dailyPoints[6];
    expect(todayPoint.myIconLinkedCount).toBe(2);
    expect(todayPoint.connectedCallCount).toBe(3);
    expect(todayPoint.myIconSatisfiedCount).toBe(2);
    expect(todayPoint.myIconUnsatisfiedCount).toBe(1);

    const agentReportRes = await request(app)
      .get('/api/cx/shift-report?scope=agent&agentId=usr_agent_2')
      .set('Authorization', `Bearer ${ag1Token}`);
    expect(agentReportRes.status).toBe(200);
    // Agent cannot spy on Agent 2 -> forced to own user ID
    expect(agentReportRes.body.report.agentId).toBe('usr_agent_1');
    expect(agentReportRes.body.report.existingSurvey.totalSuccess).toBe(2);

    // Only Team Leader CX / Admin can update global default template settings
    const forbidUpdate = await request(app)
      .put('/api/cx/report-template')
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({ teamLabel: 'Illegal' });
    expect(forbidUpdate.status).toBe(403);

    const tlUpdate = await request(app)
      .put('/api/cx/report-template')
      .set('Authorization', `Bearer ${tlToken}`)
      .send({
        teamLabel: 'Tim CX Nusantara',
        voipSinceDateLabel: '13 November 2024',
        voipCumulativeSuccess: 7843,
        voipCumulativeTotal: 46167,
        trendDays: 5,
        defaultNotes: ['Pencapaian tidak maksimal karena adanya perbantuan inbound'],
      });
    expect(tlUpdate.status).toBe(200);
    expect(tlUpdate.body.config.teamLabel).toBe('Tim CX Nusantara');
    expect(tlUpdate.body.config.voipCumulativeSuccess).toBe(7843);

    // Export .xlsx workbook with formula-neutralized custom note
    const exportRes = await request(app)
      .post('/api/cx/shift-report/export')
      .set('Authorization', `Bearer ${ag1Token}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .send({
        reportDateLabel: teamReport.reportDateLabel,
        trendStartLabel: teamReport.dailyPoints[0].label,
        trendEndLabel: teamReport.dailyPoints[6].label,
        scopeLabel: 'Tim CX (Gabungan)',
        teamLabel: 'Tim CX Nusantara',
        officerCount: 2,
        existingSurvey: teamReport.existingSurvey,
        voip: {
          enabled: true,
          dailySuccess: 0,
          dailyTotal: 0,
          sinceDateLabel: '13 November 2024',
          cumulativeSuccess: 7843,
          cumulativeTotal: 46167,
        },
        includeMyIconLinkage: true,
        includeMyIconSatisfaction: true,
        includeVoipDaily: false,
        myIconContactedSource: 'connected_calls',
        dailyRows: teamReport.dailyPoints.map((pt: { label: string; myIconLinkedCount: number; connectedCallCount: number; myIconSatisfiedCount: number; myIconUnsatisfiedCount: number }) => ({
          label: pt.label,
          myIconLinkedCount: pt.myIconLinkedCount,
          contactedCount: pt.connectedCallCount,
          myIconSatisfiedCount: pt.myIconSatisfiedCount,
          myIconUnsatisfiedCount: pt.myIconUnsatisfiedCount,
          voipSatisfiedCount: 0,
          voipUnsatisfiedCount: 0,
        })),
        notes: ['=INBOUND_NOTE'],
        renderedText: 'Ringkasan Off-Duty',
      });
    expect(exportRes.status).toBe(200);
    const outWb = new ExcelJS.Workbook();
    await outWb.xlsx.load(exportRes.body as unknown as ArrayBuffer);
    expect(outWb.worksheets.map((s) => s.name)).toEqual(['Laporan Off-Duty', 'Rekap Harian']);
    const sheetText = outWb.getWorksheet('Laporan Off-Duty')!.getSheetValues()
      .flat()
      .join(' | ');
    expect(sheetText).toContain("'=INBOUND_NOTE");
    expect(sheetText).toContain('Tim CX Nusantara');
  });

  it('supports standalone Call Ratting MyICON+ dan VoIP workflow, RBAC, Excel/CSV export, and feeds Dashboard CX & Shift Report', async () => {
    const { app } = createCxTestEnv();

    const ag1Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    const ag2Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent2', password: 'agent123' });
    const tlLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });

    const ag1Token = ag1Login.body.token as string;
    const ag2Token = ag2Login.body.token as string;
    const tlToken = tlLogin.body.token as string;

    // 1. Agent CX Off-Duty cannot access or create Rating MyICON+ & VoIP
    const blockedGet = await request(app)
      .get('/api/cx/myicon-voip-surveys')
      .set('Authorization', `Bearer ${ag1Token}`);
    expect(blockedGet.status).toBe(403);
    expect(blockedGet.body.error.code).toBe('AGENT_NOT_READY');

    // Ready both agents
    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({ isOnDuty: true });
    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${ag2Token}`)
      .send({ isOnDuty: true });

    // 2. Agent 1 submits a Puas MyICON+ & Puas VoIP survey (no upload needed)
    const create1 = await request(app)
      .post('/api/cx/myicon-voip-surveys')
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({
        customerName: 'Bapak Budi Rating',
        customerPhone: '08129999001',
        idPelanggan: 'PEL-MY-01',
        idPermohonan: 'PRM-MY-01',
        sbu: 'Jawa Tengah',
        callOutcome: 'tersambung',
        callStatus: 'completed',
        agentNotes: 'Pelanggan puas aplikasi & VoIP jernih',
        formAnswers: {
          formVersion: 'myicon_voip_v1',
          namaOnlineCso: 'Rina CX',
          namaPelanggan: 'Bapak Budi Rating',
          noTelepon: '08129999001',
          idPelanggan: 'PEL-MY-01',
          idPermohonan: 'PRM-MY-01',
          sbu: 'Jawa Tengah',
          berhasilTerhubung: 'Ya',
          greetingStatus: 'Benar',
          bersediaSurvei: 'Bersedia',
          kepuasanMyIcon: 'Puas',
          jenisSmartphone: 'Android',
          fiturBermanfaatMyIcon: 'Call Center (VoIP)',
          pernahGunakanVoip: 'Ya',
          frekuensiVoip: 'Setiap Hari',
          puasKualitasSuaraVoip: 'Ya',
          voipHematBiaya: 'Ya',
          kendalaVoip: 'Tidak',
          saranVoip: 'Pertahankan kualitas',
          statusKelengkapan: 'Lengkap',
          keteranganTambahan: 'Pelanggan puas aplikasi & VoIP jernih',
          tindakLanjutAdvanceSolver: ['Tidak perlu tindak lanjut Advance Solver'],
        },
      });
    expect(create1.status).toBe(201);
    expect(create1.body.survey.myIconSatisfaction).toBe('puas');
    expect(create1.body.survey.voipSatisfaction).toBe('puas');

    // 3. Agent 2 submits a Tidak Puas MyICON+ survey
    const create2 = await request(app)
      .post('/api/cx/myicon-voip-surveys')
      .set('Authorization', `Bearer ${ag2Token}`)
      .send({
        customerName: 'Ibu Sari Rating',
        customerPhone: '08129999002',
        idPelanggan: 'PEL-MY-02',
        idPermohonan: 'PRM-MY-02',
        sbu: 'Jawa Barat',
        callOutcome: 'tersambung',
        callStatus: 'completed',
        agentNotes: '=FORMULA_NOTE_TEST',
        formAnswers: {
          formVersion: 'myicon_voip_v1',
          namaOnlineCso: 'Sari CX',
          namaPelanggan: 'Ibu Sari Rating',
          noTelepon: '08129999002',
          idPelanggan: 'PEL-MY-02',
          idPermohonan: 'PRM-MY-02',
          sbu: 'Jawa Barat',
          berhasilTerhubung: 'Ya',
          greetingStatus: 'Benar',
          bersediaSurvei: 'Bersedia',
          kepuasanMyIcon: 'Tidak puas',
          kendalaMyIconTidakPuas: 'Ya',
          detailKendala: 'Aplikasi lambat saat cek tagihan',
          saranMyIcon: 'Percepat loading aplikasi',
          statusKelengkapan: 'Lengkap',
          keteranganTambahan: '=FORMULA_NOTE_TEST',
          tindakLanjutAdvanceSolver: ['Perlu tindak lanjut Advance Solver (Outbound call)'],
        },
      });
    expect(create2.status).toBe(201);
    expect(create2.body.survey.myIconSatisfaction).toBe('tidak_puas');

    // 4. Agent 1 sees ONLY own entry; Team Leader sees ALL entries & filters
    const ag1List = await request(app)
      .get('/api/cx/myicon-voip-surveys')
      .set('Authorization', `Bearer ${ag1Token}`);
    expect(ag1List.status).toBe(200);
    expect(ag1List.body.items).toHaveLength(1);
    expect(ag1List.body.items[0].idPermohonan).toBe('PRM-MY-01');

    const tlList = await request(app)
      .get('/api/cx/myicon-voip-surveys')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(tlList.status).toBe(200);
    expect(tlList.body.items).toHaveLength(2);
    expect(tlList.body.stats).toMatchObject({
      total: 2,
      connected: 2,
      puasMyIcon: 1,
      tidakPuasMyIcon: 1,
      voipUsed: 1,
      voipPuas: 1,
      voipTidakPuas: 0,
    });

    // 5. Dashboard CX MyICON+ charts include connected, Puas & Tidak Puas counts
    const dashRes = await request(app)
      .get('/api/cx/dashboard')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.summary.myIconTrend.totalCallConnected).toBe(2);
    expect(dashRes.body.summary.myIconTrend.totalSatisfied).toBe(1);
    expect(dashRes.body.summary.myIconTrend.totalUnsatisfied).toBe(1);
    expect(dashRes.body.summary.myIconTrend.voipTotalRespondensi).toBe(1);
    expect(dashRes.body.summary.myIconTrend.voipSatisfiedTotal).toBe(1);
    expect(dashRes.body.summary.myIconTrend.ratingSurveyTotal).toBe(2);

    // 6. Shift Report incorporates live VoIP stats
    const shiftRes = await request(app)
      .get('/api/cx/shift-report')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(shiftRes.status).toBe(200);
    expect(shiftRes.body.report.voipSurvey).toMatchObject({
      dailySuccess: 1,
      dailyTotal: 1,
      cumulativeSuccess: 1,
      cumulativeTotal: 1,
    });

    // 7. Export Excel & CSV neutralizes formulas & follows GForm headings
    const xlsxExportRes = await request(app)
      .get('/api/cx/myicon-voip-surveys/export?format=xlsx')
      .set('Authorization', `Bearer ${tlToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxExportRes.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxExportRes.body as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Rating MyICON+ & VoIP')!;
    expect(ws).toBeDefined();
    const headerValues = (ws.getRow(1).values as string[]).slice(1);
    expect(headerValues).toContain('Kepuasan aplikasi MyICON+');
    expect(headerValues).toContain('Tindak lanjut Advance Solver');
    const allCellsText = ws.getSheetValues().flat().join(' | ');
    expect(allCellsText).toContain("'=FORMULA_NOTE_TEST");

    const csvStr = buildMyIconVoipSurveyCsv(tlList.body.items);
    expect(csvStr).toContain("'=FORMULA_NOTE_TEST");
    const directWb = await buildMyIconVoipSurveyWorkbook(tlList.body.items);
    expect(directWb.byteLength).toBeGreaterThan(100);
  });

  it('uses updated Responder Salah question headings in Gangguan and Aktivasi Excel exports', async () => {
    const baseTicket: CxTicketRecord = {
      id: 'cxt_hdr_1',
      batchId: 'cxb_hdr_1',
      rowNumber: 1,
      cells: { col_0: 'List Ticketing Retail', col_1: 'TKT-H1', col_2: 'PEL-H1' },
      ticketNo: 'TKT-H1',
      customerName: 'Test Customer',
      customerPhone: '081111111',
      sourceCategory: 'Keluhan',
      sourceDate: null,
      isEliminated: false,
      eliminationReason: null,
      distributionStatus: 'assigned',
      assignedToUserId: 'usr_a',
      assignedToName: 'Agent A',
      assignedByUserId: 'usr_tl',
      assignedAt: '2027-01-01T00:00:00.000Z',
      callStatus: 'completed',
      serviceType: 'keluhan',
      callOutcome: 'tersambung',
      conformityStatus: 'sesuai',
      discrepancyReason: null,
      agentNotes: null,
      callbackAt: null,
      formAnswers: { formVersion: 'gangguan_v1', greetingStatus: 'Salah' },
      formSubmittedAt: '2027-01-01T00:00:00.000Z',
      formUpdatedAt: '2027-01-01T00:00:00.000Z',
      formUpdatedByUserId: 'usr_a',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    };

    const gBuf = await buildCxResultsWorkbook([baseTicket], [], { serviceType: 'keluhan' });
    const gWb = new ExcelJS.Workbook();
    await gWb.xlsx.load(gBuf as unknown as ArrayBuffer);
    const gHeaders = (gWb.getWorksheet('Survei Gangguan')!.getRow(1).values as string[]).slice(1);
    expect(gHeaders).toContain(
      'Apakah Bapak/Ibu mengetahui proses penanganan gangguan ICONNET di rumah sejak pelaporan dilakukan hingga selesai?',
    );

    const aTicket: CxTicketRecord = {
      ...baseTicket,
      id: 'cxt_hdr_2',
      sourceCategory: 'New Activation',
      serviceType: 'new_activation',
      formAnswers: { formVersion: 'aktivasi_v1', greetingStatus: 'Salah' },
    };
    const aBuf = await buildCxResultsWorkbook([aTicket], [], { serviceType: 'new_activation' });
    const aWb = new ExcelJS.Workbook();
    await aWb.xlsx.load(aBuf as unknown as ArrayBuffer);
    const aHeaders = (aWb.getWorksheet('Survei Aktivasi')!.getRow(1).values as string[]).slice(1);
    expect(aHeaders).toContain(
      'Apakah Bapak/Ibu mengetahui proses pemasangan ICONNET di rumah sejak pendaftaran hingga aktivasi?',
    );
  });

  it('computes nsCounts summary and filters/exports results by Tindak Lanjut Negative Solver choices', async () => {
    const { app } = createCxTestEnv();
    const tlLogin = await request(app)
      .post('/api/auth/login')
      .send({ username: 'tl_cx', password: 'tl123' });
    const tlToken = tlLogin.body.token as string;
    const ag1Login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'agent1', password: 'agent123' });
    const ag1Token = ag1Login.body.token as string;

    await request(app)
      .patch('/api/cx/duty')
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({ isOnDuty: true });

    const buf = await buildSampleXlsxBuffer();
    const createBatch = await request(app)
      .post('/api/cx/batches')
      .set('Authorization', `Bearer ${tlToken}`)
      .field('batchName', 'Batch NS Results')
      .field('eliminationConfig', JSON.stringify({ dedupeByKeys: ['col_0'], requiredNonEmptyKeys: ['col_2'], filterMode: 'eliminate_matching', filterRules: [] }))
      .attach('file', buf, 'tiket.xlsx');
    const batchId = createBatch.body.batch.id as string;

    await request(app)
      .post(`/api/cx/batches/${batchId}/distribute`)
      .set('Authorization', `Bearer ${tlToken}`)
      .send({ mode: 'round_robin' });

    const bucketRes = await request(app)
      .get('/api/cx/tickets?scope=bucket&assignedTo=me')
      .set('Authorization', `Bearer ${ag1Token}`);
    const tList = bucketRes.body.items as CxTicketRecord[];
    expect(tList.length).toBeGreaterThanOrEqual(3);

    await request(app)
      .patch(`/api/cx/tickets/${tList[0]!.id}/form`)
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        formAnswers: { tindakLanjutNs: ['Perlu tindak lanjut NS (Outbound call)'] },
      });
    await request(app)
      .patch(`/api/cx/tickets/${tList[1]!.id}/form`)
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        formAnswers: { tindakLanjutNs: ['Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)'] },
      });
    await request(app)
      .patch(`/api/cx/tickets/${tList[2]!.id}/form`)
      .set('Authorization', `Bearer ${ag1Token}`)
      .send({
        serviceType: 'keluhan',
        callOutcome: 'tersambung',
        conformityStatus: 'sesuai',
        callStatus: 'completed',
        formAnswers: { tindakLanjutNs: ['Tidak perlu tindak lanjut NS'] },
      });

    const allRes = await request(app)
      .get('/api/cx/tickets?scope=results')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(allRes.status).toBe(200);
    expect(allRes.body.nsCounts).toEqual({
      total: 3,
      outboundCall: 1,
      waMyIcon: 1,
      perluNs: 2,
      tidakPerlu: 1,
      belumDiisi: 0,
    });

    const outboundRes = await request(app)
      .get('/api/cx/tickets?scope=results&nsFollowup=outbound_call')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(outboundRes.status).toBe(200);
    expect(outboundRes.body.items).toHaveLength(1);
    expect(outboundRes.body.items[0].id).toBe(tList[0]!.id);
    // nsCounts remains scoped to non-NS filters so summary cards keep full counts
    expect(outboundRes.body.nsCounts.total).toBe(3);

    const waCsvRes = await request(app)
      .get('/api/cx/results/export?format=csv&nsFollowup=wa_myicon')
      .set('Authorization', `Bearer ${tlToken}`);
    expect(waCsvRes.status).toBe(200);
    expect(waCsvRes.text).toContain('WA- Tindak lanjut MyICON+');
    expect(waCsvRes.text).not.toContain('Tidak perlu tindak lanjut NS');
  });
});

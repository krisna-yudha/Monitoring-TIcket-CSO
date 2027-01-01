import type {
  CxAgentActivityLog,
  CxGangguanFormAnswers,
  CxMyIconContactedMetricSource,
  CxMyIconVoipSurveyRecord,
  CxShiftReportDailyPoint,
  CxShiftReportData,
  CxShiftReportScope,
  CxShiftReportTemplateConfig,
  CxTicketRecord,
  UserRecord,
} from '../types/domain.js';
import {
  formatShortIndoDateLabel,
  formatWibDateKey,
  inferTicketCategory,
  isConnectedCall,
  isSuccessFinalCall,
  shiftDateKey,
} from './cxDashboardAnalytics.js';

const INDO_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export const DEFAULT_CX_REPORT_TEMPLATE_CONFIG: CxShiftReportTemplateConfig = {
  teamLabel: 'Tim Customer Experience CC ICONNET',
  includeExistingSurvey: true,
  includeVoipSurvey: true,
  includeMyIconLinkage: true,
  includeMyIconSatisfaction: true,
  includeVoipDailySatisfaction: true,
  includeNotes: true,
  trendDays: 7,
  myIconContactedSource: 'connected_calls',
  voipSinceDateLabel: '13 November 2024',
  voipCumulativeSuccess: 0,
  voipCumulativeTotal: 0,
  defaultNotes: [],
};

export function formatIndoLongDate(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!m) return dateKey;
  const day = Number(m[3]);
  const monthIdx = Number(m[2]) - 1;
  const year = m[1];
  const monthName = INDO_MONTHS[monthIdx];
  if (!monthName) return dateKey;
  return `${day} ${monthName} ${year}`;
}

function clampInt(val: unknown, fallback: number, min: number, max: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function toBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

export function normalizeCxReportTemplateConfig(raw: unknown): CxShiftReportTemplateConfig {
  const def = DEFAULT_CX_REPORT_TEMPLATE_CONFIG;
  if (!raw || typeof raw !== 'object') {
    return { ...def, defaultNotes: [...def.defaultNotes] };
  }
  const obj = raw as Record<string, unknown>;
  const myIconContactedSource: CxMyIconContactedMetricSource =
    obj.myIconContactedSource === 'myicon_users' ? 'myicon_users' : 'connected_calls';
  const defaultNotes = Array.isArray(obj.defaultNotes)
    ? obj.defaultNotes
        .filter((v): v is string => typeof v === 'string')
        .map((v) => v.trim())
        .filter(Boolean)
        .slice(0, 12)
    : [...def.defaultNotes];

  return {
    teamLabel:
      typeof obj.teamLabel === 'string' && obj.teamLabel.trim()
        ? obj.teamLabel.trim().slice(0, 120)
        : def.teamLabel,
    includeExistingSurvey: toBool(obj.includeExistingSurvey, def.includeExistingSurvey),
    includeVoipSurvey: toBool(obj.includeVoipSurvey, def.includeVoipSurvey),
    includeMyIconLinkage: toBool(obj.includeMyIconLinkage, def.includeMyIconLinkage),
    includeMyIconSatisfaction: toBool(obj.includeMyIconSatisfaction, def.includeMyIconSatisfaction),
    includeVoipDailySatisfaction: toBool(
      obj.includeVoipDailySatisfaction,
      def.includeVoipDailySatisfaction,
    ),
    includeNotes: toBool(obj.includeNotes, def.includeNotes),
    trendDays: clampInt(obj.trendDays, def.trendDays, 1, 31),
    myIconContactedSource,
    voipSinceDateLabel:
      typeof obj.voipSinceDateLabel === 'string' && obj.voipSinceDateLabel.trim()
        ? obj.voipSinceDateLabel.trim().slice(0, 60)
        : def.voipSinceDateLabel,
    voipCumulativeSuccess: clampInt(obj.voipCumulativeSuccess, def.voipCumulativeSuccess, 0, 100_000_000),
    voipCumulativeTotal: clampInt(obj.voipCumulativeTotal, def.voipCumulativeTotal, 0, 100_000_000),
    defaultNotes,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined,
  };
}

function isDateKey(raw?: string | null): raw is string {
  return Boolean(raw && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()));
}

function hasMyIconUsageAnswer(ans?: Partial<CxGangguanFormAnswers> | null): boolean {
  if (!ans) return false;
  return (
    ans.penggunaanMyIcon === 'Sudah' ||
    ans.icrmSudahHubungkanMyIcon === 'Sudah' ||
    ans.statusHubungkanAkun === 'Berhasil' ||
    ans.puasMyIcon === 'Ya' ||
    ans.puasMyIcon === 'Tidak'
  );
}

export type ShiftReportTicketInput = Pick<
  CxTicketRecord,
  | 'batchId'
  | 'cells'
  | 'isEliminated'
  | 'distributionStatus'
  | 'assignedToUserId'
  | 'assignedAt'
  | 'callStatus'
  | 'serviceType'
  | 'callOutcome'
  | 'sourceCategory'
  | 'formAnswers'
  | 'formSubmittedAt'
  | 'formUpdatedAt'
  | 'updatedAt'
>;

export type ShiftReportMyIconVoipInput = Pick<
  CxMyIconVoipSurveyRecord,
  | 'agentUserId'
  | 'callStatus'
  | 'callOutcome'
  | 'myIconSatisfaction'
  | 'usedVoip'
  | 'voipSatisfaction'
  | 'statusKelengkapan'
  | 'formAnswers'
  | 'formSubmittedAt'
  | 'formUpdatedAt'
  | 'createdAt'
>;

export function computeCxShiftReportData(params: {
  tickets: ShiftReportTicketInput[];
  myIconVoipSurveys?: ShiftReportMyIconVoipInput[];
  agents: Array<Pick<UserRecord, 'id' | 'name' | 'isActive' | 'isOnDuty'>>;
  activityLogs: Array<Pick<CxAgentActivityLog, 'agentUserId' | 'agentName' | 'eventType' | 'createdAt'>>;
  templateConfig?: CxShiftReportTemplateConfig;
  reportDate?: string;
  trendDays?: number;
  dateFrom?: string;
  dateTo?: string;
  scope?: CxShiftReportScope;
  targetAgentId?: string | null;
  batchId?: string | null;
  now?: Date;
}): CxShiftReportData {
  const templateConfig = params.templateConfig ?? DEFAULT_CX_REPORT_TEMPLATE_CONFIG;
  const todayWib = formatWibDateKey(params.now ?? new Date()) ?? '2026-12-29';
  const reportDate = isDateKey(params.reportDate) ? params.reportDate.trim() : todayWib;
  const trendDays = clampInt(params.trendDays, templateConfig.trendDays, 1, 31);

  let trendEndDate = isDateKey(params.dateTo) ? params.dateTo.trim() : reportDate;
  let trendStartDate = isDateKey(params.dateFrom)
    ? params.dateFrom.trim()
    : shiftDateKey(trendEndDate, -(trendDays - 1));
  if (trendStartDate > trendEndDate) {
    trendStartDate = shiftDateKey(trendEndDate, -(trendDays - 1));
  }
  const maxSpanStart = shiftDateKey(trendEndDate, -30);
  if (trendStartDate < maxSpanStart) {
    trendStartDate = maxSpanStart;
  }

  const scope: CxShiftReportScope = params.scope === 'agent' ? 'agent' : 'team';
  const agentMap = new Map(params.agents.map((a) => [a.id, a]));
  const selectedAgent =
    scope === 'agent' && params.targetAgentId ? (agentMap.get(params.targetAgentId) ?? null) : null;

  let aktivasiSuccess = 0;
  let aktivasiRespondensi = 0;
  let gangguanSuccess = 0;
  let gangguanRespondensi = 0;

  const dailyBuckets = new Map<
    string,
    {
      myIconLinkedCount: number;
      connectedCallCount: number;
      myIconUserCount: number;
      myIconSatisfiedCount: number;
      myIconUnsatisfiedCount: number;
      voipSatisfiedCount: number;
      voipUnsatisfiedCount: number;
    }
  >();

  const ensureDay = (dateKey: string) => {
    let bucket = dailyBuckets.get(dateKey);
    if (!bucket) {
      bucket = {
        myIconLinkedCount: 0,
        connectedCallCount: 0,
        myIconUserCount: 0,
        myIconSatisfiedCount: 0,
        myIconUnsatisfiedCount: 0,
        voipSatisfiedCount: 0,
        voipUnsatisfiedCount: 0,
      };
      dailyBuckets.set(dateKey, bucket);
    }
    return bucket;
  };

  const ticketActiveAgentsOnDate = new Set<string>();

  for (const ticket of params.tickets) {
    if (ticket.isEliminated) continue;
    if (params.batchId && ticket.batchId !== params.batchId) continue;
    if (scope === 'agent' && params.targetAgentId && ticket.assignedToUserId !== params.targetAgentId) {
      continue;
    }
    if (ticket.distributionStatus !== 'assigned') continue;

    const activityTs = ticket.formUpdatedAt || ticket.formSubmittedAt || ticket.updatedAt;
    const workDateKey = activityTs ? formatWibDateKey(activityTs) : null;

    if (
      ticket.assignedToUserId &&
      ((workDateKey === reportDate && (ticket.formSubmittedAt || ticket.callStatus !== 'pending')) ||
        (ticket.assignedAt && formatWibDateKey(ticket.assignedAt) === reportDate))
    ) {
      ticketActiveAgentsOnDate.add(ticket.assignedToUserId);
    }

    if (ticket.callStatus !== 'disconnected' && ticket.formAnswers?.statusHubungkanAkun === 'Berhasil') {
      if (workDateKey) {
        ensureDay(workDateKey).myIconLinkedCount += 1;
      }
    }

    if (
      ticket.callStatus === 'pending' ||
      ticket.callStatus === 'disconnected' ||
      !isConnectedCall(ticket)
    ) {
      continue;
    }

    if (workDateKey) {
      const bucket = ensureDay(workDateKey);
      bucket.connectedCallCount += 1;
      if (hasMyIconUsageAnswer(ticket.formAnswers)) {
        bucket.myIconUserCount += 1;
      }
      if (ticket.formAnswers?.puasMyIcon === 'Ya') {
        bucket.myIconSatisfiedCount += 1;
      } else if (ticket.formAnswers?.puasMyIcon === 'Tidak') {
        bucket.myIconUnsatisfiedCount += 1;
      }
    }

    if (workDateKey === reportDate) {
      const cat = inferTicketCategory(ticket);
      const isSuccess = isSuccessFinalCall(ticket);
      if (cat === 'new_activation') {
        aktivasiRespondensi += 1;
        if (isSuccess) aktivasiSuccess += 1;
      } else {
        gangguanRespondensi += 1;
        if (isSuccess) gangguanSuccess += 1;
      }
    }
  }

  let voipDailySuccess = 0;
  let voipDailyTotal = 0;
  let voipCumulativeSuccess = 0;
  let voipCumulativeTotal = 0;

  for (const survey of params.myIconVoipSurveys ?? []) {
    if (scope === 'agent' && params.targetAgentId && survey.agentUserId !== params.targetAgentId) {
      continue;
    }
    const ts = survey.formUpdatedAt || survey.formSubmittedAt || survey.createdAt;
    const workDateKey = ts ? formatWibDateKey(ts) : null;
    if (workDateKey === reportDate && survey.agentUserId) {
      ticketActiveAgentsOnDate.add(survey.agentUserId);
    }

    const isConnectedSurvey =
      survey.callOutcome === 'tersambung' ||
      survey.formAnswers?.berhasilTerhubung === 'Ya';
    if (!isConnectedSurvey || survey.callStatus === 'pending' || survey.callStatus === 'disconnected') {
      continue;
    }

    if (workDateKey) {
      const b = ensureDay(workDateKey);
      b.connectedCallCount += 1;
      b.myIconUserCount += 1;
      if (survey.myIconSatisfaction === 'puas') {
        b.myIconSatisfiedCount += 1;
      } else if (survey.myIconSatisfaction === 'tidak_puas') {
        b.myIconUnsatisfiedCount += 1;
      }
      if (survey.voipSatisfaction === 'puas') {
        b.voipSatisfiedCount += 1;
      } else if (survey.voipSatisfaction === 'tidak_puas') {
        b.voipUnsatisfiedCount += 1;
      }
    }

    if (survey.usedVoip === 'ya') {
      voipCumulativeTotal += 1;
      const isVoipSuccess =
        survey.callStatus === 'completed' &&
        survey.statusKelengkapan === 'Lengkap' &&
        survey.voipSatisfaction !== null;
      if (isVoipSuccess) {
        voipCumulativeSuccess += 1;
      }
      if (workDateKey === reportDate) {
        voipDailyTotal += 1;
        if (isVoipSuccess) voipDailySuccess += 1;
      }
    }
  }

  // Resolve officer count for reportDate (logs on_duty/end_shift + active ticket workers, fallback ready agents for today)
  const officerSet = new Set<string>();
  const officerNameMap = new Map<string, string>();

  if (scope === 'agent' && params.targetAgentId) {
    officerSet.add(params.targetAgentId);
    if (selectedAgent) {
      officerNameMap.set(selectedAgent.id, selectedAgent.name);
    }
  } else {
    for (const log of params.activityLogs) {
      if (log.eventType !== 'on_duty' && log.eventType !== 'end_shift') continue;
      const logDate = formatWibDateKey(log.createdAt);
      if (logDate === reportDate && agentMap.has(log.agentUserId)) {
        officerSet.add(log.agentUserId);
        officerNameMap.set(log.agentUserId, log.agentName);
      }
    }
    for (const uid of ticketActiveAgentsOnDate) {
      if (agentMap.has(uid)) {
        officerSet.add(uid);
        officerNameMap.set(uid, agentMap.get(uid)!.name);
      }
    }
    if (officerSet.size === 0 && reportDate === todayWib) {
      for (const a of params.agents) {
        if (a.isActive && a.isOnDuty) {
          officerSet.add(a.id);
          officerNameMap.set(a.id, a.name);
        }
      }
    }
  }

  const dailyPoints: CxShiftReportDailyPoint[] = [];
  let cursor = trendStartDate;
  for (let guard = 0; guard < 35 && cursor <= trendEndDate; guard += 1) {
    const b = dailyBuckets.get(cursor);
    dailyPoints.push({
      dateKey: cursor,
      label: formatShortIndoDateLabel(cursor),
      myIconLinkedCount: b?.myIconLinkedCount ?? 0,
      connectedCallCount: b?.connectedCallCount ?? 0,
      myIconUserCount: b?.myIconUserCount ?? 0,
      myIconSatisfiedCount: b?.myIconSatisfiedCount ?? 0,
      myIconUnsatisfiedCount: b?.myIconUnsatisfiedCount ?? 0,
      voipSatisfiedCount: b?.voipSatisfiedCount ?? 0,
      voipUnsatisfiedCount: b?.voipUnsatisfiedCount ?? 0,
    });
    cursor = shiftDateKey(cursor, 1);
  }

  const officerNames = Array.from(officerNameMap.values()).sort((a, b) => a.localeCompare(b));

  return {
    reportDate,
    reportDateLabel: formatIndoLongDate(reportDate),
    trendStartDate,
    trendEndDate,
    scope,
    agentId: scope === 'agent' ? (params.targetAgentId ?? null) : null,
    agentName: scope === 'agent' ? (selectedAgent?.name ?? null) : null,
    batchId: params.batchId || null,
    existingSurvey: {
      aktivasiSuccess,
      aktivasiRespondensi,
      gangguanSuccess,
      gangguanRespondensi,
      totalSuccess: aktivasiSuccess + gangguanSuccess,
      totalRespondensi: aktivasiRespondensi + gangguanRespondensi,
    },
    voipSurvey: {
      dailySuccess: voipDailySuccess,
      dailyTotal: voipDailyTotal,
      cumulativeSuccess: voipCumulativeSuccess,
      cumulativeTotal: voipCumulativeTotal,
    },
    officerCount: officerSet.size,
    officerNames,
    dailyPoints,
    templateConfig,
  };
}

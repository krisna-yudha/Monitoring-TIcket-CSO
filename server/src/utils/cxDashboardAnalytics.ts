import type {
  CxDashboardSbuRow,
  CxDashboardSbuSection,
  CxGangguanFormAnswers,
  CxMyIconDailyPoint,
  CxMyIconTrendSummary,
  CxMyIconVoipSurveyRecord,
  CxSbuTargetConfig,
  CxServiceType,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../types/domain.js';
import {
  buildDefaultSbuTargetConfig,
  normalizeCxSbuName,
} from './cxSbuTargets.js';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function formatWibDateKey(isoOrDate: string | Date): string | null {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return null;
  const wib = new Date(d.getTime() + WIB_OFFSET_MS);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatShortIndoDateLabel(dateKey: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!m) return dateKey;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) + deltaDays * DAY_MS;
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  const mon = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mon}-${day}`;
}

export function inferTicketCategory(
  ticket: Pick<CxTicketRecord, 'serviceType' | 'sourceCategory' | 'cells'>,
): CxServiceType {
  if (ticket.serviceType === 'new_activation') return 'new_activation';
  if (ticket.serviceType === 'keluhan') return 'keluhan';
  const sourceLabel = (ticket.cells.col_0 ?? '').toLowerCase();
  if (/\b(installation|activation|aktivasi)\b/i.test(sourceLabel)) {
    return 'new_activation';
  }
  if (/\b(ticketing|tiket|keluhan|gangguan)\b/i.test(sourceLabel)) {
    return 'keluhan';
  }
  const cat = (ticket.sourceCategory ?? '').toLowerCase();
  if (/\b(new\s*activation|aktivasi|activation|psb|pasang\s*baru|instalasi)\b/i.test(cat)) {
    return 'new_activation';
  }
  return 'keluhan';
}

function resolveTicketSbu(
  ticket: Pick<CxTicketRecord, 'cells' | 'formAnswers'>,
  sbuColKeys: string[],
): string | null {
  const fromForm = normalizeCxSbuName(ticket.formAnswers?.sbu);
  if (fromForm) return fromForm;

  for (const key of sbuColKeys) {
    const raw = (ticket.cells[key] ?? '').trim();
    if (!raw || raw === '-') continue;
    const mapped = normalizeCxSbuName(raw);
    if (mapped) return mapped;
  }
  const fallbackCol8 = normalizeCxSbuName(ticket.cells.col_8);
  return fallbackCol8;
}

export function isConnectedCall(
  ticket: Pick<CxTicketRecord, 'callOutcome' | 'formAnswers'>,
): boolean {
  return (
    ticket.callOutcome === 'tersambung' ||
    ticket.formAnswers?.berhasilTerhubung === 'Ya'
  );
}

export function isSuccessFinalCall(
  ticket: Pick<CxTicketRecord, 'distributionStatus' | 'callStatus' | 'callOutcome' | 'formAnswers'>,
): boolean {
  if (ticket.distributionStatus !== 'assigned') return false;
  if (ticket.callStatus !== 'completed') return false;
  if (!isConnectedCall(ticket)) return false;
  const ans: Partial<CxGangguanFormAnswers> = ticket.formAnswers ?? {};
  if (ans.statusKelengkapan !== 'Lengkap') return false;
  if (ans.cutOffFromSection) return false;
  const csat = Number(ans.csatScore ?? 0);
  const nps = Number(ans.npsScore ?? 0);
  return Number.isFinite(csat) && csat >= 1 && Number.isFinite(nps) && nps >= 1;
}

function buildSbuSection(
  targetConfig: CxSbuTargetConfig,
  countsBySbu: Map<string, { call: number; success: number }>,
  mode: 'aktivasi' | 'gangguan' | 'combined',
): CxDashboardSbuSection {
  const totalHc = targetConfig.rows.reduce((sum, r) => sum + r.hcCount, 0);

  let totalSampling = 0;
  let totalTargetSuccess = 0;
  let totalCall = 0;
  let totalSuccess = 0;

  const rows: CxDashboardSbuRow[] = targetConfig.rows.map((cfg) => {
    const hcPct = totalHc > 0 ? Math.round((cfg.hcCount / totalHc) * 100) : 0;
    const targetSampling =
      mode === 'aktivasi'
        ? cfg.aktivasiTargetSampling
        : mode === 'gangguan'
          ? cfg.gangguanTargetSampling
          : cfg.aktivasiTargetSampling + cfg.gangguanTargetSampling;
    const targetSuccessCall =
      mode === 'aktivasi'
        ? cfg.aktivasiTargetSuccessCall
        : mode === 'gangguan'
          ? cfg.gangguanTargetSuccessCall
          : cfg.combinedTargetSuccessCall;

    const counts = countsBySbu.get(cfg.sbu) ?? { call: 0, success: 0 };
    const successCallPct =
      counts.call > 0 ? Math.round((counts.success / counts.call) * 100) : 0;

    totalSampling += targetSampling;
    totalTargetSuccess += targetSuccessCall;
    totalCall += counts.call;
    totalSuccess += counts.success;

    return {
      sbu: cfg.sbu,
      hcCount: cfg.hcCount,
      hcPct,
      targetSampling,
      pencapaianCall: counts.call,
      targetSuccessCall,
      pencapaianSuccessCall: counts.success,
      successCallPct,
    };
  });

  const totals: Omit<CxDashboardSbuRow, 'sbu'> = {
    hcCount: totalHc,
    hcPct: totalHc > 0 ? 100 : 0,
    targetSampling: totalSampling,
    pencapaianCall: totalCall,
    targetSuccessCall: totalTargetSuccess,
    pencapaianSuccessCall: totalSuccess,
    successCallPct: totalCall > 0 ? Math.round((totalSuccess / totalCall) * 100) : 0,
  };

  return {
    targetHarian: totalSampling,
    targetSuccessCall: totalTargetSuccess,
    totalHc,
    rows,
    totals,
  };
}

export type AnalyticsTicketInput = Pick<
  CxTicketRecord,
  | 'batchId'
  | 'cells'
  | 'isEliminated'
  | 'distributionStatus'
  | 'callStatus'
  | 'serviceType'
  | 'callOutcome'
  | 'sourceCategory'
  | 'formAnswers'
  | 'formSubmittedAt'
  | 'formUpdatedAt'
  | 'updatedAt'
>;

export type AnalyticsMyIconVoipInput = Pick<
  CxMyIconVoipSurveyRecord,
  | 'callStatus'
  | 'callOutcome'
  | 'myIconSatisfaction'
  | 'usedVoip'
  | 'voipSatisfaction'
  | 'formAnswers'
  | 'formSubmittedAt'
  | 'formUpdatedAt'
  | 'createdAt'
>;

export function computeCxSbuAndMyIconAnalytics(params: {
  tickets: AnalyticsTicketInput[];
  myIconVoipSurveys?: AnalyticsMyIconVoipInput[];
  columnsByBatchId: Map<string, SpreadsheetColumn[]>;
  targetConfig?: CxSbuTargetConfig;
  dateFrom?: string;
  dateTo?: string;
}): {
  sbuTargets: CxSbuTargetConfig;
  sbuReport: {
    aktivasi: CxDashboardSbuSection;
    gangguan: CxDashboardSbuSection;
    combined: CxDashboardSbuSection;
  };
  myIconTrend: CxMyIconTrendSummary;
} {
  const targetConfig = params.targetConfig ?? buildDefaultSbuTargetConfig();

  // Pre-compute candidate `namasbu`/`sbu` cell keys per batch
  const sbuKeysByBatch = new Map<string, string[]>();
  for (const [batchId, cols] of params.columnsByBatchId.entries()) {
    const keys: string[] = [];
    for (const c of cols) {
      const norm = c.label.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (norm === 'namasbu' || norm === 'sbu') {
        keys.push(c.key);
      }
    }
    sbuKeysByBatch.set(batchId, keys);
  }

  const aktCounts = new Map<string, { call: number; success: number }>();
  const gangCounts = new Map<string, { call: number; success: number }>();
  const combinedCounts = new Map<string, { call: number; success: number }>();

  const bump = (map: Map<string, { call: number; success: number }>, sbu: string, isSuccess: boolean) => {
    const prev = map.get(sbu) ?? { call: 0, success: 0 };
    prev.call += 1;
    if (isSuccess) prev.success += 1;
    map.set(sbu, prev);
  };

  const myIconByDate = new Map<string, number>();
  const callConnectedByDate = new Map<string, number>();
  const myIconSatisfiedByDate = new Map<string, number>();
  const myIconUnsatisfiedByDate = new Map<string, number>();
  const voipSatisfiedByDate = new Map<string, number>();
  const voipUnsatisfiedByDate = new Map<string, number>();
  const ratingSurveyConnectedByDate = new Map<string, number>();
  let ratingSurveyTotal = 0;
  let voipTotalRespondensi = 0;
  let voipSatisfiedTotal = 0;
  let voipUnsatisfiedTotal = 0;

  for (const ticket of params.tickets) {
    if (ticket.isEliminated) continue;

    // 1. Akumulasi Akun Terhubung (Blue bars in combo chart):
    // From form submissions where customer successfully linked MyICON+ (`statusHubungkanAkun === 'Berhasil'`),
    // counting completed surveys & active callback/in-form entries while excluding failed callbacks (`disconnected`).
    if (
      ticket.distributionStatus === 'assigned' &&
      ticket.callStatus !== 'disconnected' &&
      ticket.formAnswers?.statusHubungkanAkun === 'Berhasil'
    ) {
      const ts = ticket.formUpdatedAt || ticket.formSubmittedAt || ticket.updatedAt;
      const dateKey = ts ? formatWibDateKey(ts) : null;
      if (dateKey) {
        myIconByDate.set(dateKey, (myIconByDate.get(dateKey) ?? 0) + 1);
      }
    }

    // 2. Pencapaian Call, Pencapaian Success Call, Harian Call Terhubung, & Kepuasan MyICON+:
    // Connected calls (`tersambung`), excluding pending & failed callbacks (`disconnected`).
    if (
      ticket.distributionStatus !== 'assigned' ||
      ticket.callStatus === 'pending' ||
      ticket.callStatus === 'disconnected' ||
      !isConnectedCall(ticket)
    ) {
      continue;
    }

    const callTs = ticket.formUpdatedAt || ticket.formSubmittedAt || ticket.updatedAt;
    const callDateKey = callTs ? formatWibDateKey(callTs) : null;
    if (callDateKey) {
      callConnectedByDate.set(callDateKey, (callConnectedByDate.get(callDateKey) ?? 0) + 1);
      if (ticket.formAnswers?.puasMyIcon === 'Ya') {
        myIconSatisfiedByDate.set(callDateKey, (myIconSatisfiedByDate.get(callDateKey) ?? 0) + 1);
      } else if (ticket.formAnswers?.puasMyIcon === 'Tidak') {
        myIconUnsatisfiedByDate.set(
          callDateKey,
          (myIconUnsatisfiedByDate.get(callDateKey) ?? 0) + 1,
        );
      }
    }

    const sbu = resolveTicketSbu(ticket, sbuKeysByBatch.get(ticket.batchId) ?? []);
    if (!sbu) continue;

    const category = inferTicketCategory(ticket);
    const isSuccess = isSuccessFinalCall(ticket);

    if (category === 'new_activation') {
      bump(aktCounts, sbu, isSuccess);
    } else {
      bump(gangCounts, sbu, isSuccess);
    }
    bump(combinedCounts, sbu, isSuccess);
  }

  // 3. Standalone Call Ratting MyICON+ dan VoIP surveys:
  // Feed connected customer calls, MyICON+ satisfaction ("Puas" / "Tidak puas"),
  // and VoIP satisfaction into Dashboard CX charts without touching Gangguan/Aktivasi SBU counts.
  for (const survey of params.myIconVoipSurveys ?? []) {
    const isConnectedSurvey =
      survey.callOutcome === 'tersambung' ||
      survey.formAnswers?.berhasilTerhubung === 'Ya';
    if (
      !isConnectedSurvey ||
      survey.callStatus === 'pending' ||
      survey.callStatus === 'disconnected'
    ) {
      continue;
    }

    const surveyTs = survey.formUpdatedAt || survey.formSubmittedAt || survey.createdAt;
    const dateKey = surveyTs ? formatWibDateKey(surveyTs) : null;
    if (!dateKey) continue;

    callConnectedByDate.set(dateKey, (callConnectedByDate.get(dateKey) ?? 0) + 1);
    ratingSurveyConnectedByDate.set(
      dateKey,
      (ratingSurveyConnectedByDate.get(dateKey) ?? 0) + 1,
    );
    ratingSurveyTotal += 1;

    if (survey.myIconSatisfaction === 'puas') {
      myIconSatisfiedByDate.set(dateKey, (myIconSatisfiedByDate.get(dateKey) ?? 0) + 1);
    } else if (survey.myIconSatisfaction === 'tidak_puas') {
      myIconUnsatisfiedByDate.set(dateKey, (myIconUnsatisfiedByDate.get(dateKey) ?? 0) + 1);
    }

    if (survey.usedVoip === 'ya') {
      voipTotalRespondensi += 1;
      if (survey.voipSatisfaction === 'puas') {
        voipSatisfiedByDate.set(dateKey, (voipSatisfiedByDate.get(dateKey) ?? 0) + 1);
        voipSatisfiedTotal += 1;
      } else if (survey.voipSatisfaction === 'tidak_puas') {
        voipUnsatisfiedByDate.set(dateKey, (voipUnsatisfiedByDate.get(dateKey) ?? 0) + 1);
        voipUnsatisfiedTotal += 1;
      }
    }
  }

  // Build continuous daily trend series (min 7 days ending today WIB or latest activity date)
  const todayKey = formatWibDateKey(new Date()) ?? '2026-12-29';
  const sortedDates = Array.from(
    new Set([...myIconByDate.keys(), ...callConnectedByDate.keys()]),
  ).sort();

  let windowEnd = params.dateTo?.trim()
    ? params.dateTo.trim().slice(0, 10)
    : sortedDates.length > 0 && sortedDates[sortedDates.length - 1]! > todayKey
      ? sortedDates[sortedDates.length - 1]!
      : todayKey;

  let windowStart = params.dateFrom?.trim()
    ? params.dateFrom.trim().slice(0, 10)
    : sortedDates.length > 0 && sortedDates[0]! < shiftDateKey(windowEnd, -6)
      ? sortedDates[0]!
      : shiftDateKey(windowEnd, -6);

  if (windowStart > windowEnd) {
    windowStart = shiftDateKey(windowEnd, -6);
  }

  // Cap range cleanly to 31 days max so chart remains legible
  const minAllowedStart = shiftDateKey(windowEnd, -30);
  if (windowStart < minAllowedStart) {
    windowStart = minAllowedStart;
  }

  let runningCumulative = targetConfig.myIconBaselineConnected;
  let totalNewConnected = 0;
  let totalCallConnected = 0;
  let totalSatisfied = 0;
  let totalUnsatisfied = 0;

  for (const [dateKey, count] of myIconByDate.entries()) {
    totalNewConnected += count;
    if (dateKey < windowStart) {
      runningCumulative += count;
    }
  }
  for (const count of callConnectedByDate.values()) {
    totalCallConnected += count;
  }
  for (const count of myIconSatisfiedByDate.values()) {
    totalSatisfied += count;
  }
  for (const count of myIconUnsatisfiedByDate.values()) {
    totalUnsatisfied += count;
  }

  const points: CxMyIconDailyPoint[] = [];
  let cursor = windowStart;
  for (let guard = 0; guard < 35 && cursor <= windowEnd; guard += 1) {
    const dailyCallCount = callConnectedByDate.get(cursor) ?? 0;
    const dailyMyIcon = myIconByDate.get(cursor) ?? 0;
    const dailySatisfied = myIconSatisfiedByDate.get(cursor) ?? 0;
    const dailyUnsatisfied = myIconUnsatisfiedByDate.get(cursor) ?? 0;
    const dailyVoipSatisfied = voipSatisfiedByDate.get(cursor) ?? 0;
    const dailyVoipUnsatisfied = voipUnsatisfiedByDate.get(cursor) ?? 0;
    const dailyRatingConnected = ratingSurveyConnectedByDate.get(cursor) ?? 0;
    runningCumulative += dailyMyIcon;
    points.push({
      dateKey: cursor,
      label: formatShortIndoDateLabel(cursor),
      dailyConnected: dailyCallCount,
      dailyMyIconAdded: dailyMyIcon,
      cumulativeConnected: runningCumulative,
      myIconSatisfied: dailySatisfied,
      myIconUnsatisfied: dailyUnsatisfied,
      voipSatisfied: dailyVoipSatisfied,
      voipUnsatisfied: dailyVoipUnsatisfied,
      ratingSurveyConnected: dailyRatingConnected,
    });
    cursor = shiftDateKey(cursor, 1);
  }

  return {
    sbuTargets: targetConfig,
    sbuReport: {
      aktivasi: buildSbuSection(targetConfig, aktCounts, 'aktivasi'),
      gangguan: buildSbuSection(targetConfig, gangCounts, 'gangguan'),
      combined: buildSbuSection(targetConfig, combinedCounts, 'combined'),
    },
    myIconTrend: {
      baselineConnected: targetConfig.myIconBaselineConnected,
      totalNewConnected,
      totalCallConnected,
      totalSatisfied,
      totalUnsatisfied,
      voipTotalRespondensi,
      voipSatisfiedTotal,
      voipUnsatisfiedTotal,
      ratingSurveyTotal,
      currentAccumulation: targetConfig.myIconBaselineConnected + totalNewConnected,
      points,
    },
  };
}

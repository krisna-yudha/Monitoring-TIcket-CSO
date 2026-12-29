import crypto from 'node:crypto';
import type {
  CxEliminationConfig,
  CxEliminationFilterRule,
  CxSamplingRowSummary,
  CxSamplingSummary,
  SpreadsheetColumn,
} from '../types/domain.js';
import {
  CX_MANDATORY_SBU_SEEDS,
  normalizeCxSbuName,
} from '../utils/cxSbuTargets.js';

export const AUTO_REDUNDANT_ELIMINATION_REASON =
  'Otomatis tereliminasi: tiket sudah masuk bucket atau pernah dikerjakan agent';

export function normalizeCxTicketNo(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed === '-') return '';
  return trimmed.toUpperCase();
}

export function resolveTicketCandidateKeys(columns: SpreadsheetColumn[]): string[] {
  const norm = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');
  const exactMatches = columns
    .filter((c) => {
      const n = norm(c.label);
      return (
        n === 'idtiket' ||
        n === 'notiket' ||
        n === 'nomortiket' ||
        n === 'idpermohonan' ||
        n === 'notiketidpermohonan' ||
        n === 'notiketpermohonan' ||
        n === 'idpermohonanproduk' ||
        n === 'ticketno'
      );
    })
    .map((c) => c.key);
  if (exactMatches.length > 0) return exactMatches;
  return columns
    .filter((c) => {
      const n = norm(c.label);
      return n.includes('tiket') || n.includes('ticket') || n.includes('permohonan');
    })
    .map((c) => c.key);
}

export function extractNormalizedTicketNoFromRow(
  cells: Record<string, string>,
  candidateKeys: string[],
): string {
  for (const key of candidateKeys) {
    const normalized = normalizeCxTicketNo(cells[key]);
    if (normalized) return normalized;
  }
  return '';
}

export interface EvaluatedRow {
  rowNumber: number;
  cells: Record<string, string>;
  isEliminated: boolean;
  eliminationReason: string | null;
}

export interface EliminationSummary {
  rows: EvaluatedRow[];
  totalRows: number;
  eligibleCount: number;
  eliminatedCount: number;
  autoEliminatedRedundantCount: number;
  samplingSummary?: CxSamplingSummary;
}

function matchesFilterRule(
  cells: Record<string, string>,
  rule: CxEliminationFilterRule,
): boolean {
  const raw = (cells[rule.columnKey] ?? '').trim();
  const lower = raw.toLowerCase();
  const normalizedValues = rule.values
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v.length > 0);

  switch (rule.operator) {
    case 'is_empty':
      return lower.length === 0;
    case 'is_not_empty':
      return lower.length > 0;
    case 'equals':
      return normalizedValues.some((target) => lower === target);
    case 'not_equals':
      return normalizedValues.every((target) => lower !== target);
    case 'contains':
      return normalizedValues.some((target) => lower.includes(target));
    case 'not_contains':
      return normalizedValues.every((target) => !lower.includes(target));
    case 'in_list':
      return normalizedValues.includes(lower);
    case 'not_in_list':
      return !normalizedValues.includes(lower);
    default:
      return false;
  }
}

function seededShuffle<T>(items: T[], seedInput: string): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const hash = crypto
      .createHash('sha256')
      .update(`${seedInput}:${i}`)
      .digest();
    const j = hash.readUInt32BE(0) % (i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function detectCategoryForSamplingRow(
  cells: Record<string, string>,
  colKeys: { sourceKeys: string[]; categoryKeys: string[]; permohonanKeys: string[] },
): 'keluhan' | 'new_activation' {
  for (const key of colKeys.sourceKeys) {
    const val = (cells[key] ?? '').toLowerCase();
    if (/\b(installation|activation|aktivasi)\b/i.test(val)) return 'new_activation';
    if (/\b(ticketing|tiket|keluhan|gangguan)\b/i.test(val)) return 'keluhan';
  }
  for (const key of colKeys.categoryKeys) {
    const val = (cells[key] ?? '').toLowerCase();
    if (/\b(new\s*activation|aktivasi|activation|psb|pasang\s*baru|instalasi)\b/i.test(val)) {
      return 'new_activation';
    }
    if (/\b(gangguan|keluhan)\b/i.test(val)) return 'keluhan';
  }
  for (const key of colKeys.permohonanKeys) {
    if ((cells[key] ?? '').trim().length > 0) return 'new_activation';
  }
  return 'keluhan';
}

export function evaluateCxElimination(
  rows: Array<{ rowNumber: number; cells: Record<string, string> }>,
  columns: SpreadsheetColumn[],
  config: CxEliminationConfig,
  existingOccupiedTicketNos?: Set<string>,
): EliminationSummary {
  const norm = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');
  const colLabelByKey = new Map(columns.map((c) => [c.key, c.label]));
  const seenDedupeKeys = new Set<string>();
  const activeRules = (config.filterRules ?? []).filter(
    (r) =>
      r.columnKey &&
      (r.operator === 'is_empty' ||
        r.operator === 'is_not_empty' ||
        r.values.some((v) => v.trim().length > 0)),
  );
  const dedupeKeys = (config.dedupeByKeys ?? []).filter(Boolean);
  const requiredKeys = (config.requiredNonEmptyKeys ?? []).filter(Boolean);
  const ticketCandidateKeys = resolveTicketCandidateKeys(columns);

  let eligibleCount = 0;
  let eliminatedCount = 0;
  let autoEliminatedRedundantCount = 0;

  const evaluated: EvaluatedRow[] = rows.map((row) => {
    // 1. Required non-empty check
    for (const reqKey of requiredKeys) {
      if (!(row.cells[reqKey] ?? '').trim()) {
        eliminatedCount += 1;
        const label = colLabelByKey.get(reqKey) ?? reqKey;
        return {
          rowNumber: row.rowNumber,
          cells: row.cells,
          isEliminated: true,
          eliminationReason: `Kolom wajib "${label}" kosong`,
        };
      }
    }

    // 2. Dynamic category/value rules
    if (activeRules.length > 0) {
      if (config.filterMode === 'keep_only_matching') {
        const failedRule = activeRules.find((rule) => !matchesFilterRule(row.cells, rule));
        if (failedRule) {
          eliminatedCount += 1;
          const label = colLabelByKey.get(failedRule.columnKey) ?? failedRule.columnKey;
          return {
            rowNumber: row.rowNumber,
            cells: row.cells,
            isEliminated: true,
            eliminationReason:
              failedRule.reason?.trim() || `Tidak memenuhi filter "${label}"`,
          };
        }
      } else {
        const matchedRule = activeRules.find((rule) => matchesFilterRule(row.cells, rule));
        if (matchedRule) {
          eliminatedCount += 1;
          const label = colLabelByKey.get(matchedRule.columnKey) ?? matchedRule.columnKey;
          return {
            rowNumber: row.rowNumber,
            cells: row.cells,
            isEliminated: true,
            eliminationReason:
              matchedRule.reason?.trim() || `Tereliminasi oleh aturan kolom "${label}"`,
          };
        }
      }
    }

    // 3. Deduplication across surviving rows
    if (dedupeKeys.length > 0) {
      const parts = dedupeKeys.map((k) => (row.cells[k] ?? '').trim().toLowerCase());
      if (parts.some((p) => p.length > 0)) {
        const composite = parts.join('\u0001');
        if (seenDedupeKeys.has(composite)) {
          eliminatedCount += 1;
          const labels = dedupeKeys.map((k) => colLabelByKey.get(k) ?? k).join(', ');
          return {
            rowNumber: row.rowNumber,
            cells: row.cells,
            isEliminated: true,
            eliminationReason: `Data duplikat (${labels})`,
          };
        }
        seenDedupeKeys.add(composite);
      }
    }

    // 3b. Auto-eliminate tickets already in an agent bucket or previously worked
    if (existingOccupiedTicketNos && existingOccupiedTicketNos.size > 0 && ticketCandidateKeys.length > 0) {
      const normalizedTicketNo = extractNormalizedTicketNoFromRow(row.cells, ticketCandidateKeys);
      if (normalizedTicketNo && existingOccupiedTicketNos.has(normalizedTicketNo)) {
        eliminatedCount += 1;
        autoEliminatedRedundantCount += 1;
        return {
          rowNumber: row.rowNumber,
          cells: row.cells,
          isEliminated: true,
          eliminationReason: AUTO_REDUNDANT_ELIMINATION_REASON,
        };
      }
    }

    eligibleCount += 1;
    return {
      rowNumber: row.rowNumber,
      cells: row.cells,
      isEliminated: false,
      eliminationReason: null,
    };
  });

  // 4. Optional per-Category x per-SBU random target sampling (~200 Gangguan + ~200 Aktivasi = 400)
  const samplingCfg = config.samplingConfig;
  if (!samplingCfg?.enabled) {
    return {
      rows: evaluated,
      totalRows: evaluated.length,
      eligibleCount,
      eliminatedCount,
      autoEliminatedRedundantCount,
    };
  }

  const sbuCandidateKeys: string[] = [];
  if (samplingCfg.sbuColumnKey && colLabelByKey.has(samplingCfg.sbuColumnKey)) {
    sbuCandidateKeys.push(samplingCfg.sbuColumnKey);
  }
  for (const c of columns) {
    const n = norm(c.label);
    if ((n === 'namasbu' || n === 'sbu') && !sbuCandidateKeys.includes(c.key)) {
      sbuCandidateKeys.push(c.key);
    }
  }

  const primarySbuKey = sbuCandidateKeys[0] ?? null;
  const primarySbuLabel = primarySbuKey ? (colLabelByKey.get(primarySbuKey) ?? null) : null;

  if (sbuCandidateKeys.length === 0) {
    return {
      rows: evaluated,
      totalRows: evaluated.length,
      eligibleCount,
      eliminatedCount,
      autoEliminatedRedundantCount,
    };
  }

  const colKeys = {
    sourceKeys: columns
      .filter((c) => norm(c.label) === 'sumberdata' || norm(c.label) === 'sumberpermohonan')
      .map((c) => c.key),
    categoryKeys: columns
      .filter((c) => {
        const n = norm(c.label);
        return n === 'kategori' || n === 'tipemutasi' || n === 'namakelompok';
      })
      .map((c) => c.key),
    permohonanKeys: columns
      .filter((c) => {
        const n = norm(c.label);
        return n === 'idpermohonan' || n === 'idpermohonanproduk';
      })
      .map((c) => c.key),
  };

  const gangBuckets = new Map<string, number[]>();
  const aktBuckets = new Map<string, number[]>();
  for (const seed of CX_MANDATORY_SBU_SEEDS) {
    gangBuckets.set(seed.sbu, []);
    aktBuckets.set(seed.sbu, []);
  }

  for (let idx = 0; idx < evaluated.length; idx += 1) {
    const item = evaluated[idx]!;
    if (item.isEliminated) continue;

    let rawSbu = '';
    for (const k of sbuCandidateKeys) {
      const val = (item.cells[k] ?? '').trim();
      if (val && val !== '-') {
        rawSbu = val;
        break;
      }
    }
    const canonicalSbu = normalizeCxSbuName(rawSbu);
    if (!canonicalSbu) {
      item.isEliminated = true;
      item.eliminationReason = 'Kolom namasbu kosong atau di luar 10 SBU target';
      eligibleCount -= 1;
      eliminatedCount += 1;
      continue;
    }

    const cat = detectCategoryForSamplingRow(item.cells, colKeys);
    if (cat === 'new_activation') {
      aktBuckets.get(canonicalSbu)!.push(idx);
    } else {
      gangBuckets.get(canonicalSbu)!.push(idx);
    }
  }

  const baseSeed = samplingCfg.seed?.trim() || 'cx-sbu-sampling-v1';
  const summaryRows: CxSamplingRowSummary[] = [];

  const applyBucketSelection = (
    bucket: number[],
    quota: number,
    sbu: string,
    catLabel: 'Gangguan' | 'Aktivasi',
  ): number => {
    const target = Math.max(0, Math.round(quota));
    const shuffled = seededShuffle(bucket, `${baseSeed}:${catLabel}:${sbu}`);
    const selectedCount = Math.min(target, shuffled.length);
    for (let i = selectedCount; i < shuffled.length; i += 1) {
      const itemIdx = shuffled[i]!;
      const item = evaluated[itemIdx]!;
      item.isEliminated = true;
      item.eliminationReason = `Melebihi kuota target sampling SBU ${sbu} (${catLabel}: maks. ${target})`;
      eligibleCount -= 1;
      eliminatedCount += 1;
    }
    return selectedCount;
  };

  for (const seedDef of CX_MANDATORY_SBU_SEEDS) {
    const sbu = seedDef.sbu;
    const gPool = gangBuckets.get(sbu) ?? [];
    const aPool = aktBuckets.get(sbu) ?? [];
    const gTarget =
      samplingCfg.gangguanTargets?.[sbu] !== undefined
        ? Math.max(0, Math.round(samplingCfg.gangguanTargets[sbu]!))
        : seedDef.targetSampling;
    const aTarget =
      samplingCfg.aktivasiTargets?.[sbu] !== undefined
        ? Math.max(0, Math.round(samplingCfg.aktivasiTargets[sbu]!))
        : seedDef.targetSampling;

    const gSelected = applyBucketSelection(gPool, gTarget, sbu, 'Gangguan');
    const aSelected = applyBucketSelection(aPool, aTarget, sbu, 'Aktivasi');

    summaryRows.push({
      sbu,
      gangguanAvailable: gPool.length,
      gangguanTarget: gTarget,
      gangguanSelected: gSelected,
      aktivasiAvailable: aPool.length,
      aktivasiTarget: aTarget,
      aktivasiSelected: aSelected,
      totalAvailable: gPool.length + aPool.length,
      totalTarget: gTarget + aTarget,
      totalSelected: gSelected + aSelected,
    });
  }

  const totals = summaryRows.reduce<Omit<CxSamplingRowSummary, 'sbu'>>(
    (acc, r) => ({
      gangguanAvailable: acc.gangguanAvailable + r.gangguanAvailable,
      gangguanTarget: acc.gangguanTarget + r.gangguanTarget,
      gangguanSelected: acc.gangguanSelected + r.gangguanSelected,
      aktivasiAvailable: acc.aktivasiAvailable + r.aktivasiAvailable,
      aktivasiTarget: acc.aktivasiTarget + r.aktivasiTarget,
      aktivasiSelected: acc.aktivasiSelected + r.aktivasiSelected,
      totalAvailable: acc.totalAvailable + r.totalAvailable,
      totalTarget: acc.totalTarget + r.totalTarget,
      totalSelected: acc.totalSelected + r.totalSelected,
    }),
    {
      gangguanAvailable: 0,
      gangguanTarget: 0,
      gangguanSelected: 0,
      aktivasiAvailable: 0,
      aktivasiTarget: 0,
      aktivasiSelected: 0,
      totalAvailable: 0,
      totalTarget: 0,
      totalSelected: 0,
    },
  );

  return {
    rows: evaluated,
    totalRows: evaluated.length,
    eligibleCount,
    eliminatedCount,
    autoEliminatedRedundantCount,
    samplingSummary: {
      enabled: true,
      sbuColumnKey: primarySbuKey,
      sbuColumnLabel: primarySbuLabel,
      rows: summaryRows,
      totals,
    },
  };
}

import type {
  CxEliminationConfig,
  CxEliminationFilterRule,
  SpreadsheetColumn,
} from '../types/domain.js';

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

export function evaluateCxElimination(
  rows: Array<{ rowNumber: number; cells: Record<string, string> }>,
  columns: SpreadsheetColumn[],
  config: CxEliminationConfig,
): EliminationSummary {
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

  let eligibleCount = 0;
  let eliminatedCount = 0;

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

    eligibleCount += 1;
    return {
      rowNumber: row.rowNumber,
      cells: row.cells,
      isEliminated: false,
      eliminationReason: null,
    };
  });

  return {
    rows: evaluated,
    totalRows: evaluated.length,
    eligibleCount,
    eliminatedCount,
  };
}

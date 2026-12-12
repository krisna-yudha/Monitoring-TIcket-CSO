import type { SpreadsheetColumn, SpreadsheetRow } from '../types/spreadsheet';

type SlashOrder = 'mdy' | 'dmy';

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  januari: 0,
  feb: 1,
  february: 1,
  februari: 1,
  mar: 2,
  march: 2,
  maret: 2,
  apr: 3,
  april: 3,
  may: 4,
  mei: 4,
  jun: 5,
  june: 5,
  juni: 5,
  jul: 6,
  july: 6,
  juli: 6,
  aug: 7,
  august: 7,
  agu: 7,
  agt: 7,
  agustus: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  okt: 9,
  oktober: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
  des: 11,
  desember: 11,
};

const SLASH_OR_DASH_DATE_RE =
  /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:[,\sT]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s*(AM|PM))?)?$/i;

const ISO_DATE_RE =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;

const TEXT_MONTH_DATE_RE =
  /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})(?:[,\s]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$/;

const DATE_HEADER_HINT_RE =
  /\b(timestamp|tanggal|tgl|waktu|date|created|updated|jam|submitted)\b/i;

function normalizeYear(rawYear: number): number {
  if (rawYear >= 100) return rawYear;
  return rawYear >= 70 ? 1900 + rawYear : 2000 + rawYear;
}

function applyMeridiem(hour: number, meridiem?: string): number {
  if (!meridiem) return hour;
  const upper = meridiem.toUpperCase();
  if (upper === 'PM' && hour < 12) return hour + 12;
  if (upper === 'AM' && hour === 12) return 0;
  return hour;
}

export function inferSlashDateOrder(values: string[]): SlashOrder {
  let mdyEvidence = 0;
  let dmyEvidence = 0;

  const limit = Math.min(values.length, 300);
  for (let i = 0; i < limit; i += 1) {
    const val = values[i]?.trim();
    if (!val) continue;
    const match = SLASH_OR_DASH_DATE_RE.exec(val);
    if (!match) continue;
    const first = Number(match[1]);
    const second = Number(match[2]);
    if (second > 12 && first <= 12) mdyEvidence += 1;
    else if (first > 12 && second <= 12) dmyEvidence += 1;
  }

  if (dmyEvidence > mdyEvidence) return 'dmy';
  return 'mdy';
}

function buildValidatedLocalTimestamp(
  year: number,
  monthZeroBased: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): number | null {
  if (
    monthZeroBased < 0 ||
    monthZeroBased > 11 ||
    day < 1 ||
    day > 31 ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59 ||
    second < 0 ||
    second > 59
  ) {
    return null;
  }
  const dt = new Date(year, monthZeroBased, day, hour, minute, second);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== year ||
    dt.getMonth() !== monthZeroBased ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt.getTime();
}

export function parseSpreadsheetDate(raw: string, slashOrder: SlashOrder = 'mdy'): number | null {
  const value = raw.trim();
  if (!value) return null;

  const isoMatch = ISO_DATE_RE.exec(value);
  if (isoMatch) {
    if (isoMatch[7]) {
      const parsed = Date.parse(value);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return buildValidatedLocalTimestamp(
      Number(isoMatch[1]),
      Number(isoMatch[2]) - 1,
      Number(isoMatch[3]),
      Number(isoMatch[4] ?? 0),
      Number(isoMatch[5] ?? 0),
      Number(isoMatch[6] ?? 0),
    );
  }

  const slashMatch = SLASH_OR_DASH_DATE_RE.exec(value);
  if (slashMatch) {
    const part1 = Number(slashMatch[1]);
    const part2 = Number(slashMatch[2]);
    const year = normalizeYear(Number(slashMatch[3]));

    let month: number;
    let day: number;
    if (part2 > 12 && part1 <= 12) {
      month = part1 - 1;
      day = part2;
    } else if (part1 > 12 && part2 <= 12) {
      day = part1;
      month = part2 - 1;
    } else if (slashOrder === 'dmy') {
      day = part1;
      month = part2 - 1;
    } else {
      month = part1 - 1;
      day = part2;
    }

    return buildValidatedLocalTimestamp(
      year,
      month,
      day,
      applyMeridiem(Number(slashMatch[4] ?? 0), slashMatch[7]),
      Number(slashMatch[5] ?? 0),
      Number(slashMatch[6] ?? 0),
    );
  }

  const textMonthMatch = TEXT_MONTH_DATE_RE.exec(value);
  if (textMonthMatch) {
    const month = MONTH_MAP[textMonthMatch[2].toLowerCase()];
    if (month === undefined) return null;
    return buildValidatedLocalTimestamp(
      Number(textMonthMatch[3]),
      month,
      Number(textMonthMatch[1]),
      Number(textMonthMatch[4] ?? 0),
      Number(textMonthMatch[5] ?? 0),
      Number(textMonthMatch[6] ?? 0),
    );
  }

  return null;
}

export function detectDateColumnKey(
  columns: SpreadsheetColumn[],
  rows: SpreadsheetRow[],
): string | null {
  if (columns.length === 0 || rows.length === 0) return null;

  const sampleRows = rows.slice(0, 80);

  const scoreColumn = (col: SpreadsheetColumn): number => {
    const values = sampleRows.map((r) => r.cells[col.key] ?? '').filter((v) => v.trim() !== '');
    if (values.length === 0) return 0;

    const order = inferSlashDateOrder(values);
    let parsedCount = 0;
    let hasTimeCount = 0;
    for (const v of values) {
      const ts = parseSpreadsheetDate(v, order);
      if (ts !== null) {
        parsedCount += 1;
        if (/\d{1,2}[:.]\d{2}/.test(v)) hasTimeCount += 1;
      }
    }

    const ratio = parsedCount / values.length;
    if (ratio < 0.6) return 0;

    let score = ratio * 100;
    if (DATE_HEADER_HINT_RE.test(col.label)) score += 30;
    if (/\btimestamp\b/i.test(col.label)) score += 20;
    if (hasTimeCount > 0) score += 15;
    return score;
  };

  let bestKey: string | null = null;
  let bestScore = 0;

  for (const col of columns) {
    const score = scoreColumn(col);
    if (score > bestScore) {
      bestScore = score;
      bestKey = col.key;
    }
  }

  return bestKey;
}

export function buildDateTimestampMap(
  rows: SpreadsheetRow[],
  columnKey: string,
): Map<string, number> {
  const sampleValues = rows.slice(0, 300).map((r) => r.cells[columnKey] ?? '');
  const slashOrder = inferSlashDateOrder(sampleValues);
  const map = new Map<string, number>();

  for (const row of rows) {
    const ts = parseSpreadsheetDate(row.cells[columnKey] ?? '', slashOrder);
    if (ts !== null) {
      map.set(row.__rowId, ts);
    }
  }

  return map;
}

/**
 * Selects up to 3-4 key display columns for compact dashboard monitoring cards
 * without hardcoding fixed spreadsheet column names.
 */
export function selectSummaryColumnKeys(
  columns: SpreadsheetColumn[],
  dateColumnKey: string | null,
): string[] {
  if (columns.length <= 4) {
    return columns.map((c) => c.key);
  }

  const chosen: string[] = [];
  const addIfFound = (predicate: (col: SpreadsheetColumn) => boolean) => {
    const found = columns.find((c) => !chosen.includes(c.key) && predicate(c));
    if (found) chosen.push(found.key);
  };

  // 1. Primary person / subject / CSO name column
  addIfFound((c) => /\b(nama|cso|pic|petugas|pelanggan|customer|student|name|judul)\b/i.test(c.label));
  // 2. Ticket / ID / reference code column
  addIfFound((c) => /\b(id|tiket|ticket|no\.?\s*tiket|kode|code|nomor)\b/i.test(c.label));
  // 3. Concise site / regional / status column first, then type/category fallback
  const beforeTertiary = chosen.length;
  addIfFound((c) => /\b(site|regional|area|wilayah|lokasi|status)\b/i.test(c.label));
  if (chosen.length === beforeTertiary) {
    addIfFound((c) => /\b(jenis|kategori|level|alasan|keterangan|layanan)\b/i.test(c.label));
  }
  // 4. Timestamp / Date column
  if (dateColumnKey && !chosen.includes(dateColumnKey)) {
    chosen.push(dateColumnKey);
  } else {
    addIfFound((c) => DATE_HEADER_HINT_RE.test(c.label));
  }

  for (const col of columns) {
    if (chosen.length >= 4) break;
    if (!chosen.includes(col.key) && !col.isUnnamed) {
      chosen.push(col.key);
    }
  }

  // Keep natural order preference: Name -> Ticket/ID -> Site -> Date (put Date at end if 3-4 cols)
  if (dateColumnKey && chosen.includes(dateColumnKey)) {
    return [...chosen.filter((k) => k !== dateColumnKey), dateColumnKey];
  }

  return chosen;
}

export function isSummaryDateColumn(
  col: SpreadsheetColumn,
  dateColumnKey: string | null,
): boolean {
  return (dateColumnKey !== null && col.key === dateColumnKey) || DATE_HEADER_HINT_RE.test(col.label);
}

export function isSummaryTicketColumn(
  col: SpreadsheetColumn,
  index: number,
  totalColumns: number,
  isDateCol: boolean,
): boolean {
  if (isDateCol) return false;
  return (
    /\b(id|tiket|ticket|no\.?\s*tiket|kode|code|nomor)\b/i.test(col.label) ||
    (index === 1 && totalColumns >= 3)
  );
}

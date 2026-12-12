import Papa from 'papaparse';
import type {
  CsvTransportMode,
  ParsedSpreadsheetData,
  SpreadsheetColumn,
  SpreadsheetErrorCode,
  SpreadsheetErrorDetails,
  SpreadsheetRow,
  WorksheetTab,
} from '../types/domain.js';

export const ALLOWED_GOOGLE_SHEETS_HOST = 'docs.google.com';
const MAX_RESPONSE_BYTES = 25 * 1024 * 1024;
const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{10,160}$/;
const VALID_GID_PATTERN = /^-?\d+$/;
const HEADER_HINT_PATTERN =
  /\b(timestamp|tanggal|tgl|waktu|date|nama|name|id|tiket|ticket|site|status|jenis|alasan|no)\b/i;

const MONTH_MAP: Record<string, number> = {
  jan: 0, january: 0, januari: 0,
  feb: 1, february: 1, februari: 1,
  mar: 2, march: 2, maret: 2,
  apr: 3, april: 3,
  may: 4, mei: 4,
  jun: 5, june: 5, juni: 5,
  jul: 6, july: 6, juli: 6,
  aug: 7, august: 7, agu: 7, agt: 7, agustus: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, okt: 9, oktober: 9,
  nov: 10, november: 10,
  dec: 11, december: 11, des: 11, desember: 11,
};

const SLASH_OR_DASH_DATE_RE =
  /^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:[,\sT]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\s*(AM|PM))?)?$/i;
const ISO_DATE_RE =
  /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/i;
const TEXT_MONTH_DATE_RE =
  /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})(?:[,\s]+(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?)?$/;
const DATE_HEADER_HINT_RE =
  /\b(timestamp|tanggal|tgl|waktu|date|created|updated|jam|submitted)\b/i;

export class SpreadsheetBackendError extends Error {
  readonly code: SpreadsheetErrorCode;
  readonly details: string;
  readonly httpStatus?: number;
  readonly retryable: boolean;

  constructor(params: {
    code: SpreadsheetErrorCode;
    message: string;
    details: string;
    httpStatus?: number;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = 'SpreadsheetBackendError';
    this.code = params.code;
    this.details = params.details;
    this.httpStatus = params.httpStatus;
    this.retryable = params.retryable ?? false;
  }

  toErrorDetails(): SpreadsheetErrorDetails {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
      corsSuspected: false,
      httpStatus: this.httpStatus,
      retryable: this.retryable,
      timestamp: new Date().toISOString(),
    };
  }
}

export interface ParsedGoogleSheetUrl {
  normalizedUrl: string;
  spreadsheetId: string;
  isPublished: boolean;
  gid: string;
  sheetName?: string;
}

function isApprovedGoogleRedirectHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'docs.google.com' || lower.endsWith('.googleusercontent.com');
}

function extractGid(url: URL): string | undefined {
  const queryGid = url.searchParams.get('gid');
  if (queryGid && VALID_GID_PATTERN.test(queryGid.trim())) {
    return queryGid.trim();
  }
  if (url.hash) {
    const hashMatch = /(?:^|[#&?])gid=(-?\d+)/.exec(url.hash);
    if (hashMatch?.[1]) {
      return hashMatch[1];
    }
  }
  return undefined;
}

export function parseGoogleSpreadsheetUrl(rawInput: string): ParsedGoogleSheetUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new SpreadsheetBackendError({
      code: 'INVALID_URL',
      message: 'URL Google Spreadsheet wajib diisi.',
      details: 'Masukkan tautan https://docs.google.com/spreadsheets/d/...',
      httpStatus: 400,
    });
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new SpreadsheetBackendError({
      code: 'INVALID_URL',
      message: 'Format URL tidak valid.',
      details: 'Gunakan URL lengkap yang diawali https://docs.google.com/spreadsheets/d/...',
      httpStatus: 400,
    });
  }

  if (parsed.protocol !== 'https:') {
    throw new SpreadsheetBackendError({
      code: 'INVALID_URL',
      message: 'URL harus menggunakan protokol HTTPS.',
      details: 'Untuk mencegah SSRF, hanya URL https://docs.google.com yang diizinkan.',
      httpStatus: 400,
    });
  }

  if (parsed.hostname.toLowerCase() !== ALLOWED_GOOGLE_SHEETS_HOST) {
    throw new SpreadsheetBackendError({
      code: 'UNSUPPORTED_HOST',
      message: 'Domain URL tidak didukung.',
      details: `Hanya domain resmi ${ALLOWED_GOOGLE_SHEETS_HOST} yang diterima.`,
      httpStatus: 400,
    });
  }

  const publishedMatch = /^\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)(?:\/|$)/.exec(parsed.pathname);
  if (publishedMatch?.[1]) {
    const spreadsheetId = publishedMatch[1];
    if (!VALID_ID_PATTERN.test(spreadsheetId)) {
      throw new SpreadsheetBackendError({
        code: 'MISSING_SPREADSHEET_ID',
        message: 'ID publikasi Google Spreadsheet tidak valid.',
        details: 'Periksa tautan Publish to the web Anda.',
        httpStatus: 400,
      });
    }
    const gid = extractGid(parsed) ?? '0';
    return {
      normalizedUrl: `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/e/${spreadsheetId}/pubhtml?gid=${gid}`,
      spreadsheetId,
      isPublished: true,
      gid,
    };
  }

  const standardMatch = /^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/.exec(parsed.pathname);
  if (!standardMatch?.[1] || standardMatch[1] === 'e' || !VALID_ID_PATTERN.test(standardMatch[1])) {
    throw new SpreadsheetBackendError({
      code: 'MISSING_SPREADSHEET_ID',
      message: 'Spreadsheet ID tidak ditemukan atau tidak valid.',
      details: 'Pastikan URL berbentuk https://docs.google.com/spreadsheets/d/{ID}/edit#gid=0',
      httpStatus: 400,
    });
  }

  const spreadsheetId = standardMatch[1];
  const sheetName = parsed.searchParams.get('sheet')?.trim() || undefined;
  const gid = extractGid(parsed) ?? (sheetName ? '' : '0');

  return {
    normalizedUrl:
      sheetName && !gid
        ? `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`
        : `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${spreadsheetId}/edit#gid=${gid}`,
    spreadsheetId,
    isPublished: false,
    gid,
    sheetName,
  };
}

export function buildCsvUrl(params: {
  spreadsheetId: string;
  isPublished?: boolean;
  gid?: string;
  sheetName?: string;
  mode?: CsvTransportMode;
}): string {
  const rawGid = params.gid?.trim() ?? '';
  const hasValidGid = Boolean(rawGid && VALID_GID_PATTERN.test(rawGid));
  const safeGid = hasValidGid ? rawGid : '0';
  const trimmedSheet = params.sheetName?.trim();

  if (params.isPublished) {
    const q = new URLSearchParams({ output: 'csv', single: 'true', gid: safeGid });
    return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/e/${encodeURIComponent(params.spreadsheetId)}/pub?${q.toString()}`;
  }

  if (trimmedSheet && !hasValidGid) {
    const q = new URLSearchParams({ tqx: 'out:csv', sheet: trimmedSheet });
    return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(params.spreadsheetId)}/gviz/tq?${q.toString()}`;
  }

  if (params.mode === 'gviz') {
    const q = new URLSearchParams({ tqx: 'out:csv' });
    if (trimmedSheet) q.set('sheet', trimmedSheet);
    else q.set('gid', safeGid);
    return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(params.spreadsheetId)}/gviz/tq?${q.toString()}`;
  }

  const q = new URLSearchParams({ format: 'csv', gid: safeGid });
  return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(params.spreadsheetId)}/export?${q.toString()}`;
}

/**
 * SSRF-guarded fetch following redirects ONLY to approved Google domains.
 */
async function safeGoogleFetch(url: string, timeoutMs = 15000): Promise<Response> {
  let currentUrl = url;
  const maxRedirects = 4;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const parsed = new URL(currentUrl);
    if (parsed.protocol !== 'https:' || !isApprovedGoogleRedirectHost(parsed.hostname)) {
      throw new SpreadsheetBackendError({
        code: 'SPREADSHEET_INACCESSIBLE',
        message: 'Akses spreadsheet dialihkan ke host di luar Google Sheets.',
        details:
          'Spreadsheet kemungkinan privat (mengalihkan ke accounts.google.com). Setel berbagi ke "Anyone with the link -> Viewer".',
        httpStatus: 403,
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new SpreadsheetBackendError({
            code: 'SPREADSHEET_INACCESSIBLE',
            message: 'Redirect Google Sheets tidak valid.',
            details: 'Pastikan spreadsheet dapat diakses publik.',
            httpStatus: 403,
          });
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      return response;
    } catch (err) {
      if (err instanceof SpreadsheetBackendError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new SpreadsheetBackendError({
          code: 'TIMEOUT',
          message: 'Permintaan ke Google Sheets melebihi batas waktu.',
          details: `Timeout setelah ${Math.round(timeoutMs / 1000)} detik.`,
          httpStatus: 504,
          retryable: true,
        });
      }
      throw new SpreadsheetBackendError({
        code: 'HTTP_ERROR',
        message: 'Gagal menghubungi server Google Sheets.',
        details: err instanceof Error ? err.message : 'Kesalahan jaringan.',
        httpStatus: 502,
        retryable: true,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  throw new SpreadsheetBackendError({
    code: 'HTTP_ERROR',
    message: 'Terlalu banyak pengalihan dari Google Sheets.',
    details: 'Redirect loop terdeteksi.',
    httpStatus: 502,
    retryable: true,
  });
}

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

export function inferSlashDateOrder(values: string[]): 'mdy' | 'dmy' {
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
  return dmyEvidence > mdyEvidence ? 'dmy' : 'mdy';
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

export function parseSpreadsheetDate(raw: string, slashOrder: 'mdy' | 'dmy' = 'mdy'): number | null {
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
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const year = normalizeYear(Number(slashMatch[3]));
    let month: number;
    let day: number;
    if (p2 > 12 && p1 <= 12) {
      month = p1 - 1;
      day = p2;
    } else if (p1 > 12 && p2 <= 12) {
      day = p1;
      month = p2 - 1;
    } else if (slashOrder === 'dmy') {
      day = p1;
      month = p2 - 1;
    } else {
      month = p1 - 1;
      day = p2;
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

function detectDateColumnKey(columns: SpreadsheetColumn[], rows: SpreadsheetRow[]): string | null {
  if (columns.length === 0 || rows.length === 0) return null;
  const sampleRows = rows.slice(0, 80);

  let bestKey: string | null = null;
  let bestScore = 0;

  for (const col of columns) {
    const values = sampleRows.map((r) => r.cells[col.key] ?? '').filter((v) => v.trim() !== '');
    if (values.length === 0) continue;
    const order = inferSlashDateOrder(values);
    let parsedCount = 0;
    let hasTimeCount = 0;
    for (const v of values) {
      if (parseSpreadsheetDate(v, order) !== null) {
        parsedCount += 1;
        if (/\d{1,2}[:.]\d{2}/.test(v)) hasTimeCount += 1;
      }
    }
    const ratio = parsedCount / values.length;
    if (ratio < 0.6) continue;

    let score = ratio * 100;
    if (DATE_HEADER_HINT_RE.test(col.label)) score += 30;
    if (/\btimestamp\b/i.test(col.label)) score += 20;
    if (hasTimeCount > 0) score += 15;
    if (score > bestScore) {
      bestScore = score;
      bestKey = col.key;
    }
  }

  return bestKey;
}

function findEffectiveColumnCount(matrix: string[][]): number {
  const maxWidth = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  for (let col = maxWidth - 1; col >= 0; col -= 1) {
    if (matrix.some((row) => (row[col] ?? '').trim().length > 0)) {
      return col + 1;
    }
  }
  return 0;
}

function detectHeaderRowIndex(rows: string[][], effectiveCols: number): number {
  if (rows.length <= 1 || effectiveCols <= 2) return 0;
  const scanLimit = Math.min(rows.length - 1, 10);
  const countFilled = (row: string[]) => {
    let c = 0;
    for (let i = 0; i < effectiveCols; i += 1) {
      if ((row[i] ?? '').trim().length > 0) c += 1;
    }
    return c;
  };
  const threshold = Math.max(3, Math.ceil(effectiveCols * 0.55));
  if (countFilled(rows[0] ?? []) >= threshold) return 0;

  let bestIndex = 0;
  let bestScore = -1;
  for (let idx = 0; idx <= scanLimit; idx += 1) {
    const row = rows[idx] ?? [];
    const filled = countFilled(row);
    if (filled < 2) continue;
    let bonus = 0;
    let penalty = 0;
    for (let col = 0; col < effectiveCols; col += 1) {
      const cell = (row[col] ?? '').trim();
      if (!cell) continue;
      if (HEADER_HINT_PATTERN.test(cell)) bonus += 2;
      if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(cell)) penalty += 3;
    }
    const score = filled * 3 + bonus - penalty;
    if (score > bestScore && filled >= threshold) {
      bestScore = score;
      bestIndex = idx;
    }
  }
  return bestIndex;
}

export function parseCsvToSpreadsheetData(rawCsv: string): ParsedSpreadsheetData {
  const cleanCsv = rawCsv.replace(/^\uFEFF/, '');
  if (!cleanCsv.trim()) {
    return { columns: [], rows: [], warnings: [], rawRowCount: 0, dateColumnKey: null };
  }

  const headSample = cleanCsv.trimStart().slice(0, 512).toLowerCase();
  if (headSample.startsWith('<!doctype html') || headSample.startsWith('<html')) {
    throw new SpreadsheetBackendError({
      code: 'SPREADSHEET_INACCESSIBLE',
      message: 'Respons Google Sheets berupa halaman HTML, bukan CSV.',
      details: 'Spreadsheet kemungkinan masih berstatus privat atau URL bukan endpoint CSV.',
      httpStatus: 403,
    });
  }

  const result = Papa.parse<string[]>(cleanCsv, {
    header: false,
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
  });

  const nonEmptyRows = result.data.filter((row) =>
    row.some((cell) => (cell ?? '').trim().length > 0),
  );
  if (nonEmptyRows.length === 0) {
    return { columns: [], rows: [], warnings: [], rawRowCount: 0, dateColumnKey: null };
  }

  const effectiveCols = findEffectiveColumnCount(nonEmptyRows);
  if (effectiveCols === 0) {
    return { columns: [], rows: [], warnings: [], rawRowCount: 0, dateColumnKey: null };
  }

  const headerIndex = detectHeaderRowIndex(nonEmptyRows, effectiveCols);
  const headerRow = nonEmptyRows[headerIndex] ?? [];
  const dataRows = nonEmptyRows.slice(headerIndex + 1);

  const labelCounts = new Map<string, number>();
  const columns: SpreadsheetColumn[] = [];
  for (let idx = 0; idx < effectiveCols; idx += 1) {
    const rawLabel = (headerRow[idx] ?? '').trim();
    const isUnnamed = rawLabel.length === 0;
    const baseLabel = isUnnamed ? `Kolom ${idx + 1}` : rawLabel;
    const count = (labelCounts.get(baseLabel) ?? 0) + 1;
    labelCounts.set(baseLabel, count);
    columns.push({
      key: `col_${idx}`,
      label: count > 1 ? `${baseLabel} (${count})` : baseLabel,
      rawLabel,
      index: idx,
      isUnnamed,
    });
  }

  const rows: SpreadsheetRow[] = dataRows.map((rawRow, rowIdx) => {
    const cells: Record<string, string> = {};
    for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
      cells[columns[colIdx].key] = (rawRow[colIdx] ?? '').toString();
    }
    return {
      __rowId: `row_${rowIdx + 1}`,
      __rowNumber: rowIdx + 1,
      cells,
    };
  });

  const dateColumnKey = detectDateColumnKey(columns, rows);
  if (dateColumnKey) {
    const sampleValues = rows.slice(0, 300).map((r) => r.cells[dateColumnKey] ?? '');
    const order = inferSlashDateOrder(sampleValues);
    for (const row of rows) {
      row.__timestampMs = parseSpreadsheetDate(row.cells[dateColumnKey] ?? '', order);
    }
  }

  return {
    columns,
    rows,
    warnings: result.errors.map((err) => `Baris ${err.row ?? '?'}: ${err.message}`),
    rawRowCount: rows.length,
    dateColumnKey,
  };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function decodeJsStringEscapes(input: string): string {
  return input
    .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\\//g, '/')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/\\\\/g, '\\');
}

export function extractWorksheetsFromGoogleHtml(html: string): {
  title?: string;
  worksheets: WorksheetTab[];
} {
  const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(html);
  let title: string | undefined;
  if (titleMatch?.[1]) {
    const cleaned = decodeHtmlEntities(titleMatch[1])
      .replace(/\s*-\s*Google (?:Drive|Sheets|Spreadsheets)\s*$/i, '')
      .trim();
    if (cleaned && !/^sign in/i.test(cleaned)) title = cleaned;
  }

  const worksheets: WorksheetTab[] = [];
  const seen = new Set<string>();
  const itemsBlockPattern =
    /items\.push\(\{((?:[^"'{}]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')*)\}\)/g;
  let m: RegExpExecArray | null;
  while ((m = itemsBlockPattern.exec(html)) !== null) {
    const block = m[1] ?? '';
    const nameMatch =
      /(?:^|[,{\s])["']?name["']?\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/.exec(block);
    const gidMatch =
      /(?:^|[,{\s])["']?gid["']?\s*:\s*(?:"(-?\d+)"|'(-?\d+)'|(-?\d+)(?=\s*[,}\]]|$))/.exec(
        block,
      );
    const gid = gidMatch?.[1] ?? gidMatch?.[2] ?? gidMatch?.[3] ?? '';
    if (!gid || seen.has(gid)) continue;
    seen.add(gid);
    const rawName = nameMatch?.[1] ?? nameMatch?.[2] ?? '';
    const name = decodeHtmlEntities(decodeJsStringEscapes(rawName)).trim();
    worksheets.push({
      id: `gid:${gid}`,
      gid,
      title: name || `Sheet (GID ${gid})`,
      source: 'discovered',
    });
  }

  const sheetButtonPattern =
    /<li\b[^>]*\bid=["']sheet-button-(-?\d+)["'][^>]*>([\s\S]*?)<\/li>/gi;
  while ((m = sheetButtonPattern.exec(html)) !== null) {
    const gid = m[1] ?? '';
    if (!gid || seen.has(gid)) continue;
    seen.add(gid);
    const liBody = m[2] ?? '';
    const anchorMatch = /<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(liBody);
    const rawLabel = (anchorMatch?.[1] ?? liBody).replace(/<[^>]*>/g, ' ');
    const name = decodeHtmlEntities(rawLabel).replace(/\s+/g, ' ').trim();
    worksheets.push({
      id: `gid:${gid}`,
      gid,
      title: name || `Sheet (GID ${gid})`,
      source: 'discovered',
    });
  }

  return { title, worksheets };
}

export async function discoverGoogleWorksheets(
  spreadsheetId: string,
  isPublished = false,
): Promise<{ title?: string; worksheets: WorksheetTab[]; corsRestricted: boolean; note?: string }> {
  const url = isPublished
    ? `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/e/${encodeURIComponent(spreadsheetId)}/pubhtml`
    : `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/htmlview`;
  try {
    const res = await safeGoogleFetch(url, 8000);
    if (!res.ok) {
      return {
        worksheets: [],
        corsRestricted: res.status === 401 || res.status === 403,
        note: 'Daftar tab worksheet tidak dapat diambil otomatis; tambahkan tab manual via GID, Nama Tab, atau URL tab.',
      };
    }
    const html = await res.text();
    const { title, worksheets } = extractWorksheetsFromGoogleHtml(html);

    let note: string | undefined;
    if (isPublished && worksheets.length <= 1) {
      note =
        'Pada tautan Publish to the web (/d/e/), pastikan opsi "Entire Document" aktif atau tambahkan GID / URL tab ke-2 secara manual jika belum muncul.';
    } else if (!isPublished && worksheets.length === 0) {
      note =
        'Daftar tab tidak ditemukan di htmlview; tab ke-2 tetap bisa ditambahkan manual lewat GID, Nama Tab, atau URL tab.';
    }

    return { title, worksheets, corsRestricted: false, ...(note ? { note } : {}) };
  } catch {
    return {
      worksheets: [],
      corsRestricted: true,
      note: 'Daftar tab worksheet tidak dapat dideteksi otomatis; tab dapat ditambahkan manual.',
    };
  }
}

export async function fetchGoogleWorksheetCsv(params: {
  spreadsheetId: string;
  isPublished?: boolean;
  gid?: string;
  sheetName?: string;
  mode?: CsvTransportMode;
}): Promise<{ data: ParsedSpreadsheetData; sourceUrl: string; usedFallback: boolean }> {
  const primaryUrl = buildCsvUrl({
    spreadsheetId: params.spreadsheetId,
    isPublished: params.isPublished,
    gid: params.gid,
    sheetName: params.sheetName,
    mode: params.mode ?? 'export',
  });

  const attempt = async (url: string) => {
    const res = await safeGoogleFetch(url, 20000);
    if (!res.ok) {
      if (res.status === 404) {
        throw new SpreadsheetBackendError({
          code: 'SPREADSHEET_NOT_FOUND',
          message: 'Spreadsheet atau worksheet tidak ditemukan (HTTP 404).',
          details: 'Periksa kembali Spreadsheet ID dan GID worksheet.',
          httpStatus: 404,
        });
      }
      if (res.status === 401 || res.status === 403) {
        throw new SpreadsheetBackendError({
          code: 'SPREADSHEET_INACCESSIBLE',
          message: `Akses Google Spreadsheet ditolak (HTTP ${res.status}).`,
          details: 'Pastikan berbagi disetel ke "Anyone with the link -> Viewer".',
          httpStatus: res.status,
        });
      }
      if (res.status === 429) {
        throw new SpreadsheetBackendError({
          code: 'RATE_LIMITED',
          message: 'Rate limit Google Sheets tercapai (HTTP 429).',
          details: 'Kurangi frekuensi polling sementara.',
          httpStatus: 429,
          retryable: true,
        });
      }
      throw new SpreadsheetBackendError({
        code: 'HTTP_ERROR',
        message: `Google Sheets error HTTP ${res.status}.`,
        details: res.statusText || 'Respons error sementara dari Google.',
        httpStatus: res.status,
        retryable: res.status >= 500,
      });
    }
    const contentLen = Number(res.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLen) && contentLen > MAX_RESPONSE_BYTES) {
      throw new SpreadsheetBackendError({
        code: 'CSV_PARSE_ERROR',
        message: 'Ukuran file CSV Google Sheets melebihi batas aman 25 MB.',
        details: 'Perkecil rentang data atau bagi ke beberapa worksheet terpisah.',
        httpStatus: 413,
      });
    }
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
      throw new SpreadsheetBackendError({
        code: 'CSV_PARSE_ERROR',
        message: 'Ukuran file CSV Google Sheets melebihi batas aman 25 MB.',
        details: 'Perkecil rentang data atau bagi ke beberapa worksheet terpisah.',
        httpStatus: 413,
      });
    }
    return parseCsvToSpreadsheetData(text);
  };

  try {
    const data = await attempt(primaryUrl);
    return { data, sourceUrl: primaryUrl, usedFallback: false };
  } catch (err) {
    const canFallback =
      !params.isPublished &&
      (params.mode ?? 'export') === 'export' &&
      Boolean(params.gid) &&
      err instanceof SpreadsheetBackendError &&
      err.retryable;
    if (!canFallback) throw err;

    const fallbackUrl = buildCsvUrl({
      spreadsheetId: params.spreadsheetId,
      isPublished: false,
      gid: params.gid,
      sheetName: params.sheetName,
      mode: 'gviz',
    });
    const data = await attempt(fallbackUrl);
    return { data, sourceUrl: fallbackUrl, usedFallback: true };
  }
}

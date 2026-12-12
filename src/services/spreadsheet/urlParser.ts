import type { CsvTransportMode, ParsedGoogleSheetUrl, SpreadsheetErrorCode } from '../../types/spreadsheet';

export const ALLOWED_GOOGLE_SHEETS_HOST = 'docs.google.com';

export const SAMPLE_PUBLIC_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0';

export class UrlValidationError extends Error {
  readonly code: SpreadsheetErrorCode;
  readonly details: string;

  constructor(code: SpreadsheetErrorCode, message: string, details: string) {
    super(message);
    this.name = 'UrlValidationError';
    this.code = code;
    this.details = details;
  }
}

export interface BuildCsvUrlParams {
  spreadsheetId: string;
  isPublished?: boolean;
  gid?: string;
  sheetName?: string;
  mode?: CsvTransportMode;
}

const VALID_ID_PATTERN = /^[a-zA-Z0-9_-]{10,160}$/;
const VALID_GID_PATTERN = /^-?\d+$/;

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

export function buildCsvUrl({
  spreadsheetId,
  isPublished = false,
  gid,
  sheetName,
  mode = 'export',
}: BuildCsvUrlParams): string {
  if (!VALID_ID_PATTERN.test(spreadsheetId)) {
    throw new UrlValidationError(
      'MISSING_SPREADSHEET_ID',
      'ID Google Spreadsheet tidak valid.',
      'Pastikan URL mengandung ID spreadsheet Google yang valid.',
    );
  }

  const rawGid = gid?.trim() ?? '';
  const hasValidGid = VALID_GID_PATTERN.test(rawGid);
  const safeGid = hasValidGid ? rawGid : '0';
  const trimmedSheet = sheetName?.trim();

  if (isPublished) {
    const base = `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/e/${encodeURIComponent(spreadsheetId)}/pub`;
    const params = new URLSearchParams({
      output: 'csv',
      single: 'true',
      gid: safeGid,
    });
    return `${base}?${params.toString()}`;
  }

  // Google Sheets `/export?format=csv` only accepts numeric `gid`, whereas `/gviz/tq?tqx=out:csv`
  // supports selecting by worksheet `sheet=<name>` when GID is unknown.
  if (trimmedSheet && !hasValidGid) {
    const params = new URLSearchParams({
      tqx: 'out:csv',
      sheet: trimmedSheet,
    });
    return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?${params.toString()}`;
  }

  if (mode === 'gviz') {
    const params = new URLSearchParams({ tqx: 'out:csv' });
    if (trimmedSheet) {
      params.set('sheet', trimmedSheet);
    } else {
      params.set('gid', safeGid);
    }
    return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?${params.toString()}`;
  }

  const params = new URLSearchParams({
    format: 'csv',
    gid: safeGid,
  });
  return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?${params.toString()}`;
}

export function buildMetadataUrl(spreadsheetId: string, isPublished = false): string | null {
  if (isPublished || !VALID_ID_PATTERN.test(spreadsheetId)) {
    return null;
  }
  return `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/htmlview`;
}

export function parseGoogleSpreadsheetUrl(rawInput: string): ParsedGoogleSheetUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new UrlValidationError(
      'INVALID_URL',
      'URL Google Spreadsheet wajib diisi.',
      'Masukkan tautan Google Spreadsheet lengkap, misalnya https://docs.google.com/spreadsheets/d/...',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UrlValidationError(
      'INVALID_URL',
      'Format URL tidak valid.',
      'Gunakan URL lengkap yang diawali https://docs.google.com/spreadsheets/d/...',
    );
  }

  if (parsed.protocol !== 'https:') {
    throw new UrlValidationError(
      'INVALID_URL',
      'URL harus menggunakan protokol HTTPS.',
      'Untuk keamanan, hanya URL https://docs.google.com yang diizinkan.',
    );
  }

  if (parsed.hostname.toLowerCase() !== ALLOWED_GOOGLE_SHEETS_HOST) {
    throw new UrlValidationError(
      'UNSUPPORTED_HOST',
      'Domain URL tidak didukung.',
      `Hanya domain resmi ${ALLOWED_GOOGLE_SHEETS_HOST} yang diterima.`,
    );
  }

  const publishedMatch = /^\/spreadsheets\/d\/e\/([a-zA-Z0-9_-]+)(?:\/|$)/.exec(parsed.pathname);
  if (publishedMatch?.[1]) {
    const spreadsheetId = publishedMatch[1];
    if (!VALID_ID_PATTERN.test(spreadsheetId)) {
      throw new UrlValidationError(
        'MISSING_SPREADSHEET_ID',
        'ID publikasi Google Spreadsheet tidak valid.',
        'Periksa kembali tautan Publish to the web Anda.',
      );
    }
    const gid = extractGid(parsed) ?? '0';
    const csvExportUrl = buildCsvUrl({ spreadsheetId, isPublished: true, gid, mode: 'export' });
    return {
      normalizedUrl: `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/e/${spreadsheetId}/pubhtml?gid=${gid}`,
      spreadsheetId,
      isPublished: true,
      gid,
      csvExportUrl,
      gvizCsvUrl: csvExportUrl,
      metadataUrl: null,
    };
  }

  const standardMatch = /^\/spreadsheets\/d\/([a-zA-Z0-9_-]+)(?:\/|$)/.exec(parsed.pathname);
  if (!standardMatch?.[1] || standardMatch[1] === 'e') {
    throw new UrlValidationError(
      'MISSING_SPREADSHEET_ID',
      'Spreadsheet ID tidak ditemukan pada URL.',
      'Pastikan tautan berbentuk https://docs.google.com/spreadsheets/d/{SPREADSHEET_ID}/edit#gid=0',
    );
  }

  const spreadsheetId = standardMatch[1];
  if (!VALID_ID_PATTERN.test(spreadsheetId)) {
    throw new UrlValidationError(
      'MISSING_SPREADSHEET_ID',
      'Spreadsheet ID terlalu pendek atau mengandung karakter tidak valid.',
      'Periksa kembali bagian /d/{SPREADSHEET_ID}/ pada tautan Google Sheets Anda.',
    );
  }

  const sheetName = parsed.searchParams.get('sheet')?.trim() || undefined;
  const gid = extractGid(parsed) ?? (sheetName ? '' : '0');

  return {
    normalizedUrl: sheetName && !gid
      ? `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`
      : `https://${ALLOWED_GOOGLE_SHEETS_HOST}/spreadsheets/d/${spreadsheetId}/edit#gid=${gid}`,
    spreadsheetId,
    isPublished: false,
    gid,
    sheetName,
    csvExportUrl: buildCsvUrl({ spreadsheetId, isPublished: false, gid, sheetName, mode: 'export' }),
    gvizCsvUrl: buildCsvUrl({ spreadsheetId, isPublished: false, gid, sheetName, mode: 'gviz' }),
    metadataUrl: buildMetadataUrl(spreadsheetId, false),
  };
}

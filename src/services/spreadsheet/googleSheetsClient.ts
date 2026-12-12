import type {
  CsvTransportMode,
  ParsedSpreadsheetData,
  SpreadsheetErrorCode,
  SpreadsheetErrorDetails,
  WorksheetTab,
} from '../../types/spreadsheet';
import { CsvParseError, parseCsvToSpreadsheetData } from './csvParser';
import { buildCsvUrl, buildMetadataUrl } from './urlParser';

const DEFAULT_FETCH_TIMEOUT_MS = 15000;
const METADATA_TIMEOUT_MS = 7000;

export class SpreadsheetClientError extends Error {
  readonly code: SpreadsheetErrorCode;
  readonly details: string;
  readonly corsSuspected: boolean;
  readonly httpStatus?: number;
  readonly retryable: boolean;

  constructor(params: {
    code: SpreadsheetErrorCode;
    message: string;
    details: string;
    corsSuspected?: boolean;
    httpStatus?: number;
    retryable?: boolean;
  }) {
    super(params.message);
    this.name = 'SpreadsheetClientError';
    this.code = params.code;
    this.details = params.details;
    this.corsSuspected = Boolean(params.corsSuspected);
    this.httpStatus = params.httpStatus;
    this.retryable = params.retryable ?? false;
  }

  toErrorDetails(): SpreadsheetErrorDetails {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
      corsSuspected: this.corsSuspected,
      httpStatus: this.httpStatus,
      retryable: this.retryable,
      timestamp: new Date().toISOString(),
    };
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function createLinkedAbortController(
  externalSignal: AbortSignal | undefined,
  timeoutMs: number,
): {
  signal: AbortSignal;
  didTimeout: () => boolean;
  cleanup: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('Request timeout'));
  }, timeoutMs);

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timeoutId);
      externalSignal?.removeEventListener('abort', onExternalAbort);
    },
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

export function extractMetadataFromHtmlView(html: string): {
  title?: string;
  worksheets: WorksheetTab[];
} {
  const titleMatch = /<title>([\s\S]*?)<\/title>/i.exec(html);
  let title: string | undefined;
  if (titleMatch?.[1]) {
    const cleaned = decodeHtmlEntities(titleMatch[1])
      .replace(/\s*-\s*Google (?:Drive|Sheets|Spreadsheets)\s*$/i, '')
      .trim();
    if (cleaned && !/^sign in/i.test(cleaned)) {
      title = cleaned;
    }
  }

  const worksheets: WorksheetTab[] = [];
  const seenGids = new Set<string>();
  const itemsBlockPattern =
    /items\.push\(\{((?:[^"'{}]|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')*)\}\)/g;

  let match: RegExpExecArray | null;
  while ((match = itemsBlockPattern.exec(html)) !== null) {
    const block = match[1] ?? '';
    const nameMatch =
      /(?:^|[,{\s])["']?name["']?\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')/.exec(block);
    const gidMatch =
      /(?:^|[,{\s])["']?gid["']?\s*:\s*(?:"(-?\d+)"|'(-?\d+)'|(-?\d+)(?=\s*[,}\]]|$))/.exec(
        block,
      );
    const gid = gidMatch?.[1] ?? gidMatch?.[2] ?? gidMatch?.[3] ?? '';
    if (!gid || seenGids.has(gid)) {
      continue;
    }
    seenGids.add(gid);
    const rawName = nameMatch?.[1] ?? nameMatch?.[2] ?? '';
    const decodedName = decodeHtmlEntities(decodeJsStringEscapes(rawName)).trim();
    worksheets.push({
      id: `gid:${gid}`,
      gid,
      title: decodedName || `Sheet (GID ${gid})`,
      source: 'discovered',
    });
  }

  const sheetButtonPattern =
    /<li\b[^>]*\bid=["']sheet-button-(-?\d+)["'][^>]*>([\s\S]*?)<\/li>/gi;
  while ((match = sheetButtonPattern.exec(html)) !== null) {
    const gid = match[1] ?? '';
    if (!gid || seenGids.has(gid)) {
      continue;
    }
    seenGids.add(gid);
    const liBody = match[2] ?? '';
    const anchorMatch = /<a\b[^>]*>([\s\S]*?)<\/a>/i.exec(liBody);
    const rawLabel = (anchorMatch?.[1] ?? liBody).replace(/<[^>]*>/g, ' ');
    const decodedName = decodeHtmlEntities(rawLabel).replace(/\s+/g, ' ').trim();
    worksheets.push({
      id: `gid:${gid}`,
      gid,
      title: decodedName || `Sheet (GID ${gid})`,
      source: 'discovered',
    });
  }

  return { title, worksheets };
}

export interface MetadataDiscoveryResult {
  title?: string;
  worksheets: WorksheetTab[];
  corsRestricted: boolean;
  note?: string;
}

export async function fetchSpreadsheetMetadata(
  spreadsheetId: string,
  isPublished = false,
  signal?: AbortSignal,
): Promise<MetadataDiscoveryResult> {
  const metadataUrl = buildMetadataUrl(spreadsheetId, isPublished);
  if (!metadataUrl) {
    return {
      worksheets: [],
      corsRestricted: true,
      note: 'Tautan Publish to the web (/d/e/) tidak mengekspos daftar tab secara otomatis di browser; tambahkan GID atau nama sheet secara manual bila diperlukan.',
    };
  }

  const linked = createLinkedAbortController(signal, METADATA_TIMEOUT_MS);
  try {
    const response = await fetch(metadataUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: linked.signal,
    });

    if (!response.ok) {
      return {
        worksheets: [],
        corsRestricted: response.status === 401 || response.status === 403,
        note: `Metadata tab worksheet tidak tersedia (HTTP ${response.status}). Anda tetap dapat menambahkan GID atau nama worksheet secara manual.`,
      };
    }

    const html = await response.text();
    const extracted = extractMetadataFromHtmlView(html);
    if (!extracted.title && extracted.worksheets.length === 0) {
      return {
        worksheets: [],
        corsRestricted: true,
        note: 'Daftar tab tidak ditemukan di respons htmlview (kemungkinan akses terbatas atau struktur halaman Google berbeda).',
      };
    }

    return {
      title: extracted.title,
      worksheets: extracted.worksheets,
      corsRestricted: false,
    };
  } catch (error) {
    if (isAbortError(error) && !linked.didTimeout() && signal?.aborted) {
      throw error;
    }

    return {
      worksheets: [],
      corsRestricted: true,
      note: 'Penemuan otomatis tab worksheet dibatasi oleh CORS/jaringan browser. Worksheet awal tetap dimuat dan tab lain dapat ditambahkan manual.',
    };
  } finally {
    linked.cleanup();
  }
}

function classifyHttpError(status: number, statusText: string): SpreadsheetClientError {
  if (status === 404) {
    return new SpreadsheetClientError({
      code: 'SPREADSHEET_NOT_FOUND',
      message: 'Spreadsheet atau worksheet tidak ditemukan (HTTP 404).',
      details: 'Periksa kembali Spreadsheet ID dan GID worksheet pada URL Google Spreadsheet Anda.',
      httpStatus: status,
      retryable: false,
    });
  }

  if (status === 401 || status === 403) {
    return new SpreadsheetClientError({
      code: 'SPREADSHEET_INACCESSIBLE',
      message: `Akses Google Spreadsheet ditolak (HTTP ${status}).`,
      details:
        'Pastikan pengaturan berbagi Google Spreadsheet disetel ke "Anyone with the link" -> "Viewer", atau gunakan "Publish to the web".',
      httpStatus: status,
      corsSuspected: true,
      retryable: false,
    });
  }

  if (status === 400) {
    return new SpreadsheetClientError({
      code: 'WORKSHEET_NOT_FOUND',
      message: 'Parameter worksheet tidak valid (HTTP 400).',
      details: 'GID atau nama worksheet tidak dikenali oleh Google Sheets.',
      httpStatus: status,
      retryable: false,
    });
  }

  if (status === 429) {
    return new SpreadsheetClientError({
      code: 'RATE_LIMITED',
      message: 'Batas permintaan Google Sheets tercapai (HTTP 429).',
      details: 'Terlalu banyak sinkronisasi dalam waktu singkat. Naikkan interval sinkronisasi sementara.',
      httpStatus: status,
      retryable: true,
    });
  }

  return new SpreadsheetClientError({
    code: 'HTTP_ERROR',
    message: `Gagal mengambil data Google Sheets (HTTP ${status}${statusText ? ` ${statusText}` : ''}).`,
    details: 'Layanan Google Sheets mengembalikan respons error sementara.',
    httpStatus: status,
    retryable: status >= 500,
  });
}

async function fetchSingleCsvAttempt(
  url: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<ParsedSpreadsheetData & { csvText: string }> {
  const linked = createLinkedAbortController(externalSignal, timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: linked.signal,
    });

    if (!response.ok) {
      throw classifyHttpError(response.status, response.statusText);
    }

    const csvText = await response.text();
    try {
      const parsed = parseCsvToSpreadsheetData(csvText);
      return { ...parsed, csvText };
    } catch (parseErr) {
      if (parseErr instanceof CsvParseError) {
        const isHtml = parseErr.message.includes('HTML');
        throw new SpreadsheetClientError({
          code: isHtml ? 'SPREADSHEET_INACCESSIBLE' : 'CSV_PARSE_ERROR',
          message: parseErr.message,
          details: parseErr.details,
          corsSuspected: isHtml,
          retryable: false,
        });
      }
      throw parseErr;
    }
  } catch (error) {
    if (error instanceof SpreadsheetClientError) {
      throw error;
    }

    if (isAbortError(error)) {
      if (linked.didTimeout() && !externalSignal?.aborted) {
        throw new SpreadsheetClientError({
          code: 'TIMEOUT',
          message: 'Permintaan ke Google Sheets melebihi batas waktu.',
          details: `Google Sheets tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik. Periksa koneksi internet Anda.`,
          retryable: true,
        });
      }
      throw error;
    }

    throw new SpreadsheetClientError({
      code: 'CORS_OR_NETWORK_ERROR',
      message: 'Gagal terhubung ke Google Sheets dari browser (CORS / jaringan).',
      details:
        'Browser memblokir atau gagal memuat URL ekspor CSV. Penyebab paling umum: spreadsheet masih berstatus "Restricted" (Google mengalihkan ke accounts.google.com tanpa header CORS), atau koneksi internet/firewall memblokir docs.google.com. Pastikan izin berbagi disetel ke "Anyone with the link -> Viewer".',
      corsSuspected: true,
      retryable: true,
    });
  } finally {
    linked.cleanup();
  }
}

export interface FetchWorksheetCsvOptions {
  spreadsheetId: string;
  isPublished?: boolean;
  gid?: string;
  sheetName?: string;
  mode?: CsvTransportMode;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface FetchWorksheetCsvResult {
  csvText: string;
  data: ParsedSpreadsheetData;
  sourceUrl: string;
  usedFallback: boolean;
}

export async function fetchWorksheetCsv({
  spreadsheetId,
  isPublished = false,
  gid,
  sheetName,
  mode = 'export',
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  signal,
}: FetchWorksheetCsvOptions): Promise<FetchWorksheetCsvResult> {
  const primaryUrl = buildCsvUrl({
    spreadsheetId,
    isPublished,
    gid,
    sheetName,
    mode,
  });

  try {
    const result = await fetchSingleCsvAttempt(primaryUrl, timeoutMs, signal);
    return {
      csvText: result.csvText,
      data: {
        columns: result.columns,
        rows: result.rows,
        warnings: result.warnings,
        rawRowCount: result.rawRowCount,
      },
      sourceUrl: primaryUrl,
      usedFallback: false,
    };
  } catch (primaryError) {
    if (isAbortError(primaryError) && signal?.aborted) {
      throw primaryError;
    }

    const canTryGvizFallback =
      !isPublished &&
      mode === 'export' &&
      Boolean(gid) &&
      primaryError instanceof SpreadsheetClientError &&
      (primaryError.code === 'CORS_OR_NETWORK_ERROR' ||
        (primaryError.httpStatus !== undefined && primaryError.httpStatus >= 500));

    if (!canTryGvizFallback) {
      throw primaryError;
    }

    const fallbackUrl = buildCsvUrl({
      spreadsheetId,
      isPublished: false,
      gid,
      sheetName,
      mode: 'gviz',
    });

    const fallbackResult = await fetchSingleCsvAttempt(fallbackUrl, timeoutMs, signal);
    return {
      csvText: fallbackResult.csvText,
      data: {
        columns: fallbackResult.columns,
        rows: fallbackResult.rows,
        warnings: fallbackResult.warnings,
        rawRowCount: fallbackResult.rawRowCount,
      },
      sourceUrl: fallbackUrl,
      usedFallback: true,
    };
  }
}

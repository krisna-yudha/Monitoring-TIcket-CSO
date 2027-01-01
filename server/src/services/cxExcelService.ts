import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import Papa from 'papaparse';
import type {
  CxColumnMapping,
  CxEliminationConfig,
  CxEliminationFilterRule,
  CxMyIconContactedMetricSource,
  CxMyIconVoipSurveyRecord,
  CxSbuTargetConfig,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../types/domain.js';
import {
  buildDefaultSbuTargetConfig,
  normalizeCxSbuName,
} from '../utils/cxSbuTargets.js';

const HEADER_HINT_PATTERN =
  /\b(timestamp|tanggal|tgl|waktu|date|nama|name|id|tiket|ticket|site|status|jenis|kategori|category|layanan|hp|telepon|phone|alasan|no)\b/i;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeSpreadsheetFormulaValue(value: string): string {
  if (!value) return '';
  if (FORMULA_PREFIX_RE.test(value)) {
    return `'${value}`;
  }
  return value;
}

function cleanCellText(value: string): string {
  return value.replace(/\u0000/g, '').trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatExcelDate(date: Date): string {
  if (Number.isNaN(date.getTime())) return '';
  const y = date.getUTCFullYear();
  const m = pad2(date.getUTCMonth() + 1);
  const d = pad2(date.getUTCDate());
  const hh = date.getUTCHours();
  const mm = date.getUTCMinutes();
  const ss = date.getUTCSeconds();
  if (hh === 0 && mm === 0 && ss === 0) {
    return `${y}-${m}-${d}`;
  }
  return `${y}-${m}-${d} ${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
}

export function normalizeExcelCellValue(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return cleanCellText(value);
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (value instanceof Date) return formatExcelDate(value);

  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return cleanCellText(value.richText.map((part) => part.text ?? '').join(''));
    }
    if ('text' in value && typeof value.text === 'string') {
      return cleanCellText(value.text);
    }
    if ('result' in value) {
      return normalizeExcelCellValue(value.result as ExcelJS.CellValue);
    }
    if ('error' in value && typeof value.error === 'string') {
      return cleanCellText(value.error);
    }
  }

  return cleanCellText(String(value));
}

function findEffectiveColumnCount(matrix: string[][]): number {
  const maxWidth = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  for (let col = maxWidth - 1; col >= 0; col -= 1) {
    if (matrix.some((row) => cleanCellText(row[col] ?? '').length > 0)) {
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
      if (cleanCellText(row[i] ?? '').length > 0) c += 1;
    }
    return c;
  };
  const threshold = Math.max(2, Math.ceil(effectiveCols * 0.55));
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
      const cell = cleanCellText(row[col] ?? '');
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

function buildParsedResultFromMatrix(
  matrix: string[][],
  sheetNames: string[],
  activeSheetName: string,
): ParsedExcelWorksheetResult {
  if (matrix.length === 0) {
    return {
      sheetNames,
      activeSheetName,
      columns: [],
      rows: [],
      suggestedMapping: {},
    };
  }

  const effectiveCols = findEffectiveColumnCount(matrix);
  if (effectiveCols === 0) {
    return {
      sheetNames,
      activeSheetName,
      columns: [],
      rows: [],
      suggestedMapping: {},
    };
  }

  const headerIdx = detectHeaderRowIndex(matrix, effectiveCols);
  const headerRow = matrix[headerIdx] ?? [];
  const dataRows = matrix.slice(headerIdx + 1);

  const labelCounts = new Map<string, number>();
  const columns: SpreadsheetColumn[] = [];
  for (let idx = 0; idx < effectiveCols; idx += 1) {
    const rawLabel = cleanCellText(headerRow[idx] ?? '');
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

  const rows = dataRows.map((arr, index) => {
    const cells: Record<string, string> = {};
    for (const col of columns) {
      cells[col.key] = cleanCellText(arr[col.index] ?? '');
    }
    return {
      rowNumber: index + 1,
      cells,
    };
  });

  return {
    sheetNames,
    activeSheetName,
    columns,
    rows,
    suggestedMapping: suggestColumnMapping(columns),
  };
}

export function suggestColumnMapping(columns: SpreadsheetColumn[]): CxColumnMapping {
  const norm = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');

  const findByNormalized = (
    checks: Array<(n: string, raw: string) => boolean>,
    excludeKeys: Set<string>,
  ): string | null => {
    for (const check of checks) {
      const found = columns.find(
        (col) => !excludeKeys.has(col.key) && check(norm(col.label), col.label.toLowerCase()),
      );
      if (found) return found.key;
    }
    return null;
  };

  const used = new Set<string>();

  const ticketNoKey = findByNormalized(
    [
      (n) => n === 'idtiket' || n === 'notiket' || n === 'nomortiket',
      (n) => n === 'idpermohonan',
      (n) => n === 'idpermohonanproduk',
      (n) => n.includes('tiket') || n.includes('ticket'),
      (n) => n.includes('permohonan') || n === 'idinsiden' || n === 'idpelanggan',
    ],
    used,
  );
  if (ticketNoKey) used.add(ticketNoKey);

  const customerPhoneKey = findByNormalized(
    [
      (n) => n === 'teleponhp' || n === 'nohp' || n === 'nomorhp',
      (n) => n === 'telepon' || n === 'telp' || n.includes('whatsapp'),
      (n) => n.includes('telepon') || n.includes('phone') || n.includes('kontak'),
    ],
    used,
  );
  if (customerPhoneKey) used.add(customerPhoneKey);

  const categoryKey = findByNormalized(
    [
      (n) => n === 'tipemutasi' || n === 'namakelompok' || n === 'namakondisi',
      (n) => n === 'kategori' || n === 'category' || n === 'tipetiket',
      (n) => n.includes('kategori') || n.includes('layanan') || n.includes('mutasi'),
      (n) => n === 'namaproduk' || n === 'produk',
    ],
    used,
  );
  if (categoryKey) used.add(categoryKey);

  const dateKey = findByNormalized(
    [
      (n) => n === 'waktulapor',
      (n) => n === 'tanggaldisposisipersonil',
      (n) => n === 'tanggalaktivasi',
      (n) => n === 'tanggalpermohonan' || n === 'tanggalinsiden' || n === 'timestamp' || n === 'tanggal',
      (n) => n.startsWith('tanggal') || n.startsWith('waktu') || n.includes('date'),
    ],
    used,
  );
  if (dateKey) used.add(dateKey);

  const customerNameKey = findByNormalized(
    [
      (n) => n === 'namapelanggan' || n === 'namacustomer' || n === 'customername',
      (n) => n === 'nama',
      (n) =>
        (n.includes('customer') || n.includes('pelanggan')) &&
        !n.includes('id') &&
        !n.includes('latlong') &&
        !n.includes('provinsi') &&
        !n.includes('kabupaten') &&
        !n.includes('kecamatan') &&
        !n.includes('kelurahan') &&
        !n.includes('segmen') &&
        !n.includes('stopclock'),
    ],
    used,
  );

  return {
    ticketNoKey,
    customerNameKey,
    customerPhoneKey,
    categoryKey,
    dateKey,
  };
}

export function buildDefaultFrdEliminationConfig(
  columns: SpreadsheetColumn[],
  targetConfig?: CxSbuTargetConfig,
  rows?: Array<{ cells: Record<string, string> }>,
): CxEliminationConfig {
  const norm = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');
  const findCol = (checks: Array<(n: string) => boolean>) => {
    for (const check of checks) {
      const found = columns.find((c) => check(norm(c.label)));
      if (found) return found;
    }
    return null;
  };

  const filterRules: CxEliminationFilterRule[] = [];

  const pelaporCol = findCol([
    (n) => n === 'namapelapor',
    (n) => n.includes('pelapor'),
  ]);
  if (pelaporCol) {
    filterRules.push({
      id: 'frd_pelapor_sbu_bumdes_mitra',
      columnKey: pelaporCol.key,
      operator: 'contains',
      values: ['SBU', 'BUMDES', 'MITRA'],
      reason: 'Pelapor mengandung SBU / BUMDES / MITRA',
    });
  }

  const pelangganCol = findCol([
    (n) => n === 'namapelanggan',
    (n) => n === 'namacustomer',
    (n) => n === 'pelanggan',
  ]);
  if (pelangganCol) {
    filterRules.push({
      id: 'frd_pelanggan_non_pelanggan',
      columnKey: pelangganCol.key,
      operator: 'contains',
      values: ['Non Pelanggan'],
      reason: 'Nama pelanggan: Non Pelanggan',
    });
  }

  const typeCol = findCol([
    (n) => n === 'tipemutasi' || n === 'type' || n === 'tipe' || n === 'tipemutasiactivation',
  ]);
  if (typeCol) {
    filterRules.push({
      id: 'frd_activation_type_deaktivasi_relokasi',
      columnKey: typeCol.key,
      operator: 'contains',
      values: ['Deaktivasi', 'Relokasi'],
      reason: 'Tipe activation: Deaktivasi / Relokasi',
    });
  }

  const sbuCol = findCol([
    (n) => n === 'namasbu',
    (n) => n === 'sbu',
  ]);
  const hasRealSbuData = sbuCol
    ? rows
      ? rows.some((r) => Boolean(normalizeCxSbuName(r.cells[sbuCol.key])))
      : norm(sbuCol.label) === 'namasbu'
    : false;
  const resolvedTargets = targetConfig ?? buildDefaultSbuTargetConfig();

  const samplingConfig =
    sbuCol && hasRealSbuData
      ? {
          enabled: true,
          sbuColumnKey: sbuCol.key,
          seed: crypto.randomBytes(6).toString('hex'),
          aktivasiTargets: Object.fromEntries(
            resolvedTargets.rows.map((r) => [r.sbu, r.aktivasiTargetSampling]),
          ),
          gangguanTargets: Object.fromEntries(
            resolvedTargets.rows.map((r) => [r.sbu, r.gangguanTargetSampling]),
          ),
        }
      : undefined;

  return {
    dedupeByKeys: [],
    requiredNonEmptyKeys: [],
    filterMode: 'eliminate_matching',
    filterRules,
    ...(samplingConfig ? { samplingConfig } : {}),
  };
}

export interface ParsedExcelWorksheetResult {
  sheetNames: string[];
  activeSheetName: string;
  columns: SpreadsheetColumn[];
  rows: Array<{ rowNumber: number; cells: Record<string, string> }>;
  suggestedMapping: CxColumnMapping;
}

export interface CombinedExcelFileInput {
  fileName: string;
  sourceLabel?: string;
  parsed: ParsedExcelWorksheetResult;
}

function inferCombinedSourceLabel(
  fileName: string,
  parsed: ParsedExcelWorksheetResult,
  explicitLabel?: string,
): string {
  if (explicitLabel?.trim()) return explicitLabel.trim();
  const lowerName = fileName.toLowerCase();
  const normHeaders = new Set(
    parsed.columns.map((c) => c.label.toLowerCase().replace(/[^a-z0-9]/g, '')),
  );
  if (
    lowerName.includes('installation') ||
    normHeaders.has('idpermohonan') ||
    normHeaders.has('idpermohonanproduk')
  ) {
    return 'Installation List';
  }
  if (
    lowerName.includes('ticketing') ||
    normHeaders.has('idtiket') ||
    normHeaders.has('idinsiden')
  ) {
    return 'List Ticketing Retail';
  }
  return fileName.replace(/\.(xlsx|xls|csv|tsv)$/i, '') || 'Excel Upload';
}

const UNIFIED_COMBINED_COLUMNS: Array<{
  label: string;
  candidates: string[];
}> = [
  { label: 'Sumber Data', candidates: [] },
  {
    label: 'No Tiket / Permohonan',
    candidates: ['idtiket', 'notiket', 'nomortiket', 'idpermohonan', 'idpermohonanproduk'],
  },
  {
    label: 'ID Pelanggan / Produk',
    candidates: ['idpelanggan', 'idpermohonanproduk', 'idpln', 'idinsiden'],
  },
  {
    label: 'Nama Customer',
    candidates: ['namapelanggan', 'namacustomer', 'customername', 'nama'],
  },
  {
    label: 'No Telepon',
    candidates: ['teleponhp', 'nohp', 'nomorhp', 'telepon', 'telp'],
  },
  {
    label: 'Kategori',
    candidates: ['tipemutasi', 'namakelompok', 'kategori', 'category', 'tipetiket'],
  },
  {
    label: 'Kondisi / Status PA',
    candidates: ['namakondisi', 'statuspa'],
  },
  {
    label: 'Produk',
    candidates: ['namaproduk', 'produk'],
  },
  {
    label: 'SBU',
    candidates: ['namasbu', 'sbu'],
  },
  {
    label: 'KP',
    candidates: ['namakp', 'kp'],
  },
  {
    label: 'Status Sumber',
    candidates: ['statuspermohonan', 'status'],
  },
  {
    label: 'Tanggal',
    candidates: [
      'tanggaldisposisipersonil',
      'waktulapor',
      'tanggalaktivasi',
      'tanggalpermohonan',
      'tanggalinsiden',
    ],
  },
  {
    label: 'Sumber Channel',
    candidates: ['sumberpermohonan', 'namasumber'],
  },
  {
    label: 'Mitra',
    candidates: ['namamitra'],
  },
  {
    label: 'Petugas Lapangan',
    candidates: ['namapetugaslapangan', 'petugaslapangan'],
  },
  {
    label: 'Kota / Kabupaten',
    candidates: ['kabupaten', 'kabupatenpelanggan'],
  },
  {
    label: 'Keterangan / Isi Laporan',
    candidates: ['isilaporan', 'keteranganpermohonan', 'penyebabdetail', 'alasan'],
  },
];

export function combineParsedExcelWorksheets(
  inputs: CombinedExcelFileInput[],
): ParsedExcelWorksheetResult {
  if (inputs.length === 0) {
    return {
      sheetNames: [],
      activeSheetName: '',
      columns: [],
      rows: [],
      suggestedMapping: {},
    };
  }
  if (inputs.length === 1) {
    return inputs[0]!.parsed;
  }

  const normLabel = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');

  // Build unified leading columns + deduplicated union of all raw columns
  const columns: SpreadsheetColumn[] = [];
  const rawNormToColKey = new Map<string, string>();

  for (let i = 0; i < UNIFIED_COMBINED_COLUMNS.length; i += 1) {
    const def = UNIFIED_COMBINED_COLUMNS[i]!;
    columns.push({
      key: `col_${i}`,
      label: def.label,
      rawLabel: def.label,
      index: i,
      isUnnamed: false,
    });
  }

  for (const item of inputs) {
    for (const srcCol of item.parsed.columns) {
      const n = normLabel(srcCol.label);
      if (!n || rawNormToColKey.has(n)) continue;
      // Avoid duplicating exact unified label names
      if (UNIFIED_COMBINED_COLUMNS.some((u) => normLabel(u.label) === n)) continue;

      const idx = columns.length;
      const key = `col_${idx}`;
      rawNormToColKey.set(n, key);
      columns.push({
        key,
        label: srcCol.label,
        rawLabel: srcCol.rawLabel,
        index: idx,
        isUnnamed: srcCol.isUnnamed,
      });
    }
  }

  const combinedRows: Array<{ rowNumber: number; cells: Record<string, string> }> = [];
  let rowCounter = 0;

  for (const item of inputs) {
    const sourceLabel = inferCombinedSourceLabel(item.fileName, item.parsed, item.sourceLabel);
    const srcColByNorm = new Map<string, string>();
    for (const srcCol of item.parsed.columns) {
      const n = normLabel(srcCol.label);
      if (n && !srcColByNorm.has(n)) {
        srcColByNorm.set(n, srcCol.key);
      }
    }

    for (const srcRow of item.parsed.rows) {
      rowCounter += 1;
      const cells: Record<string, string> = {};

      // 1. Unified columns (col_0 .. col_16)
      cells.col_0 = sourceLabel;
      for (let i = 1; i < UNIFIED_COMBINED_COLUMNS.length; i += 1) {
        const def = UNIFIED_COMBINED_COLUMNS[i]!;
        let resolvedVal = '';
        for (const cand of def.candidates) {
          const srcKey = srcColByNorm.get(cand);
          if (srcKey) {
            const v = (srcRow.cells[srcKey] ?? '').trim();
            const isEncryptedHex = i === 3 && /^0x[0-9a-f]{16,}/i.test(v);
            if (v && v !== '-' && !isEncryptedHex) {
              resolvedVal = v;
              break;
            }
          }
        }
        cells[`col_${i}`] = resolvedVal;
      }

      // 2. Preserved raw columns
      for (const srcCol of item.parsed.columns) {
        const n = normLabel(srcCol.label);
        const destKey = n ? rawNormToColKey.get(n) : undefined;
        if (destKey) {
          cells[destKey] = srcRow.cells[srcCol.key] ?? '';
        }
      }

      combinedRows.push({
        rowNumber: rowCounter,
        cells,
      });
    }
  }

  return {
    sheetNames: inputs.flatMap((i) => i.parsed.sheetNames),
    activeSheetName: `Combined (${inputs.length} Files)`.slice(0, 175),
    columns,
    rows: combinedRows,
    suggestedMapping: {
      ticketNoKey: 'col_1',
      customerNameKey: 'col_3',
      customerPhoneKey: 'col_4',
      categoryKey: 'col_5',
      dateKey: 'col_11',
    },
  };
}

function isZipXlsxBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05)
  );
}

function isLegacyOle2XlsBuffer(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1 &&
    buffer[6] === 0x1a &&
    buffer[7] === 0xe1
  );
}

function decodeTextSpreadsheetBuffer(buffer: Buffer): string {
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le').replace(/\u0000/g, '');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buffer.length - 2);
    for (let i = 2; i + 1 < buffer.length; i += 2) {
      swapped[i - 2] = buffer[i + 1]!;
      swapped[i - 1] = buffer[i]!;
    }
    return swapped.toString('utf16le').replace(/\u0000/g, '');
  }
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xef &&
    buffer[1] === 0xbb &&
    buffer[2] === 0xbf
  ) {
    return buffer.subarray(3).toString('utf8').replace(/\u0000/g, '');
  }
  // Heuristic UTF-16LE without BOM
  const sampleLimit = Math.min(buffer.length, 200);
  let nullOddCount = 0;
  for (let i = 1; i < sampleLimit; i += 2) {
    if (buffer[i] === 0) nullOddCount += 1;
  }
  if (sampleLimit >= 8 && nullOddCount > sampleLimit * 0.25) {
    return buffer.toString('utf16le').replace(/\u0000/g, '');
  }
  return buffer.toString('utf8').replace(/\u0000/g, '');
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function parseHtmlTableMatrix(html: string): string[][] {
  const matrix: string[][] = [];
  const rowMatches = html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const rowMatch of rowMatches) {
    const rowHtml = rowMatch[1] ?? '';
    const cells: string[] = [];
    const cellMatches = rowHtml.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi);
    for (const cellMatch of cellMatches) {
      const stripped = decodeHtmlEntities((cellMatch[1] ?? '').replace(/<[^>]+>/g, ' '));
      cells.push(cleanCellText(stripped));
    }
    if (cells.some((c) => c.length > 0)) {
      matrix.push(cells);
    }
  }
  return matrix;
}

export async function parseXlsxBuffer(
  buffer: Buffer,
  requestedSheetName?: string,
): Promise<ParsedExcelWorksheetResult> {
  if (isZipXlsxBuffer(buffer)) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);

    const sheetNames = workbook.worksheets.map((ws) => ws.name);
    if (sheetNames.length === 0) {
      throw new Error('File Excel tidak memiliki worksheet.');
    }

    const targetWs =
      (requestedSheetName
        ? workbook.worksheets.find((ws) => ws.name === requestedSheetName)
        : undefined) ?? workbook.worksheets[0]!;

    const matrix: string[][] = [];
    const maxRow = targetWs.rowCount;
    const maxCol = targetWs.columnCount;

    for (let r = 1; r <= maxRow; r += 1) {
      const row = targetWs.getRow(r);
      const values: string[] = [];
      for (let c = 1; c <= maxCol; c += 1) {
        values.push(normalizeExcelCellValue(row.getCell(c).value));
      }
      if (values.some((cell) => cell.length > 0)) {
        matrix.push(values);
      }
    }

    return buildParsedResultFromMatrix(matrix, sheetNames, targetWs.name);
  }

  if (isLegacyOle2XlsBuffer(buffer)) {
    throw new Error(
      'File .xls berformat binary Excel 97-2003 (BIFF8). Silakan simpan ulang sebagai .xlsx atau gunakan export tab/CSV.',
    );
  }

  const decoded = decodeTextSpreadsheetBuffer(buffer);
  const head = decoded.trimStart().slice(0, 512).toLowerCase();
  if (head.startsWith('<html') || head.startsWith('<!doctype html') || head.startsWith('<table')) {
    const htmlMatrix = parseHtmlTableMatrix(decoded);
    const sheetName = requestedSheetName || 'Sheet1';
    return buildParsedResultFromMatrix(htmlMatrix, [sheetName], sheetName);
  }

  const parsed = Papa.parse<string[]>(decoded, {
    header: false,
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
    delimitersToGuess: ['\t', ',', ';', '|'],
  });

  const matrix = parsed.data.filter((row) =>
    row.some((cell) => cleanCellText(cell ?? '').length > 0),
  );
  const sheetName = requestedSheetName || 'Sheet1';
  return buildParsedResultFromMatrix(matrix, [sheetName], sheetName);
}

const SERVICE_TYPE_LABELS: Record<string, string> = {
  keluhan: 'Keluhan',
  new_activation: 'New Activation',
};

const CALL_STATUS_LABELS: Record<string, string> = {
  pending: 'Belum Dihubungi',
  callback: 'Callback',
  completed: 'Selesai',
  disconnected: 'Tidak Terhubung',
};

const CALL_OUTCOME_LABELS: Record<string, string> = {
  tersambung: 'Tersambung',
  tidak_diangkat: 'Tidak Diangkat',
  sibuk: 'Sibuk',
  nomor_salah: 'Nomor Salah / Tidak Aktif',
  minta_callback: 'Minta Callback',
};

const CONFORMITY_LABELS: Record<string, string> = {
  sesuai: 'Sesuai',
  tidak_sesuai: 'Tidak Sesuai',
  belum_terkonfirmasi: 'Belum Terkonfirmasi',
};

const GANGGUAN_GFORM_EXPORT_HEADERS = [
  'Timestamp',
  'Nama Online CSO',
  'Nama Pelanggan',
  'No telepon',
  'ID Pelanggan',
  'ID Tiket',
  'SBU',
  'Apakah berhasil terhubung ?',
  'Apakah benar saat ini terhubung dengan Bapak/Ibu <Nama Pelanggan>?',
  'Apakah saat ini internet di rumah sudah normal ?',
  'Lalu dengan siapa saat ini saya berbicara?',
  'Apakah Bapak/Ibu mengetahui proses penanganan gangguan ICONNET di rumah sejak pelaporan dilakukan hingga selesai?',
  'Apakah kami bisa meminta nomor telepon Bapak/ibu yang mengetahui penanganan gangguan di rumah Bapak/Ibu?',
  'Nama dan No telepon yang bisa dihubungi',
  'Apakah Bapak/ Ibu bersedia mengikuti survei?',
  'Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?',
  'Waktu yang diinginkan untuk dihubungi kembali (tanggal dan jam)',
  'Apakah terdapat petugas gangguan yang datang ke rumah Bapak/ Ibu?',
  'Apakah petugas menghubungi Bapak/ibu sebelum datang ke lokasi?',
  'Apakah waktu kedatangan petugas sesuai dengan jadwal yang disampaikan?',
  'Apakah petugas cepat datang ke lokasi setelah melapor?',
  'Berapa lama petugas datang setelah pelaporan disampaikan?',
  'Apakah petugas yang datang menggunakan seragam dan atribut perlindungan diri?',
  'Apakah petugas ramah dan sopan ?',
  'Apakah petugas dapat menyelesaikan kendala internet yang dialami?',
  'Apakah petugas meminta/menerima tambahan biaya / tip sebelum meninggalkan lokasi?',
  'Ketika terkendala jaringan internet, Bapak/ ibu menghubungi ke Contact Center , Sales atau Petugas gangguan?',
  'Media apa yang digunakan ketika bapak/ ibu melapor ke Contact Center?',
  'Apakah Bapak/Ibu mudah terhubung dengan Agent Customer Service kami?',
  'Apakah Customer Service kami cepat dalam merespon pertanyaan Bapak/ Ibu?',
  'Apakah Customer Service kami memberikan solusi yang Bapak/ibu dibutuhkan?',
  'Apakah pada ICRM Customer Information, pelanggan sudah menghubungkan akun MyICON+?',
  'Apakah Bapak/Ibu puas terhadap aplikasi MYICON+?',
  'Fitur apa yang sangat bermanfaat untuk bapak/ibu?',
  'Apakah Bapak/Ibu pernah mengalami kendala pada saat menggunakan aplikasi MYICON+?',
  'Mohon informasikan kendala yang pernah dialami',
  'Saran terhadap MyICON+',
  'Apakah Bapak/Ibu sudah mengunduh aplikasi MyICON+ ?',
  'Apakah Bapak/Ibu sudah pernah menggunakan aplikasi MyICON+?',
  'Setelah diberikan panduan, apakah pelanggan berhasil menghubungkan akun?',
  'CSAT (Skala 1-4)',
  'NPS (Skala 1-10)',
  'Saran untuk meningkatkan layanan ICONNET',
  'Apakah survei ini lengkap?',
  'Masukkan keterangan tambahan',
  'Apakah memerlukan tindak lanjut Negative Solver?',
] as const;

const AKTIVASI_GFORM_EXPORT_HEADERS = [
  'Timestamp',
  'Nama Online CSO',
  'Nama Pelanggan',
  'No telepon',
  'ID Pelanggan',
  'ID Permohonan',
  'SBU',
  'Apakah berhasil terhubung ?',
  'Apakah benar saat ini terhubung dengan Bapak/Ibu <Nama Pelanggan>?',
  'Lalu dengan siapa saat ini saya berbicara?',
  'Apakah Bapak/Ibu mengetahui proses pemasangan ICONNET di rumah sejak pendaftaran hingga aktivasi?',
  'Apakah kami bisa meminta nomor telepon Bapak/ibu yang mengetahui proses pemasangannya?',
  'Nama dan No telepon yang bisa dihubungi',
  'Apakah Bapak/ Ibu bersedia mengikuti survei?',
  'Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?',
  'Waktu yang diinginkan untuk dihubungi kembali (tanggal dan jam)',
  'Apakah layanan ICONNET Bapak/Ibu sudah bisa digunakan?',
  'Apakah Bapak/Ibu ingin melanjutkan survei ini? (Terdapat kendala)',
  'Apakah Bapak/Ibu mudah dalam mendaftar layanan ICONNET?',
  'Media apa yang digunakan untuk pendaftaran?',
  'Setelah melakukan pembayaran, apakah petugas cepat melakukan survei ke lokasi dan instalasi?',
  'Apakah petugas meminta/menerima tambahan biaya / tip sebelum meninggalkan lokasi?',
  'Apakah Bapak/ibu mendapatkan penjelasan terkait ketentuan berlangganan oleh petugas ?',
  'Berapa lama realisasi pemasangan internet di rumah Bapak/ibu sejak pembayaran?',
  'Apakah petugas melakukan pemasangan perangkat dengan rapi?',
  'Apakah petugas ramah dan sopan ?',
  'Apakah petugas yang datang menggunakan seragam dan atribut perlindungan diri?',
  'Apakah kecepatan internet yang didapatkan sesuai dengan paket yang dipilih?',
  'Apakah Bapak/ibu pernah menghubungi Contact Center ICONNET',
  'CSAT (Skala 1-4)',
  'NPS (Skala 1-10)',
  'Saran untuk meningkatkan layanan ICONNET',
  'Apakah survei ini lengkap?',
  'Masukkan keterangan tambahan',
  'Apakah memerlukan tindak lanjut Negative Solver?',
] as const;

const AKTIVASI_EXTRA_UNIFIED_HEADERS = [
  'ID Permohonan (Aktivasi)',
  'Apakah layanan ICONNET Bapak/Ibu sudah bisa digunakan?',
  'Apakah Bapak/Ibu ingin melanjutkan survei ini? (Terdapat kendala)',
  'Apakah Bapak/Ibu mudah dalam mendaftar layanan ICONNET?',
  'Media apa yang digunakan untuk pendaftaran?',
  'Setelah melakukan pembayaran, apakah petugas cepat melakukan survei ke lokasi dan instalasi?',
  'Apakah Bapak/ibu mendapatkan penjelasan terkait ketentuan berlangganan oleh petugas ?',
  'Berapa lama realisasi pemasangan internet di rumah Bapak/ibu sejak pembayaran?',
  'Apakah petugas melakukan pemasangan perangkat dengan rapi?',
  'Apakah kecepatan internet yang didapatkan sesuai dengan paket yang dipilih?',
  'Apakah Bapak/ibu pernah menghubungi Contact Center ICONNET',
] as const;

const SYSTEM_SUMMARY_HEADERS = [
  'Batch',
  'Sumber Data',
  'Produk',
  'Jenis Layanan',
  'Status Antrean',
  'Status Panggilan',
  'Kesesuaian',
  'Alasan Ketidaksesuaian',
  'Jadwal Callback',
];

function sanitizeExportText(value?: string | null): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || /^0x[0-9a-f]{16,}/i.test(trimmed)) return '';
  return trimmed;
}

function buildColumnLookup(extraColumns: SpreadsheetColumn[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const col of extraColumns) {
    const norm = col.label.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm && !map.has(norm)) {
      map.set(norm, col.key);
    }
  }
  return map;
}

function pickCellFromLookup(
  ticket: CxTicketRecord,
  lookup: Map<string, string>,
  candidates: string[],
  fallbackKey?: string,
): string {
  for (const name of candidates) {
    const key = lookup.get(name);
    if (!key) continue;
    const val = sanitizeExportText(ticket.cells[key]);
    if (val) return val;
  }
  return fallbackKey ? sanitizeExportText(ticket.cells[fallbackKey]) : '';
}

function buildSystemSummaryValues(
  ticket: CxTicketRecord,
  lookup: Map<string, string>,
): string[] {
  return [
    ticket.batchName ?? ticket.batchId,
    pickCellFromLookup(ticket, lookup, ['sumberdata', 'sumberpermohonan'], 'col_0'),
    pickCellFromLookup(ticket, lookup, ['namaproduk', 'produk'], 'col_7'),
    ticket.serviceType ? (SERVICE_TYPE_LABELS[ticket.serviceType] ?? ticket.serviceType) : '',
    CALL_STATUS_LABELS[ticket.callStatus] ?? ticket.callStatus,
    ticket.callOutcome ? (CALL_OUTCOME_LABELS[ticket.callOutcome] ?? ticket.callOutcome) : '',
    ticket.conformityStatus
      ? (CONFORMITY_LABELS[ticket.conformityStatus] ?? ticket.conformityStatus)
      : '',
    ticket.discrepancyReason ?? '',
    ticket.callbackAt ?? '',
  ];
}

function buildGangguanGformValues(
  ticket: CxTicketRecord,
  lookup: Map<string, string>,
): string[] {
  const ans = ticket.formAnswers ?? {};
  const safeCustomer =
    sanitizeExportText(ans.namaPelanggan) || sanitizeExportText(ticket.customerName);
  return [
    ticket.formUpdatedAt || ticket.formSubmittedAt || '',
    ans.namaOnlineCso ?? ticket.assignedToName ?? '',
    safeCustomer,
    ans.noTelepon ?? sanitizeExportText(ticket.customerPhone),
    ans.idPelanggan ??
      pickCellFromLookup(ticket, lookup, ['idpelanggan', 'idpelangganproduk', 'idpln'], 'col_2'),
    ans.idTiket ?? (ticket.serviceType === 'new_activation' ? '' : (ticket.ticketNo ?? '')),
    ans.sbu ?? '',
    ans.berhasilTerhubung ??
      (ticket.callOutcome === 'tersambung'
        ? 'Ya'
        : ticket.callOutcome
          ? 'Tidak'
          : ''),
    ans.greetingStatus ?? '',
    ans.kondisiInternet ?? '',
    ans.namaResponderLain ?? '',
    ans.mengetahuiProses ?? '',
    ans.bersediaKontakLain ?? '',
    ans.kontakAlternatif ?? '',
    ans.bersediaSurvei ?? '',
    ans.bersediaDihubungiLain ?? '',
    ans.waktuDihubungi ?? '',
    ans.adaPetugasDatang ?? '',
    ans.petugasMenghubungiSebelumDatang ?? '',
    ans.petugasSesuaiJadwal ?? '',
    ans.petugasCepatDatang ?? '',
    ans.lamaPetugasDatang ?? '',
    ans.petugasPakaiSeragamApd ?? '',
    ans.petugasRamahSopan ?? '',
    ans.petugasSelesaikanKendala ?? '',
    ans.petugasMintaBiayaTip ?? '',
    ans.pilihanKontak ?? '',
    ans.kanalCc ?? '',
    ans.ccMudahTerhubung ?? '',
    ans.ccCepatRespon ?? '',
    ans.ccMemberiSolusi ?? '',
    ans.icrmSudahHubungkanMyIcon ?? '',
    ans.puasMyIcon ?? '',
    ans.fiturBermanfaatMyIcon ?? '',
    ans.kendalaMyIcon ?? '',
    ans.detailKendalaMyIcon ?? '',
    ans.saranMyIcon ?? '',
    ans.downloadMyIcon ?? '',
    ans.penggunaanMyIcon ?? '',
    ans.statusHubungkanAkun ?? '',
    ans.csatScore !== undefined ? String(ans.csatScore) : '',
    ans.npsScore !== undefined ? String(ans.npsScore) : '',
    ans.saranIconnet ?? '',
    ans.statusKelengkapan ?? '',
    ans.keteranganTambahan ?? ticket.agentNotes ?? '',
    (ans.tindakLanjutNs ?? []).join('; '),
  ];
}

function buildAktivasiGformValues(
  ticket: CxTicketRecord,
  lookup: Map<string, string>,
): string[] {
  const ans = ticket.formAnswers ?? {};
  const safeCustomer =
    sanitizeExportText(ans.namaPelanggan) || sanitizeExportText(ticket.customerName);
  return [
    ticket.formUpdatedAt || ticket.formSubmittedAt || '',
    ans.namaOnlineCso ?? ticket.assignedToName ?? '',
    safeCustomer,
    ans.noTelepon ?? sanitizeExportText(ticket.customerPhone),
    ans.idPelanggan ??
      pickCellFromLookup(
        ticket,
        lookup,
        ['idpelanggan', 'idpelangganproduk', 'idpermohonanproduk', 'idpln'],
        'col_2',
      ),
    ans.idPermohonan ?? (ticket.ticketNo ?? ''),
    ans.sbu ?? '',
    ans.berhasilTerhubung ??
      (ticket.callOutcome === 'tersambung'
        ? 'Ya'
        : ticket.callOutcome
          ? 'Tidak'
          : ''),
    ans.greetingStatus ?? '',
    ans.namaResponderLain ?? '',
    ans.mengetahuiProses ?? '',
    ans.bersediaKontakLain ?? '',
    ans.kontakAlternatif ?? '',
    ans.bersediaSurvei ?? '',
    ans.bersediaDihubungiLain ?? '',
    ans.waktuDihubungi ?? '',
    ans.layananBisaDigunakan ?? '',
    ans.lanjutSurveiKendala ?? '',
    ans.mudahMendaftar ?? '',
    ans.mediaPendaftaran ?? '',
    ans.petugasCepatSurveiInstalasi ?? '',
    ans.petugasMintaBiayaTip ?? '',
    ans.penjelasanKetentuanBerlangganan ?? '',
    ans.realisasiPemasangan ?? '',
    ans.pemasanganPerangkatRapi ?? '',
    ans.petugasRamahSopan ?? '',
    ans.petugasPakaiSeragamApd ?? '',
    ans.kecepatanSesuaiPaket ?? '',
    ans.pernahHubungiCc ?? '',
    ans.csatScore !== undefined ? String(ans.csatScore) : '',
    ans.npsScore !== undefined ? String(ans.npsScore) : '',
    ans.saranIconnet ?? '',
    ans.statusKelengkapan ?? '',
    ans.keteranganTambahan ?? ticket.agentNotes ?? '',
    (ans.tindakLanjutNs ?? []).join('; '),
  ];
}

function isAktivasiTicket(ticket: CxTicketRecord): boolean {
  return ticket.serviceType === 'new_activation' || ticket.formAnswers?.formVersion === 'aktivasi_v1';
}

function buildAktivasiExtraUnifiedValues(ticket: CxTicketRecord): string[] {
  const ans = ticket.formAnswers ?? {};
  return [
    ans.idPermohonan ?? (isAktivasiTicket(ticket) ? (ticket.ticketNo ?? '') : ''),
    ans.layananBisaDigunakan ?? '',
    ans.lanjutSurveiKendala ?? '',
    ans.mudahMendaftar ?? '',
    ans.mediaPendaftaran ?? '',
    ans.petugasCepatSurveiInstalasi ?? '',
    ans.penjelasanKetentuanBerlangganan ?? '',
    ans.realisasiPemasangan ?? '',
    ans.pemasanganPerangkatRapi ?? '',
    ans.kecepatanSesuaiPaket ?? '',
    ans.pernahHubungiCc ?? '',
  ];
}

export interface CxExportOptions {
  serviceType?: 'keluhan' | 'new_activation';
}

function resolveExportMode(
  tickets: CxTicketRecord[],
  options?: CxExportOptions,
): 'keluhan' | 'new_activation' | 'mixed' {
  if (options?.serviceType === 'new_activation') return 'new_activation';
  if (options?.serviceType === 'keluhan') return 'keluhan';
  if (tickets.length === 0) return 'keluhan';
  const hasAktivasi = tickets.some((t) => isAktivasiTicket(t));
  const hasGangguan = tickets.some((t) => !isAktivasiTicket(t));
  if (hasAktivasi && !hasGangguan) return 'new_activation';
  if (hasAktivasi && hasGangguan) return 'mixed';
  return 'keluhan';
}

function buildExportMatrix(
  tickets: CxTicketRecord[],
  extraColumns: SpreadsheetColumn[],
  mode: 'keluhan' | 'new_activation' | 'mixed' = 'keluhan',
): { headers: string[]; rows: string[][] } {
  const lookup = buildColumnLookup(extraColumns);

  if (mode === 'new_activation') {
    const headers = [...AKTIVASI_GFORM_EXPORT_HEADERS, ...SYSTEM_SUMMARY_HEADERS];
    const rows = tickets.map((ticket) =>
      [...buildAktivasiGformValues(ticket, lookup), ...buildSystemSummaryValues(ticket, lookup)].map(
        (v) => sanitizeSpreadsheetFormulaValue(v),
      ),
    );
    return { headers, rows };
  }

  if (mode === 'mixed') {
    const headers = [
      ...GANGGUAN_GFORM_EXPORT_HEADERS,
      ...AKTIVASI_EXTRA_UNIFIED_HEADERS,
      ...SYSTEM_SUMMARY_HEADERS,
    ];
    const rows = tickets.map((ticket) =>
      [
        ...buildGangguanGformValues(ticket, lookup),
        ...buildAktivasiExtraUnifiedValues(ticket),
        ...buildSystemSummaryValues(ticket, lookup),
      ].map((v) => sanitizeSpreadsheetFormulaValue(v)),
    );
    return { headers, rows };
  }

  const headers = [...GANGGUAN_GFORM_EXPORT_HEADERS, ...SYSTEM_SUMMARY_HEADERS];
  const rows = tickets.map((ticket) =>
    [...buildGangguanGformValues(ticket, lookup), ...buildSystemSummaryValues(ticket, lookup)].map(
      (v) => sanitizeSpreadsheetFormulaValue(v),
    ),
  );
  return { headers, rows };
}

function appendMatrixWorksheet(
  workbook: ExcelJS.Workbook,
  title: string,
  matrix: { headers: string[]; rows: string[][] },
) {
  const sheet = workbook.addWorksheet(title, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const headerRow = sheet.addRow(matrix.headers);
  headerRow.font = { bold: true };
  for (const row of matrix.rows) {
    sheet.addRow(row);
  }
  sheet.columns.forEach((col) => {
    col.width = 24;
  });
}

export async function buildCxResultsWorkbook(
  tickets: CxTicketRecord[],
  extraColumns: SpreadsheetColumn[],
  options?: CxExportOptions,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const mode = resolveExportMode(tickets, options);

  if (mode === 'new_activation') {
    appendMatrixWorksheet(
      workbook,
      'Survei Aktivasi',
      buildExportMatrix(tickets, extraColumns, 'new_activation'),
    );
  } else if (mode === 'mixed') {
    const gangguanTickets = tickets.filter((t) => !isAktivasiTicket(t));
    const aktivasiTickets = tickets.filter((t) => isAktivasiTicket(t));
    appendMatrixWorksheet(
      workbook,
      'Survei Gangguan',
      buildExportMatrix(gangguanTickets, extraColumns, 'keluhan'),
    );
    appendMatrixWorksheet(
      workbook,
      'Survei Aktivasi',
      buildExportMatrix(aktivasiTickets, extraColumns, 'new_activation'),
    );
  } else {
    appendMatrixWorksheet(
      workbook,
      'Survei Gangguan',
      buildExportMatrix(tickets, extraColumns, 'keluhan'),
    );
  }

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildCxResultsCsv(
  tickets: CxTicketRecord[],
  extraColumns: SpreadsheetColumn[],
  options?: CxExportOptions,
): string {
  const mode = resolveExportMode(tickets, options);
  const { headers, rows } = buildExportMatrix(tickets, extraColumns, mode);
  const csv = Papa.unparse({
    fields: headers.map((h) => sanitizeSpreadsheetFormulaValue(h)),
    data: rows,
  });
  return `\uFEFF${csv}`;
}

const MYICON_VOIP_GFORM_HEADERS = [
  'Timestamp',
  'Nama Online CSO',
  'Nama Pelanggan',
  'No telepon',
  'ID Pelanggan',
  'ID Permohonan',
  'SBU',
  'Apakah berhasil terhubung ?',
  'Greeting',
  'Kesediaan mengikuti survei',
  'Apakah dapat dihubungi di jam lain?',
  'Waktu dihubungi',
  'Kepuasan aplikasi MyICON+',
  'Kendala aplikasi MyICON+ (jika tidak puas)',
  'Jenis smartphone',
  'Fitur bermanfaat MyICON+',
  'Pernah menggunakan VoIP MyICON+',
  'Frekuensi penggunaan VoIP',
  'Puas kualitas suara VoIP',
  'VoIP lebih hemat biaya',
  'Pernah mengalami kendala VoIP',
  'Detail kendala yang pernah dialami',
  'Saran VoIP',
  'Saran terhadap MyICON+',
  'Apakah survei ini lengkap?',
  'Keterangan tambahan',
  'Tindak lanjut Advance Solver',
  'Status Call',
  'Penyebab Tidak Terhubung',
  'Jadwal Callback',
  'Agen Pelaksana',
] as const;

const CALL_STATUS_ID_LABELS: Record<string, string> = {
  pending: 'Pending',
  callback: 'Callback',
  completed: 'Selesai',
  disconnected: 'Tidak Terhubung',
};

const CALL_OUTCOME_ID_LABELS: Record<string, string> = {
  tersambung: 'Tersambung',
  tidak_diangkat: 'Tidak Diangkat',
  sibuk: 'Sibuk',
  nomor_salah: 'Nomor Salah / Tidak Aktif',
  minta_callback: 'Minta Callback',
};

function buildMyIconVoipExportMatrix(surveys: CxMyIconVoipSurveyRecord[]): {
  headers: string[];
  rows: string[][];
} {
  const headers = [...MYICON_VOIP_GFORM_HEADERS];
  const rows = surveys.map((s) => {
    const a = s.formAnswers ?? {};
    const featureLabel =
      a.fiturBermanfaatMyIcon === 'Yang lain:' && a.fiturBermanfaatMyIconLainnya?.trim()
        ? `Yang lain: ${a.fiturBermanfaatMyIconLainnya.trim()}`
        : (a.fiturBermanfaatMyIcon ?? '');
    const values = [
      s.formUpdatedAt || s.formSubmittedAt || '',
      a.namaOnlineCso || s.agentName || '',
      a.namaPelanggan || s.customerName || '',
      a.noTelepon || s.customerPhone || '',
      a.idPelanggan || s.idPelanggan || '',
      a.idPermohonan || s.idPermohonan || '',
      a.sbu || s.sbu || '',
      a.berhasilTerhubung ?? (s.callOutcome === 'tersambung' ? 'Ya' : 'Tidak'),
      a.greetingStatus ?? '',
      a.bersediaSurvei ?? '',
      a.bersediaDihubungiLain ?? '',
      a.waktuDihubungi ?? '',
      a.kepuasanMyIcon ?? '',
      a.kendalaMyIconTidakPuas ?? '',
      a.jenisSmartphone ?? '',
      featureLabel,
      a.pernahGunakanVoip ?? '',
      a.frekuensiVoip ?? '',
      a.puasKualitasSuaraVoip ?? '',
      a.voipHematBiaya ?? '',
      a.kendalaVoip ?? '',
      a.detailKendala ?? '',
      a.saranVoip ?? '',
      a.saranMyIcon ?? '',
      a.statusKelengkapan ?? s.statusKelengkapan ?? '',
      a.keteranganTambahan ?? s.agentNotes ?? '',
      (a.tindakLanjutAdvanceSolver ?? []).join('; '),
      CALL_STATUS_ID_LABELS[s.callStatus] ?? s.callStatus,
      s.callOutcome && s.callOutcome !== 'tersambung'
        ? (CALL_OUTCOME_ID_LABELS[s.callOutcome] ?? s.callOutcome)
        : '',
      s.callbackAt ?? '',
      s.agentName ?? '',
    ];
    return values.map((v) => sanitizeSpreadsheetFormulaValue(v));
  });
  return { headers, rows };
}

export async function buildMyIconVoipSurveyWorkbook(
  surveys: CxMyIconVoipSurveyRecord[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  appendMatrixWorksheet(
    workbook,
    'Rating MyICON+ & VoIP',
    buildMyIconVoipExportMatrix(surveys),
  );
  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

export function buildMyIconVoipSurveyCsv(surveys: CxMyIconVoipSurveyRecord[]): string {
  const { headers, rows } = buildMyIconVoipExportMatrix(surveys);
  const csv = Papa.unparse({
    fields: headers.map((h) => sanitizeSpreadsheetFormulaValue(h)),
    data: rows,
  });
  return `\uFEFF${csv}`;
}

export interface CxShiftReportExportPayload {
  reportDateLabel: string;
  trendStartLabel: string;
  trendEndLabel: string;
  scopeLabel: string;
  teamLabel: string;
  officerCount: number;
  existingSurvey: {
    aktivasiSuccess: number;
    aktivasiRespondensi: number;
    gangguanSuccess: number;
    gangguanRespondensi: number;
    totalSuccess: number;
    totalRespondensi: number;
  };
  voip?: {
    enabled: boolean;
    dailySuccess: number;
    dailyTotal: number;
    sinceDateLabel: string;
    cumulativeSuccess: number;
    cumulativeTotal: number;
  };
  includeMyIconLinkage: boolean;
  includeMyIconSatisfaction: boolean;
  includeVoipDaily: boolean;
  myIconContactedSource: CxMyIconContactedMetricSource;
  dailyRows: Array<{
    label: string;
    myIconLinkedCount: number;
    contactedCount: number;
    myIconSatisfiedCount: number;
    myIconUnsatisfiedCount: number;
    voipSatisfiedCount: number;
    voipUnsatisfiedCount: number;
  }>;
  notes: string[];
  renderedText: string;
}

function formatRatioPct(numerator: number, denominator: number): string {
  if (denominator <= 0) return '0%';
  return `${Math.round((numerator / denominator) * 100)}%`;
}

export async function buildCxShiftReportWorkbook(
  payload: CxShiftReportExportPayload,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  const summarySheet = workbook.addWorksheet('Laporan Off-Duty');

  const addSafeRow = (cells: Array<string | number>) =>
    summarySheet.addRow(
      cells.map((v) =>
        typeof v === 'number' ? v : sanitizeSpreadsheetFormulaValue(String(v ?? '')),
      ),
    );

  const titleRow = addSafeRow(['Laporan Off-Duty Customer Experience']);
  titleRow.font = { bold: true, size: 13 };
  addSafeRow(['Tanggal Laporan', payload.reportDateLabel]);
  addSafeRow(['Rentang Tren Harian', `${payload.trendStartLabel} - ${payload.trendEndLabel}`]);
  addSafeRow(['Cakupan', payload.scopeLabel]);
  addSafeRow(['Nama Tim', payload.teamLabel]);
  addSafeRow(['Jumlah CSO On-Duty', payload.officerCount]);
  addSafeRow([]);

  const existingHeader = addSafeRow([
    'Survei Kepuasan Pelanggan Existing',
    'Success Call',
    'Respondensi',
    'Persentase Success',
  ]);
  existingHeader.font = { bold: true };
  addSafeRow([
    'Aktivasi',
    payload.existingSurvey.aktivasiSuccess,
    payload.existingSurvey.aktivasiRespondensi,
    formatRatioPct(
      payload.existingSurvey.aktivasiSuccess,
      payload.existingSurvey.aktivasiRespondensi,
    ),
  ]);
  addSafeRow([
    'Gangguan',
    payload.existingSurvey.gangguanSuccess,
    payload.existingSurvey.gangguanRespondensi,
    formatRatioPct(
      payload.existingSurvey.gangguanSuccess,
      payload.existingSurvey.gangguanRespondensi,
    ),
  ]);
  const totalExistingRow = addSafeRow([
    'Total Aktivasi & Gangguan',
    payload.existingSurvey.totalSuccess,
    payload.existingSurvey.totalRespondensi,
    formatRatioPct(payload.existingSurvey.totalSuccess, payload.existingSurvey.totalRespondensi),
  ]);
  totalExistingRow.font = { bold: true };

  if (payload.voip?.enabled) {
    addSafeRow([]);
    const voipHeader = addSafeRow(['Survei Kualitas Suara VoIP MyICON+', 'Success Call', 'Respondensi', 'Persentase Success']);
    voipHeader.font = { bold: true };
    addSafeRow([
      `Hari Ini (${payload.reportDateLabel})`,
      payload.voip.dailySuccess,
      payload.voip.dailyTotal,
      formatRatioPct(payload.voip.dailySuccess, payload.voip.dailyTotal),
    ]);
    addSafeRow([
      `Akumulasi Sejak ${payload.voip.sinceDateLabel}`,
      payload.voip.cumulativeSuccess,
      payload.voip.cumulativeTotal,
      formatRatioPct(payload.voip.cumulativeSuccess, payload.voip.cumulativeTotal),
    ]);
  }

  addSafeRow([]);
  const noteHeader = addSafeRow(['Catatan (Note)']);
  noteHeader.font = { bold: true };
  addSafeRow([`Pada tanggal ${payload.reportDateLabel}. Tim CX terdapat ${payload.officerCount} Customer Service Officer.`]);
  for (const note of payload.notes) {
    if (note.trim()) {
      addSafeRow([note.trim()]);
    }
  }

  addSafeRow([]);
  const textHeader = addSafeRow(['Template Teks Siap Kirim']);
  textHeader.font = { bold: true };
  for (const line of payload.renderedText.split(/\r?\n/)) {
    addSafeRow([line]);
  }

  summarySheet.getColumn(1).width = 48;
  summarySheet.getColumn(2).width = 22;
  summarySheet.getColumn(3).width = 18;
  summarySheet.getColumn(4).width = 20;

  // Sheet 2: Rekap Harian
  const dailySheet = workbook.addWorksheet('Rekap Harian', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  const contactedColTitle =
    payload.myIconContactedSource === 'myicon_users'
      ? 'Pengguna MyICON+ Dihubungi (Form)'
      : 'Pelanggan MyICON+ Dihubungi (Terhubung)';

  const headers: string[] = ['Tanggal'];
  if (payload.includeMyIconLinkage) headers.push('Berhasil Menghubungkan MyICON+');
  if (payload.includeMyIconSatisfaction) {
    headers.push(contactedColTitle, 'MyICON+ Puas', 'MyICON+ Tidak Puas');
  }
  if (payload.includeVoipDaily) {
    headers.push('VoIP Puas', 'VoIP Tidak Puas');
  }

  const dailyHeaderRow = dailySheet.addRow(headers.map((h) => sanitizeSpreadsheetFormulaValue(h)));
  dailyHeaderRow.font = { bold: true };

  let sumLinked = 0;
  let sumContacted = 0;
  let sumMyIconSat = 0;
  let sumMyIconUnsat = 0;
  let sumVoipSat = 0;
  let sumVoipUnsat = 0;

  for (const r of payload.dailyRows) {
    sumLinked += r.myIconLinkedCount;
    sumContacted += r.contactedCount;
    sumMyIconSat += r.myIconSatisfiedCount;
    sumMyIconUnsat += r.myIconUnsatisfiedCount;
    sumVoipSat += r.voipSatisfiedCount;
    sumVoipUnsat += r.voipUnsatisfiedCount;

    const rowVals: Array<string | number> = [sanitizeSpreadsheetFormulaValue(r.label)];
    if (payload.includeMyIconLinkage) rowVals.push(r.myIconLinkedCount);
    if (payload.includeMyIconSatisfaction) {
      rowVals.push(r.contactedCount, r.myIconSatisfiedCount, r.myIconUnsatisfiedCount);
    }
    if (payload.includeVoipDaily) {
      rowVals.push(r.voipSatisfiedCount, r.voipUnsatisfiedCount);
    }
    dailySheet.addRow(rowVals);
  }

  const totalRowVals: Array<string | number> = ['Total'];
  if (payload.includeMyIconLinkage) totalRowVals.push(sumLinked);
  if (payload.includeMyIconSatisfaction) {
    totalRowVals.push(sumContacted, sumMyIconSat, sumMyIconUnsat);
  }
  if (payload.includeVoipDaily) {
    totalRowVals.push(sumVoipSat, sumVoipUnsat);
  }
  const totalDailyRow = dailySheet.addRow(totalRowVals);
  totalDailyRow.font = { bold: true };

  dailySheet.columns.forEach((col, idx) => {
    col.width = idx === 0 ? 16 : 32;
  });

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

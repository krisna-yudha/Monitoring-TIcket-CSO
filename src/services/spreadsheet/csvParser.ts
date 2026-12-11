import Papa from 'papaparse';
import type { ParsedSpreadsheetData, SpreadsheetColumn, SpreadsheetRow } from '../../types/spreadsheet';

const FORMULA_INJECTION_PREFIX = /^[\s]*[=+\-@\t\r]/;

export class CsvParseError extends Error {
  readonly details: string;

  constructor(message: string, details: string) {
    super(message);
    this.name = 'CsvParseError';
    this.details = details;
  }
}

export function looksLikeHtmlResponse(payload: string): boolean {
  const sample = payload.trimStart().slice(0, 512).toLowerCase();
  return (
    sample.startsWith('<!doctype html') ||
    sample.startsWith('<html') ||
    (sample.includes('<head>') && sample.includes('<body'))
  );
}

export function sanitizeCsvExportCell(value: string): string {
  if (!value) {
    return '';
  }
  return FORMULA_INJECTION_PREFIX.test(value) ? `'${value}` : value;
}

function findEffectiveColumnCount(matrix: string[][]): number {
  const maxWidth = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  for (let col = maxWidth - 1; col >= 0; col -= 1) {
    const hasContent = matrix.some((row) => (row[col] ?? '').trim().length > 0);
    if (hasContent) {
      return col + 1;
    }
  }
  return 0;
}

const HEADER_HINT_PATTERN =
  /\b(timestamp|tanggal|tgl|waktu|date|nama|name|id|tiket|ticket|site|status|jenis|alasan|no)\b/i;

/**
 * Google Sheets exported from operational dashboards often include 1-3 sparse
 * title/section/instruction rows above the actual table headers (e.g. "CTK E&M",
 * "ESKALASI", "ID TIKET | <<<<<<<masukan disini"). Detect the true header row.
 */
function detectHeaderRowIndex(rows: string[][], effectiveCols: number): number {
  if (rows.length <= 1 || effectiveCols <= 2) {
    return 0;
  }

  const scanLimit = Math.min(rows.length - 1, 10);
  const nonEmptyCount = (row: string[]) => {
    let count = 0;
    for (let i = 0; i < effectiveCols; i += 1) {
      if ((row[i] ?? '').trim().length > 0) count += 1;
    }
    return count;
  };

  const firstCount = nonEmptyCount(rows[0] ?? []);
  const threshold = Math.max(3, Math.ceil(effectiveCols * 0.55));
  if (firstCount >= threshold) {
    return 0;
  }

  let bestIndex = 0;
  let bestScore = -1;

  for (let idx = 0; idx <= scanLimit; idx += 1) {
    const row = rows[idx] ?? [];
    const filled = nonEmptyCount(row);
    if (filled < 2) continue;

    // Header rows typically contain descriptive labels rather than pure timestamps/numbers
    let hintBonus = 0;
    let numericPenalty = 0;
    for (let col = 0; col < effectiveCols; col += 1) {
      const cell = (row[col] ?? '').trim();
      if (!cell) continue;
      if (HEADER_HINT_PATTERN.test(cell)) hintBonus += 2;
      if (/^\d{1,2}[/-]\d{1,2}[/-]\d{2,4}/.test(cell)) numericPenalty += 3;
    }

    const score = filled * 3 + hintBonus - numericPenalty;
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
    return {
      columns: [],
      rows: [],
      warnings: [],
      rawRowCount: 0,
    };
  }

  if (looksLikeHtmlResponse(cleanCsv)) {
    throw new CsvParseError(
      'Respons Google Sheets berupa halaman HTML, bukan CSV.',
      'Spreadsheet kemungkinan bersifat privat, memerlukan login Google, atau URL bukan endpoint CSV yang valid.',
    );
  }

  const result = Papa.parse<string[]>(cleanCsv, {
    header: false,
    skipEmptyLines: 'greedy',
    dynamicTyping: false,
  });

  const fatalErrors = result.errors.filter(
    (err) => err.type === 'Quotes' || err.type === 'FieldMismatch',
  );
  if (result.data.length === 0 && fatalErrors.length > 0) {
    throw new CsvParseError(
      'Gagal mem-parsing data CSV dari Google Spreadsheet.',
      fatalErrors[0]?.message ?? 'Format CSV tidak valid.',
    );
  }

  const nonEmptyRows = result.data.filter((row) =>
    row.some((cell) => (cell ?? '').trim().length > 0),
  );

  if (nonEmptyRows.length === 0) {
    return {
      columns: [],
      rows: [],
      warnings: [],
      rawRowCount: 0,
    };
  }

  const effectiveCols = findEffectiveColumnCount(nonEmptyRows);
  if (effectiveCols === 0) {
    return {
      columns: [],
      rows: [],
      warnings: [],
      rawRowCount: 0,
    };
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

    const displayLabel = count > 1 ? `${baseLabel} (${count})` : baseLabel;

    columns.push({
      key: `col_${idx}`,
      label: displayLabel,
      rawLabel,
      index: idx,
      isUnnamed,
    });
  }

  const rows: SpreadsheetRow[] = dataRows.map((rawRow, rowIdx) => {
    const cells: Record<string, string> = {};
    for (let colIdx = 0; colIdx < columns.length; colIdx += 1) {
      const col = columns[colIdx];
      cells[col.key] = (rawRow[colIdx] ?? '').toString();
    }
    return {
      __rowId: `row_${rowIdx + 1}`,
      __rowNumber: rowIdx + 1,
      cells,
    };
  });

  const warnings = result.errors.map((err) => `Baris ${err.row ?? '?'}: ${err.message}`);

  return {
    columns,
    rows,
    warnings,
    rawRowCount: rows.length,
  };
}

export function exportRowsToSafeCsv(columns: SpreadsheetColumn[], rows: SpreadsheetRow[]): string {
  const headers = columns.map((col) => sanitizeCsvExportCell(col.label));
  const body = rows.map((row) =>
    columns.map((col) => sanitizeCsvExportCell(row.cells[col.key] ?? '')),
  );
  return Papa.unparse([headers, ...body]);
}

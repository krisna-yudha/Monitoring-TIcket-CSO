import { describe, expect, it } from 'vitest';
import {
  CsvParseError,
  exportRowsToSafeCsv,
  parseCsvToSpreadsheetData,
  sanitizeCsvExportCell,
} from '../csvParser';

describe('csvParser', () => {
  it('parses dynamic headers, empty cells, duplicate headers, and duplicate rows', () => {
    const csv = [
      '\uFEFFName,Department,,Department,Notes',
      'Alice,Engineering,,Platform,"Line 1, A"',
      'Bob,,Active,Sales,',
      'Alice,Engineering,,Platform,"Line 1, A"',
    ].join('\n');

    const parsed = parseCsvToSpreadsheetData(csv);

    expect(parsed.columns.map((c) => c.label)).toEqual([
      'Name',
      'Department',
      'Kolom 3',
      'Department (2)',
      'Notes',
    ]);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0].cells).toEqual({
      col_0: 'Alice',
      col_1: 'Engineering',
      col_2: '',
      col_3: 'Platform',
      col_4: 'Line 1, A',
    });
    expect(parsed.rows[1].cells.col_1).toBe('');
    expect(parsed.rows[1].cells.col_2).toBe('Active');
    expect(parsed.rows[2].cells.col_0).toBe('Alice');
    expect(parsed.rows[2].__rowId).not.toBe(parsed.rows[0].__rowId);
  });

  it('trims trailing completely empty columns appended by Google GViz', () => {
    const csv = '"ColA","ColB","","",""\n"1","2","","",""\n';
    const parsed = parseCsvToSpreadsheetData(csv);
    expect(parsed.columns).toHaveLength(2);
    expect(parsed.columns.map((c) => c.label)).toEqual(['ColA', 'ColB']);
  });

  it('rejects HTML login payloads disguised as CSV responses', () => {
    const html = '<!DOCTYPE html><html><head><title>Sign in - Google Accounts</title></head><body></body></html>';
    expect(() => parseCsvToSpreadsheetData(html)).toThrow(CsvParseError);
  });

  it('protects exported CSV cells against formula injection', () => {
    expect(sanitizeCsvExportCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(sanitizeCsvExportCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvExportCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvExportCell('@IMPORTXML()')).toBe("'@IMPORTXML()");
    expect(sanitizeCsvExportCell('Normal Text')).toBe('Normal Text');

    const parsed = parseCsvToSpreadsheetData('Formula,Safe\n=1+1,Hello');
    const safeCsv = exportRowsToSafeCsv(parsed.columns, parsed.rows);
    expect(safeCsv).toContain("'=1+1");
  });

  it('skips sparse banner/instruction rows above the actual multi-column header row', () => {
    const csv = [
      'CTK E&M,,,,',
      'ESKALASI,,,,',
      'ID TIKET,,<<<<<<<masukan disini,,',
      'Timestamp,SITE,Nama Lengkap CSO,Tanggal dan Waktu,No Tiket',
      '11/30/2026 0:07:10,Jakarta,erikson,11/30/2026,R2JVX7',
      '12/11/2026 16:44:59,Semarang,ari tri,12/11/2026,RPHKX7LH',
    ].join('\n');

    const parsed = parseCsvToSpreadsheetData(csv);
    expect(parsed.columns.map((c) => c.label)).toEqual([
      'Timestamp',
      'SITE',
      'Nama Lengkap CSO',
      'Tanggal dan Waktu',
      'No Tiket',
    ]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0].cells.col_2).toBe('erikson');
    expect(parsed.rows[1].cells.col_4).toBe('RPHKX7LH');
  });
});

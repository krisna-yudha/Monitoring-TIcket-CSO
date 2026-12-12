import { describe, expect, it } from 'vitest';
import {
  buildCsvUrl,
  extractWorksheetsFromGoogleHtml,
  parseCsvToSpreadsheetData,
  parseGoogleSpreadsheetUrl,
  parseSpreadsheetDate,
  SpreadsheetBackendError,
} from '../services/googleSheetsService.js';

describe('backend googleSheetsService', () => {
  it('validates Google Sheets URLs and rejects SSRF non-Google hosts', () => {
    const valid = parseGoogleSpreadsheetUrl(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
    );
    expect(valid.spreadsheetId).toBe('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms');
    expect(valid.gid).toBe('0');

    expect(() => parseGoogleSpreadsheetUrl('http://127.0.0.1:3306/spreadsheets/d/1234567890')).toThrow(
      SpreadsheetBackendError,
    );
    expect(() =>
      parseGoogleSpreadsheetUrl('https://169.254.169.254/spreadsheets/d/1234567890'),
    ).toThrow(SpreadsheetBackendError);
  });

  it('skips sparse banner rows and computes newest-first timestampMs', () => {
    const csv = [
      'CTK E&M,,,,',
      'ESKALASI,,,,',
      'Timestamp,SITE,Nama Lengkap CSO,No Tiket,Alasan',
      '11/30/2026 0:07:10,Jakarta,erikson,R2JVX7,LOS',
      '12/11/2026 16:44:59,Semarang,ari tri,RPHKX7LH,Modem merah',
    ].join('\n');

    const parsed = parseCsvToSpreadsheetData(csv);
    expect(parsed.columns.map((c) => c.label)).toEqual([
      'Timestamp',
      'SITE',
      'Nama Lengkap CSO',
      'No Tiket',
      'Alasan',
    ]);
    expect(parsed.dateColumnKey).toBe('col_0');
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[1].__timestampMs!).toBeGreaterThan(parsed.rows[0].__timestampMs!);
  });

  it('rejects impossible calendar dates instead of silent rollover', () => {
    expect(parseSpreadsheetDate('02/31/2026', 'mdy')).toBeNull();
    expect(parseSpreadsheetDate('2026-02-30', 'mdy')).toBeNull();
    expect(parseSpreadsheetDate('13/13/2026', 'dmy')).toBeNull();
    expect(parseSpreadsheetDate('02/28/2026 10:15:00', 'mdy')).not.toBeNull();
  });

  it('extracts multiple tabs from htmlview/pubhtml JS blocks and sheet-menu HTML', () => {
    const html = `
      <html>
        <head><title>MONITORING TIKET - Google Sheets</title></head>
        <body>
          <ul id="sheet-menu">
            <li id="sheet-button-0"><a href="#">DATABASE ESKAL</a></li>
            <li id="sheet-button-887766"><a href="#">DATABASE MUTATION</a></li>
          </ul>
          <script>
            items.push({gid: "0", name: "DATABASE ESKAL"});
          </script>
        </body>
      </html>
    `;
    const meta = extractWorksheetsFromGoogleHtml(html);
    expect(meta.title).toBe('MONITORING TIKET');
    expect(meta.worksheets).toEqual([
      { id: 'gid:0', gid: '0', title: 'DATABASE ESKAL', source: 'discovered' },
      { id: 'gid:887766', gid: '887766', title: 'DATABASE MUTATION', source: 'discovered' },
    ]);
  });

  it('uses GViz sheet query param when building CSV URL by worksheet name without GID', () => {
    const url = buildCsvUrl({
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      sheetName: 'DATABASE MUTATION',
      mode: 'export',
    });
    expect(url).toBe(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/gviz/tq?tqx=out%3Acsv&sheet=DATABASE+MUTATION',
    );
  });
});

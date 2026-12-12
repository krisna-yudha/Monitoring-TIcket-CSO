import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractMetadataFromHtmlView,
  fetchWorksheetCsv,
  SpreadsheetClientError,
} from '../googleSheetsClient';

describe('googleSheetsClient', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('extracts spreadsheet title and worksheet tabs from htmlview safely', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head><title>Sales &amp; Ops 2026 - Google Drive</title></head>
        <body>
          <script>
            var items = [];
            items.push({name: "Summary", pageUrl: "https:\\/\\/docs.google.com\\/...", gid: "0"});
            items.push({name: "Q1 \\u0026 Q2", pageUrl: "https:\\/\\/docs.google.com\\/...", gid: "1459203"});
          </script>
        </body>
      </html>
    `;

    const meta = extractMetadataFromHtmlView(html);
    expect(meta.title).toBe('Sales & Ops 2026');
    expect(meta.worksheets).toEqual([
      { id: 'gid:0', gid: '0', title: 'Summary', source: 'discovered' },
      { id: 'gid:1459203', gid: '1459203', title: 'Q1 & Q2', source: 'discovered' },
    ]);
  });

  it('falls back to GViz CSV when primary export fails with TypeError/CORS', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response('Name,Score\nAlice,95\n', {
          status: 200,
          headers: { 'Content-Type': 'text/csv' },
        }),
      );

    const res = await fetchWorksheetCsv({
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      gid: '0',
      mode: 'export',
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(res.usedFallback).toBe(true);
    expect(res.data.rows).toHaveLength(1);
    expect(res.data.rows[0].cells.col_0).toBe('Alice');
  });

  it('classifies HTTP 404 as SPREADSHEET_NOT_FOUND without fallback', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Not Found', { status: 404, statusText: 'Not Found' }),
    );

    await expect(
      fetchWorksheetCsv({
        spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
        gid: '99999',
        mode: 'export',
      }),
    ).rejects.toMatchObject<Partial<SpreadsheetClientError>>({
      code: 'SPREADSHEET_NOT_FOUND',
      httpStatus: 404,
    });
  });

  it('classifies double TypeError failure as CORS_OR_NETWORK_ERROR', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await expect(
      fetchWorksheetCsv({
        spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
        gid: '0',
        mode: 'export',
      }),
    ).rejects.toMatchObject<Partial<SpreadsheetClientError>>({
      code: 'CORS_OR_NETWORK_ERROR',
      corsSuspected: true,
    });
  });

  it('extracts multi-tab worksheets regardless of property order or sheet-menu HTML', () => {
    const html = `
      <html>
        <head><title>MONITORING - Google Sheets</title></head>
        <body>
          <ul id="sheet-menu">
            <li id="sheet-button-0"><a href="#">DATABASE ESKAL</a></li>
            <li id="sheet-button-192837465"><a href="#"><span>DATABASE MUTATION</span></a></li>
          </ul>
          <script>
            items.push({gid: 0, pageUrl: "...", name: "DATABASE ESKAL"});
          </script>
        </body>
      </html>
    `;

    const meta = extractMetadataFromHtmlView(html);
    expect(meta.title).toBe('MONITORING');
    expect(meta.worksheets).toEqual([
      { id: 'gid:0', gid: '0', title: 'DATABASE ESKAL', source: 'discovered' },
      { id: 'gid:192837465', gid: '192837465', title: 'DATABASE MUTATION', source: 'discovered' },
    ]);
  });
});

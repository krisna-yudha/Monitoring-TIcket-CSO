import { describe, expect, it } from 'vitest';
import {
  buildCsvUrl,
  parseGoogleSpreadsheetUrl,
  UrlValidationError,
} from '../urlParser';

describe('urlParser', () => {
  it('parses standard Google Spreadsheet URL with hash gid', () => {
    const parsed = parseGoogleSpreadsheetUrl(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=12345',
    );

    expect(parsed.spreadsheetId).toBe('1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms');
    expect(parsed.isPublished).toBe(false);
    expect(parsed.gid).toBe('12345');
    expect(parsed.csvExportUrl).toBe(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/export?format=csv&gid=12345',
    );
    expect(parsed.gvizCsvUrl).toBe(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/gviz/tq?tqx=out%3Acsv&gid=12345',
    );
    expect(parsed.metadataUrl).toBe(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/htmlview',
    );
  });

  it('defaults gid to 0 when omitted in standard share URL', () => {
    const parsed = parseGoogleSpreadsheetUrl(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit?usp=sharing',
    );
    expect(parsed.gid).toBe('0');
    expect(parsed.csvExportUrl).toContain('gid=0');
  });

  it('preserves sheet query param when gid is absent in GViz URL', () => {
    const parsed = parseGoogleSpreadsheetUrl(
      'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/gviz/tq?tqx=out:csv&sheet=Orders',
    );
    expect(parsed.gid).toBe('');
    expect(parsed.sheetName).toBe('Orders');
    expect(parsed.csvExportUrl).toContain('sheet=Orders');
    expect(parsed.csvExportUrl).toContain('/gviz/tq');
  });

  it('parses published-to-web URLs cleanly', () => {
    const parsed = parseGoogleSpreadsheetUrl(
      'https://docs.google.com/spreadsheets/d/e/2PACX-1vR9AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/pubhtml?gid=987&single=true',
    );
    expect(parsed.isPublished).toBe(true);
    expect(parsed.spreadsheetId).toBe('2PACX-1vR9AbCdEfGhIjKlMnOpQrStUvWxYz0123456789');
    expect(parsed.gid).toBe('987');
    expect(parsed.csvExportUrl).toBe(
      'https://docs.google.com/spreadsheets/d/e/2PACX-1vR9AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/pub?output=csv&single=true&gid=987',
    );
    expect(parsed.metadataUrl).toBeNull();
  });

  it('rejects empty, non-HTTPS, and non-Google domains', () => {
    expect(() => parseGoogleSpreadsheetUrl('')).toThrow(UrlValidationError);
    expect(() =>
      parseGoogleSpreadsheetUrl('http://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit'),
    ).toThrow(UrlValidationError);
    expect(() =>
      parseGoogleSpreadsheetUrl('https://evil.example.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit'),
    ).toThrow(UrlValidationError);
    expect(() => parseGoogleSpreadsheetUrl('https://docs.google.com/document/d/abc123456789/edit')).toThrow(
      UrlValidationError,
    );
  });

  it('builds CSV URLs for export and gviz modes', () => {
    const id = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
    expect(buildCsvUrl({ spreadsheetId: id, gid: '55', mode: 'export' })).toBe(
      `https://docs.google.com/spreadsheets/d/${id}/export?format=csv&gid=55`,
    );
    expect(buildCsvUrl({ spreadsheetId: id, gid: '55', mode: 'gviz' })).toBe(
      `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out%3Acsv&gid=55`,
    );
    expect(buildCsvUrl({ spreadsheetId: id, sheetName: 'DATABASE MUTATION', mode: 'export' })).toBe(
      `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out%3Acsv&sheet=DATABASE+MUTATION`,
    );
  });
});

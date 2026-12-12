import { describe, expect, it } from 'vitest';
import type { SpreadsheetColumn, SpreadsheetRow } from '../../types/spreadsheet';
import {
  buildDateTimestampMap,
  detectDateColumnKey,
  inferSlashDateOrder,
  isSummaryDateColumn,
  isSummaryTicketColumn,
  parseSpreadsheetDate,
  selectSummaryColumnKeys,
} from '../dateParser';

describe('dateParser', () => {
  it('infers MM/DD/YYYY across column and sorts 12/11/2026 newer than 11/30/2026', () => {
    const sample = ['11/30/2026 0:07:10', '11/30/2026 23:59:59', '12/11/2026 17:30:00'];
    const order = inferSlashDateOrder(sample);
    expect(order).toBe('mdy');

    const t1 = parseSpreadsheetDate('11/30/2026 23:59:59', order)!;
    const t2 = parseSpreadsheetDate('12/11/2026 17:30:00', order)!;
    expect(t2).toBeGreaterThan(t1);
  });

  it('infers DD/MM/YYYY when day > 12 appears in first position', () => {
    const sample = ['13/11/2026 10:00:00', '11/12/2026 17:30:00'];
    const order = inferSlashDateOrder(sample);
    expect(order).toBe('dmy');

    const nov13 = parseSpreadsheetDate('13/11/2026 10:00:00', order)!;
    const dec11 = parseSpreadsheetDate('11/12/2026 17:30:00', order)!;
    expect(dec11).toBeGreaterThan(nov13);
  });

  it('parses Indonesian text months with dot separators and ISO timestamps', () => {
    const idDate = parseSpreadsheetDate('11 Des 2026, 16.45.11');
    const olderIdDate = parseSpreadsheetDate('30 Nov 2026, 09.10.00');
    expect(idDate).not.toBeNull();
    expect(idDate!).toBeGreaterThan(olderIdDate!);

    expect(parseSpreadsheetDate('2026-12-11 16:45:11')).not.toBeNull();
  });

  it('detects Timestamp column and chooses summary columns cleanly', () => {
    const columns: SpreadsheetColumn[] = [
      { key: 'col_0', label: 'Timestamp', rawLabel: 'Timestamp', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'SITE', rawLabel: 'SITE', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'Nama Lengkap CSO', rawLabel: 'Nama Lengkap CSO', index: 2, isUnnamed: false },
      { key: 'col_3', label: 'Tanggal dan Waktu', rawLabel: 'Tanggal dan Waktu', index: 3, isUnnamed: false },
      { key: 'col_4', label: 'No Tiket', rawLabel: 'No Tiket', index: 4, isUnnamed: false },
      { key: 'col_5', label: 'Alasan', rawLabel: 'Alasan', index: 5, isUnnamed: false },
    ];
    const rows: SpreadsheetRow[] = [
      {
        __rowId: 'r1',
        __rowNumber: 1,
        cells: {
          col_0: '11/30/2026 0:07:10',
          col_1: 'Jakarta',
          col_2: 'Ari',
          col_3: '11/30/2026',
          col_4: 'RPHKX7LH',
          col_5: 'Link loss',
        },
      },
      {
        __rowId: 'r2',
        __rowNumber: 2,
        cells: {
          col_0: '12/11/2026 16:44:59',
          col_1: 'Semarang',
          col_2: 'Rey',
          col_3: '12/11/2026',
          col_4: 'A3529935',
          col_5: 'Modem merah',
        },
      },
    ];

    const dateKey = detectDateColumnKey(columns, rows);
    expect(dateKey).toBe('col_0');

    const map = buildDateTimestampMap(rows, dateKey!);
    expect(map.get('r2')!).toBeGreaterThan(map.get('r1')!);

    const summaryKeys = selectSummaryColumnKeys(columns, dateKey);
    expect(summaryKeys).toEqual(['col_2', 'col_4', 'col_1', 'col_0']);
  });

  it('rejects impossible calendar dates instead of JS rollover', () => {
    expect(parseSpreadsheetDate('02/31/2026', 'mdy')).toBeNull();
    expect(parseSpreadsheetDate('2026-02-30 12:00:00', 'mdy')).toBeNull();
    expect(parseSpreadsheetDate('31-02-2026', 'dmy')).toBeNull();
    expect(parseSpreadsheetDate('11/30/2026 25:00:00', 'mdy')).toBeNull();
  });

  it('prefers concise site/status before long jenis columns and classifies summary columns', () => {
    const columns: SpreadsheetColumn[] = [
      { key: 'col_0', label: 'Timestamp', rawLabel: 'Timestamp', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'Nama CSO', rawLabel: 'Nama CSO', index: 1, isUnnamed: false },
      { key: 'col_2', label: 'ID Tiket', rawLabel: 'ID Tiket', index: 2, isUnnamed: false },
      {
        key: 'col_3',
        label: 'JENIS TIKET & JENIS KOMPLAIN YANG SESUAI',
        rawLabel: 'JENIS TIKET & JENIS KOMPLAIN YANG SESUAI',
        index: 3,
        isUnnamed: false,
      },
      { key: 'col_4', label: 'SITE', rawLabel: 'SITE', index: 4, isUnnamed: false },
    ];

    expect(selectSummaryColumnKeys(columns, 'col_0')).toEqual([
      'col_1',
      'col_2',
      'col_4',
      'col_0',
    ]);
    expect(isSummaryDateColumn(columns[0], 'col_0')).toBe(true);
    expect(isSummaryTicketColumn(columns[2], 1, 4, false)).toBe(true);
    expect(isSummaryTicketColumn(columns[0], 3, 4, true)).toBe(false);
  });
});

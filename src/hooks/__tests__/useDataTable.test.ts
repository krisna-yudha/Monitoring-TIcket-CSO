import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDataTable } from '../useDataTable';
import type { SpreadsheetColumn, SpreadsheetRow } from '../../types/spreadsheet';

const columns: SpreadsheetColumn[] = [
  { key: 'col_0', label: 'Name', rawLabel: 'Name', index: 0, isUnnamed: false },
  { key: 'col_1', label: 'Score', rawLabel: 'Score', index: 1, isUnnamed: false },
  { key: 'col_2', label: 'City', rawLabel: 'City', index: 2, isUnnamed: false },
];

const rows: SpreadsheetRow[] = [
  { __rowId: 'r1', __rowNumber: 1, cells: { col_0: 'Charlie', col_1: '100', col_2: 'Jakarta' } },
  { __rowId: 'r2', __rowNumber: 2, cells: { col_0: 'Alice', col_1: '20', col_2: 'Bandung' } },
  { __rowId: 'r3', __rowNumber: 3, cells: { col_0: 'Bob', col_1: '5', col_2: 'Jakarta' } },
];

describe('useDataTable', () => {
  it('filters by global search and column filter, sorts numerically, and paginates', () => {
    const { result } = renderHook(() => useDataTable({ columns, rows, initialPageSize: 2 }));

    expect(result.current.totalPages).toBe(2);
    expect(result.current.paginatedRows).toHaveLength(2);

    // Numeric sorting ascending on Score
    act(() => {
      result.current.toggleSort('col_1');
    });
    expect(result.current.sortedRows.map((r) => r.cells.col_0)).toEqual(['Bob', 'Alice', 'Charlie']);

    // Column filter on City = Jakarta
    act(() => {
      result.current.setColumnFilter('col_2', 'Jakarta');
    });
    expect(result.current.totalItems).toBe(2);
    expect(result.current.sortedRows.map((r) => r.cells.col_0)).toEqual(['Bob', 'Charlie']);

    // Search query further narrows to Charlie
    act(() => {
      result.current.setSearchQuery('char');
    });
    expect(result.current.totalItems).toBe(1);
    expect(result.current.paginatedRows[0].cells.col_0).toBe('Charlie');

    // Reset restores all rows
    act(() => {
      result.current.clearAllFilters();
    });
    expect(result.current.totalItems).toBe(3);
  });

  it('automatically defaults to newest-first sorting when a date/timestamp column is present', () => {
    const tsCols: SpreadsheetColumn[] = [
      { key: 'col_0', label: 'Timestamp', rawLabel: 'Timestamp', index: 0, isUnnamed: false },
      { key: 'col_1', label: 'Nama CSO', rawLabel: 'Nama CSO', index: 1, isUnnamed: false },
    ];
    const tsRows: SpreadsheetRow[] = [
      { __rowId: 'r1', __rowNumber: 1, cells: { col_0: '11/30/2026 0:29:03', col_1: 'Hakim' } },
      { __rowId: 'r2', __rowNumber: 2, cells: { col_0: '12/11/2026 16:45:11', col_1: 'Fridayana' } },
      { __rowId: 'r3', __rowNumber: 3, cells: { col_0: '11/30/2026 6:03:47', col_1: 'Della' } },
    ];

    const { result } = renderHook(() =>
      useDataTable({ columns: tsCols, rows: tsRows, initialPageSize: 10 }),
    );

    expect(result.current.detectedDateColumnKey).toBe('col_0');
    expect(result.current.sortConfig).toEqual({ key: 'col_0', direction: 'desc' });
    expect(result.current.sortedRows.map((r) => r.cells.col_1)).toEqual([
      'Fridayana',
      'Della',
      'Hakim',
    ]);
  });
});

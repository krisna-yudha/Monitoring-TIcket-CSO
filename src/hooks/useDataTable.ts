import { useEffect, useMemo, useState } from 'react';
import type { SpreadsheetColumn, SpreadsheetRow } from '../types/spreadsheet';
import {
  buildDateTimestampMap,
  detectDateColumnKey,
  inferSlashDateOrder,
  parseSpreadsheetDate,
} from '../utils/dateParser';

export type SortDirection = 'asc' | 'desc';

export interface SortConfig {
  key: string;
  direction: SortDirection;
}

export interface ColumnFilter {
  columnKey: string;
  value: string;
}

const PURE_NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareCellValues(aRaw: string, bRaw: string): number {
  const a = aRaw.trim();
  const b = bRaw.trim();

  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;

  if (PURE_NUMBER_PATTERN.test(a) && PURE_NUMBER_PATTERN.test(b)) {
    return Number(a) - Number(b);
  }

  return collator.compare(a, b);
}

export interface UseDataTableOptions {
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
  initialPageSize?: number;
}

export function useDataTable({ columns, rows, initialPageSize = 25 }: UseDataTableOptions) {
  const [searchQuery, setSearchQuery] = useState('');
  const [columnFilters, setColumnFilters] = useState<ColumnFilter[]>([]);
  const [customSortConfig, setCustomSortConfig] = useState<SortConfig | null | undefined>(undefined);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPageSize(initialPageSize);
  }, [initialPageSize]);

  const validColumnKeys = useMemo(() => new Set(columns.map((c) => c.key)), [columns]);

  const detectedDateColumnKey = useMemo(
    () => detectDateColumnKey(columns, rows),
    [columns, rows],
  );

  // Reset custom sort only if it references a column that no longer exists.
  const activeSort = useMemo<SortConfig | null>(() => {
    if (customSortConfig === null) {
      return null;
    }
    if (customSortConfig !== undefined) {
      return validColumnKeys.has(customSortConfig.key) ? customSortConfig : null;
    }
    if (detectedDateColumnKey && validColumnKeys.has(detectedDateColumnKey)) {
      return { key: detectedDateColumnKey, direction: 'desc' };
    }
    return null;
  }, [customSortConfig, detectedDateColumnKey, validColumnKeys]);

  const activeFilters = useMemo(
    () => columnFilters.filter((f) => validColumnKeys.has(f.columnKey) && f.value.trim() !== ''),
    [columnFilters, validColumnKeys],
  );

  const filteredRows = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query && activeFilters.length === 0) {
      return rows;
    }

    return rows.filter((row) => {
      if (query) {
        const matchesSearch = columns.some((col) =>
          (row.cells[col.key] ?? '').toLowerCase().includes(query),
        );
        if (!matchesSearch) {
          return false;
        }
      }

      for (const filter of activeFilters) {
        const cellVal = (row.cells[filter.columnKey] ?? '').toLowerCase();
        if (!cellVal.includes(filter.value.trim().toLowerCase())) {
          return false;
        }
      }

      return true;
    });
  }, [rows, columns, searchQuery, activeFilters]);

  // Precompute numeric timestamps once in O(N) when sorting by a date column so 24k+ rows sort in <10ms.
  const activeSortDateMap = useMemo(() => {
    if (!activeSort) return null;
    if (activeSort.key === detectedDateColumnKey) {
      return buildDateTimestampMap(filteredRows, activeSort.key);
    }
    const sample = filteredRows.slice(0, 40).map((r) => r.cells[activeSort.key] ?? '').filter(Boolean);
    if (sample.length === 0) return null;
    const order = inferSlashDateOrder(sample);
    const parsedHits = sample.filter((v) => parseSpreadsheetDate(v, order) !== null).length;
    if (parsedHits / sample.length >= 0.6) {
      return buildDateTimestampMap(filteredRows, activeSort.key);
    }
    return null;
  }, [activeSort, detectedDateColumnKey, filteredRows]);

  const sortedRows = useMemo(() => {
    if (!activeSort) {
      return filteredRows;
    }
    const multiplier = activeSort.direction === 'asc' ? 1 : -1;
    return [...filteredRows].sort((rowA, rowB) => {
      if (activeSortDateMap) {
        const tsA = activeSortDateMap.get(rowA.__rowId);
        const tsB = activeSortDateMap.get(rowB.__rowId);
        if (tsA !== undefined && tsB !== undefined && tsA !== tsB) {
          return (tsA - tsB) * multiplier;
        }
        if (tsA !== undefined && tsB === undefined) return -1;
        if (tsA === undefined && tsB !== undefined) return 1;
      }

      const valA = rowA.cells[activeSort.key] ?? '';
      const valB = rowB.cells[activeSort.key] ?? '';
      const base = compareCellValues(valA, valB);
      if (base !== 0) {
        return base * multiplier;
      }
      return (rowA.__rowNumber - rowB.__rowNumber) * multiplier;
    });
  }, [filteredRows, activeSort, activeSortDateMap]);

  const totalItems = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage);
    }
  }, [page, safePage]);

  const paginatedRows = useMemo(() => {
    const startIndex = (safePage - 1) * pageSize;
    return sortedRows.slice(startIndex, startIndex + pageSize);
  }, [sortedRows, safePage, pageSize]);

  const columnSuggestions = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const col of columns) {
      const unique = new Set<string>();
      for (const row of rows) {
        const val = (row.cells[col.key] ?? '').trim();
        if (val) {
          unique.add(val);
          if (unique.size >= 40) break;
        }
      }
      map[col.key] = Array.from(unique).sort((a, b) => collator.compare(a, b));
    }
    return map;
  }, [columns, rows]);

  const toggleSort = (columnKey: string) => {
    setPage(1);
    setCustomSortConfig(() => {
      if (!activeSort || activeSort.key !== columnKey) {
        return { key: columnKey, direction: columnKey === detectedDateColumnKey ? 'desc' : 'asc' };
      }
      if (activeSort.direction === 'asc') {
        return columnKey === detectedDateColumnKey ? null : { key: columnKey, direction: 'desc' };
      }
      return columnKey === detectedDateColumnKey ? { key: columnKey, direction: 'asc' } : null;
    });
  };

  const setColumnFilter = (columnKey: string, value: string) => {
    setPage(1);
    setColumnFilters((prev) => {
      const without = prev.filter((item) => item.columnKey !== columnKey);
      if (!value.trim()) {
        return without;
      }
      return [...without, { columnKey, value }];
    });
  };

  const removeColumnFilter = (columnKey: string) => {
    setPage(1);
    setColumnFilters((prev) => prev.filter((item) => item.columnKey !== columnKey));
  };

  const clearAllFilters = () => {
    setPage(1);
    setSearchQuery('');
    setColumnFilters([]);
    setCustomSortConfig(undefined);
  };

  const updateSearchQuery = (nextQuery: string) => {
    setPage(1);
    setSearchQuery(nextQuery);
  };

  const updatePageSize = (nextSize: number) => {
    setPage(1);
    setPageSize(nextSize);
  };

  return {
    searchQuery,
    setSearchQuery: updateSearchQuery,
    columnFilters: activeFilters,
    setColumnFilter,
    removeColumnFilter,
    clearAllFilters,
    sortConfig: activeSort,
    setSortConfig: setCustomSortConfig,
    detectedDateColumnKey,
    toggleSort,
    page: safePage,
    setPage,
    pageSize,
    setPageSize: updatePageSize,
    totalItems,
    totalPages,
    filteredRows,
    sortedRows,
    paginatedRows,
    columnSuggestions,
  };
}

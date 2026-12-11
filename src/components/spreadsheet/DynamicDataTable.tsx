import { useEffect, useId, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Download,
  Filter,
  LayoutGrid,
  RotateCcw,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { useDataTable } from '../../hooks/useDataTable';
import { exportRowsToSafeCsv } from '../../services/spreadsheet';
import type {
  SpreadsheetColumn,
  SpreadsheetRow,
  TableDensity,
} from '../../types/spreadsheet';
import { formatNumber } from '../../utils/formatters';
import { EmptyState } from '../ui/EmptyState';

export interface DynamicDataTableServerController {
  totalItems: number;
  rawRowCount: number;
  totalPages: number;
  dateColumnKey: string | null;
  columnSuggestions: Record<string, string[]>;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  columnFilters: Array<{ columnKey: string; value: string }>;
  onSetColumnFilter: (columnKey: string, value: string) => void;
  onRemoveColumnFilter: (columnKey: string) => void;
  onClearAllFilters: () => void;
  sortConfig: { key: string; direction: 'asc' | 'desc' } | null;
  onToggleSort: (columnKey: string) => void;
  page: number;
  onPageChange: (page: number) => void;
  pageSize: number;
  onPageSizeChange: (pageSize: number) => void;
  onExportCsv?: () => void | Promise<void>;
}

interface DynamicDataTableProps {
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
  isLoading: boolean;
  defaultPageSize: number;
  density: TableDensity;
  showRowNumbers: boolean;
  wrapCellText: boolean;
  exportFilenamePrefix?: string;
  serverController?: DynamicDataTableServerController;
}

type ViewMode = 'auto' | 'table' | 'cards';

function buildPageRange(current: number, total: number): Array<number | 'ellipsis'> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | 'ellipsis'> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) {
    pages.push(p);
  }
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
}

export function DynamicDataTable({
  columns,
  rows,
  isLoading,
  defaultPageSize,
  density,
  showRowNumbers,
  wrapCellText,
  exportFilenamePrefix = 'spreadsheet-export',
  serverController,
}: DynamicDataTableProps) {
  const localTable = useDataTable({
    columns: serverController ? [] : columns,
    rows: serverController ? [] : rows,
    initialPageSize: defaultPageSize,
  });

  const searchQuery = serverController ? serverController.searchQuery : localTable.searchQuery;
  const setSearchQuery = serverController
    ? serverController.onSearchQueryChange
    : localTable.setSearchQuery;
  const columnFilters = serverController ? serverController.columnFilters : localTable.columnFilters;
  const setColumnFilter = serverController
    ? serverController.onSetColumnFilter
    : localTable.setColumnFilter;
  const removeColumnFilter = serverController
    ? serverController.onRemoveColumnFilter
    : localTable.removeColumnFilter;
  const clearAllFilters = serverController
    ? serverController.onClearAllFilters
    : localTable.clearAllFilters;
  const sortConfig = serverController ? serverController.sortConfig : localTable.sortConfig;
  const detectedDateColumnKey = serverController
    ? serverController.dateColumnKey
    : localTable.detectedDateColumnKey;
  const toggleSort = serverController ? serverController.onToggleSort : localTable.toggleSort;
  const page = serverController ? serverController.page : localTable.page;
  const setPage = serverController ? serverController.onPageChange : localTable.setPage;
  const pageSize = serverController ? serverController.pageSize : localTable.pageSize;
  const setPageSize = serverController
    ? serverController.onPageSizeChange
    : localTable.setPageSize;
  const totalItems = serverController ? serverController.totalItems : localTable.totalItems;
  const rawRowCount = serverController ? serverController.rawRowCount : rows.length;
  const totalPages = serverController ? serverController.totalPages : localTable.totalPages;
  const paginatedRows = serverController ? rows : localTable.paginatedRows;
  const columnSuggestions = serverController
    ? serverController.columnSuggestions
    : localTable.columnSuggestions;
  const exportCount = serverController ? serverController.totalItems : localTable.sortedRows.length;

  const searchId = useId();
  const filterColId = useId();
  const filterValId = useId();
  const datalistId = useId();
  const pageSizeId = useId();

  const [selectedFilterCol, setSelectedFilterCol] = useState<string>('');
  const [filterDraftValue, setFilterDraftValue] = useState<string>('');
  const [viewMode, setViewMode] = useState<ViewMode>('auto');

  const effectiveFilterCol =
    columns.find((c) => c.key === selectedFilterCol)?.key ?? columns[0]?.key ?? '';

  useEffect(() => {
    if (!effectiveFilterCol) {
      setFilterDraftValue('');
      return;
    }
    const existing = columnFilters.find((f) => f.columnKey === effectiveFilterCol);
    setFilterDraftValue(existing?.value ?? '');
  }, [effectiveFilterCol, columnFilters]);

  const handleFilterValueChange = (nextValue: string) => {
    setFilterDraftValue(nextValue);
    if (effectiveFilterCol) {
      setColumnFilter(effectiveFilterCol, nextValue);
    }
  };

  const handleExportFilteredCsv = () => {
    if (serverController?.onExportCsv) {
      void serverController.onExportCsv();
      return;
    }
    if (columns.length === 0) return;
    const csvContent = exportRowsToSafeCsv(columns, localTable.sortedRows);
    const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${exportFilenamePrefix}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const hasActiveFilters = Boolean(searchQuery.trim()) || columnFilters.length > 0;
  const startRecord = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRecord = Math.min(page * pageSize, totalItems);
  const cellPad = density === 'compact' ? 'px-3 py-2 text-xs' : 'px-4 py-3 text-sm';
  const headerPad = density === 'compact' ? 'px-3 py-2.5 text-xs' : 'px-4 py-3 text-xs';
  const pageNumbers = buildPageRange(page, totalPages);

  if (isLoading && rows.length === 0 && columns.length === 0) {
    return (
      <div
        aria-busy="true"
        aria-label="Memuat data spreadsheet"
        className="rounded-xl border border-border bg-white p-4 shadow-xs space-y-3"
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="h-10 flex-1 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-10 w-full animate-pulse rounded-lg bg-slate-100 sm:w-56" />
        </div>
        <div className="space-y-2 pt-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-11 w-full animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }

  if (columns.length === 0) {
    return (
      <EmptyState
        icon={Table2}
        title="Worksheet ini belum memiliki data"
        description="Google Sheets mengembalikan file CSV kosong untuk worksheet yang dipilih."
      />
    );
  }

  const suggestionsForColumn = effectiveFilterCol
    ? (columnSuggestions[effectiveFilterCol] ?? [])
    : [];

  return (
    <div className="min-w-0 space-y-3">
      {/* Toolbar: Search, Dynamic Column Filter, View Switcher & Safe Export */}
      <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs space-y-3">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
          <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 md:grid-cols-12">
            {/* Global Search */}
            <div className="md:col-span-5">
              <label htmlFor={searchId} className="mb-1 block text-xs font-medium text-text-secondary">
                Pencarian Global
              </label>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  id={searchId}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari di seluruh kolom..."
                  className="min-h-10 w-full rounded-lg border border-border bg-white py-2 pr-8 pl-9 text-sm text-text-primary placeholder:text-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                />
                {searchQuery ? (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            </div>

            {/* Dynamic Column Filter */}
            <div className="md:col-span-7">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={filterColId}
                    className="mb-1 block text-xs font-medium text-text-secondary"
                  >
                    Filter Kolom
                  </label>
                  <div className="relative">
                    <Filter
                      className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
                      aria-hidden="true"
                    />
                    <select
                      id={filterColId}
                      value={effectiveFilterCol}
                      onChange={(e) => setSelectedFilterCol(e.target.value)}
                      className="min-h-10 w-full rounded-lg border border-border bg-white py-2 pr-3 pl-8 text-sm text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                    >
                      {columns.map((col) => (
                        <option key={col.key} value={col.key}>
                          {col.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={filterValId}
                    className="mb-1 block text-xs font-medium text-text-secondary"
                  >
                    Nilai Filter Kolom
                  </label>
                  <div className="relative">
                    <input
                      id={filterValId}
                      list={datalistId}
                      type="text"
                      value={filterDraftValue}
                      onChange={(e) => handleFilterValueChange(e.target.value)}
                      placeholder="Ketik atau pilih nilai..."
                      className="min-h-10 w-full rounded-lg border border-border bg-white py-2 pr-8 pl-3 text-sm text-text-primary placeholder:text-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                    />
                    <datalist id={datalistId}>
                      {suggestionsForColumn.map((val) => (
                        <option key={val} value={val} />
                      ))}
                    </datalist>
                    {filterDraftValue ? (
                      <button
                        type="button"
                        onClick={() => handleFilterValueChange('')}
                        aria-label="Hapus filter kolom"
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Actions: View Toggle + Export */}
          <div className="flex flex-wrap items-center justify-between gap-2 xl:justify-end">
            <div
              className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5"
              role="group"
              aria-label="Mode tampilan data"
            >
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'table', label: 'Tabel', icon: Table2 },
                  { id: 'cards', label: 'Kartu', icon: LayoutGrid },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setViewMode(item.id)}
                  aria-pressed={viewMode === item.id}
                  className={`inline-flex min-h-8.5 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    viewMode === item.id
                      ? 'bg-white text-text-primary shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {'icon' in item ? <item.icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportFilteredCsv}
              disabled={exportCount === 0}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-text-primary transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Download className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
              <span>Ekspor CSV ({formatNumber(exportCount)})</span>
            </button>
          </div>
        </div>

        {/* Active Filter Chips + Sort Status */}
        {hasActiveFilters || (sortConfig && sortConfig.key !== detectedDateColumnKey) || (sortConfig?.key === detectedDateColumnKey && sortConfig.direction !== 'desc') ? (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2.5 text-xs">
            <span className="font-medium text-text-secondary">Filter &amp; urutan:</span>
            {searchQuery.trim() ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 font-medium text-blue-700">
                <span>Cari: &ldquo;{searchQuery.trim()}&rdquo;</span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus filter pencarian"
                  className="rounded-full p-0.5 hover:bg-primary/15"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              </span>
            ) : null}

            {columnFilters.map((filter) => {
              const colLabel =
                columns.find((c) => c.key === filter.columnKey)?.label ?? filter.columnKey;
              return (
                <span
                  key={filter.columnKey}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-slate-100 px-2.5 py-1 font-medium text-text-primary"
                >
                  <span>
                    {colLabel}: &ldquo;{filter.value}&rdquo;
                  </span>
                  <button
                    type="button"
                    onClick={() => removeColumnFilter(filter.columnKey)}
                    aria-label={`Hapus filter ${colLabel}`}
                    className="rounded-full p-0.5 text-text-secondary hover:bg-slate-200 hover:text-text-primary"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </span>
              );
            })}

            {sortConfig ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-border bg-white px-2.5 py-1 text-slate-600">
                Urutkan:{' '}
                <strong className="font-medium text-text-primary">
                  {columns.find((c) => c.key === sortConfig.key)?.label ?? sortConfig.key}
                </strong>{' '}
                (
                {sortConfig.key === detectedDateColumnKey
                  ? sortConfig.direction === 'desc'
                    ? 'Terbaru ↓'
                    : 'Terlama ↑'
                  : sortConfig.direction === 'asc'
                    ? 'A→Z'
                    : 'Z→A'}
                )
              </span>
            ) : null}

            <button
              type="button"
              onClick={clearAllFilters}
              className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-primary hover:bg-primary/5"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Reset Semua</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* Empty Search/Filter State */}
      {totalItems === 0 ? (
        <EmptyState
          icon={Search}
          title="Tidak ada baris yang cocok"
          description="Ubah kata kunci pencarian atau hapus beberapa filter kolom untuk menampilkan data."
          action={
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Reset Filter</span>
            </button>
          }
        />
      ) : (
        <>
          {/* Mobile Record Cards (shown on <md in 'auto' mode, or always in 'cards' mode) */}
          <div
            className={
              viewMode === 'cards'
                ? 'grid grid-cols-1 gap-3 md:grid-cols-2'
                : viewMode === 'table'
                  ? 'hidden'
                  : 'space-y-3 md:hidden'
            }
          >
            {paginatedRows.map((row) => {
              const primaryCol = columns[0];
              const secondaryCols = columns.slice(1);
              return (
                <article
                  key={row.__rowId}
                  className="rounded-xl border border-border bg-white p-4 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-border pb-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                        {primaryCol?.label}
                      </p>
                      <p className="mt-0.5 wrap-break-word text-sm font-semibold text-text-primary">
                        {primaryCol ? row.cells[primaryCol.key] || '—' : '—'}
                      </p>
                    </div>
                    {showRowNumbers ? (
                      <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-text-secondary">
                        #{row.__rowNumber}
                      </span>
                    ) : null}
                  </div>

                  {secondaryCols.length > 0 ? (
                    <dl className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {secondaryCols.map((col) => (
                        <div key={col.key} className="min-w-0">
                          <dt className="truncate text-[11px] font-medium text-text-secondary">
                            {col.label}
                          </dt>
                          <dd className="mt-0.5 wrap-break-word text-xs font-medium text-text-primary">
                            {row.cells[col.key] || <span className="text-slate-400">—</span>}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </article>
              );
            })}
          </div>

          {/* Enterprise Table (shown on >=md in 'auto' mode, or always in 'table' mode) */}
          <div
            className={
              viewMode === 'table'
                ? 'block min-w-0'
                : viewMode === 'cards'
                  ? 'hidden'
                  : 'hidden min-w-0 md:block'
            }
          >
            <div className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
              <div className="w-full overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead className="border-b border-border bg-slate-50">
                    <tr>
                      {showRowNumbers ? (
                        <th
                          scope="col"
                          className={`${headerPad} w-14 font-semibold tracking-wide text-text-secondary uppercase`}
                        >
                          #
                        </th>
                      ) : null}

                      {columns.map((col) => {
                        const isSorted = sortConfig?.key === col.key;
                        const ariaSort = isSorted
                          ? sortConfig.direction === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : 'none';
                        return (
                          <th
                            key={col.key}
                            scope="col"
                            aria-sort={ariaSort}
                            className={`${headerPad} font-semibold tracking-wide text-slate-600 whitespace-nowrap`}
                          >
                            <button
                              type="button"
                              onClick={() => toggleSort(col.key)}
                              className="inline-flex items-center gap-1.5 rounded py-0.5 text-left transition-colors hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary"
                            >
                              <span>{col.label}</span>
                              {isSorted ? (
                                sortConfig.direction === 'asc' ? (
                                  <ArrowUp className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                                ) : (
                                  <ArrowDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                                )
                              ) : (
                                <ArrowUpDown
                                  className="h-3.5 w-3.5 text-slate-400"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-border bg-white">
                    {paginatedRows.map((row) => (
                      <tr
                        key={row.__rowId}
                        className="transition-colors hover:bg-slate-50/90"
                      >
                        {showRowNumbers ? (
                          <td
                            className={`${cellPad} font-mono text-xs tabular-nums text-text-secondary`}
                          >
                            {row.__rowNumber}
                          </td>
                        ) : null}

                        {columns.map((col) => {
                          const cellValue = row.cells[col.key] ?? '';
                          return (
                            <td
                              key={col.key}
                              title={!wrapCellText && cellValue ? cellValue : undefined}
                              className={`${cellPad} text-text-primary ${
                                wrapCellText
                                  ? 'min-w-35 max-w-xs wrap-break-word align-top'
                                  : 'max-w-65 truncate whitespace-nowrap'
                              }`}
                            >
                              {cellValue ? (
                                cellValue
                              ) : (
                                <span className="text-slate-300" aria-label="Kosong">
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Pagination Footer */}
          <div className="flex flex-col gap-3 rounded-xl border border-border bg-white px-4 py-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3 text-xs text-text-secondary">
              <span>
                Menampilkan{' '}
                <strong className="font-semibold text-text-primary tabular-nums">
                  {formatNumber(startRecord)}–{formatNumber(endRecord)}
                </strong>{' '}
                dari{' '}
                <strong className="font-semibold text-text-primary tabular-nums">
                  {formatNumber(totalItems)}
                </strong>{' '}
                baris
                {totalItems !== rawRowCount ? ` (total ${formatNumber(rawRowCount)})` : ''}
              </span>

              <div className="flex items-center gap-1.5">
                <label htmlFor={pageSizeId} className="text-xs text-text-secondary">
                  Baris/hal:
                </label>
                <select
                  id={pageSizeId}
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="min-h-8.5 rounded-md border border-border bg-white px-2 py-1 text-xs font-medium text-text-primary focus:border-primary focus:outline-hidden"
                >
                  {[10, 25, 50, 100].map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <nav
              aria-label="Navigasi halaman tabel"
              className="flex flex-wrap items-center justify-end gap-1"
            >
              <button
                type="button"
                onClick={() => setPage(1)}
                disabled={page <= 1}
                aria-label="Halaman pertama"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronsLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setPage(page - 1)}
                disabled={page <= 1}
                aria-label="Halaman sebelumnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              {pageNumbers.map((item, idx) =>
                item === 'ellipsis' ? (
                  <span key={`e-${idx}`} className="px-1.5 text-xs text-text-secondary">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setPage(item)}
                    aria-current={item === page ? 'page' : undefined}
                    className={`inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2 text-xs font-medium tabular-nums transition-colors ${
                      item === page
                        ? 'border-primary bg-primary text-white'
                        : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}

              <button
                type="button"
                onClick={() => setPage(page + 1)}
                disabled={page >= totalPages}
                aria-label="Halaman berikutnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setPage(totalPages)}
                disabled={page >= totalPages}
                aria-label="Halaman terakhir"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronsRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          </div>
        </>
      )}
    </div>
  );
}

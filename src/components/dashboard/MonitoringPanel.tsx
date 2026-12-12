import { useEffect, useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  Pencil,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react';
import {
  makeDatasetKey,
  useSpreadsheet,
  type ResolvedPanelTarget,
} from '../../context/SpreadsheetContext';
import { useToast } from '../../context/ToastContext';
import type { ServerWorksheetDataResponse } from '../../services/api/apiClient';
import type {
  SpreadsheetColumn,
  SpreadsheetRow,
} from '../../types/spreadsheet';
import {
  buildDateTimestampMap,
  detectDateColumnKey,
  inferSlashDateOrder,
  isSummaryDateColumn,
  isSummaryTicketColumn,
  parseSpreadsheetDate,
  selectSummaryColumnKeys,
} from '../../utils/dateParser';
import { formatDateTime, formatNumber } from '../../utils/formatters';
import { TicketDetailModal } from './TicketDetailModal';

interface MonitoringPanelProps {
  panelIndex: 0 | 1;
  target: ResolvedPanelTarget;
  resetSignal: number;
  onFilteredCountChange?: (count: number) => void;
}

const PURE_NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareValues(aRaw: string, bRaw: string): number {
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

function matchesContains(value: string, query: string): boolean {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return true;
  return value.trim().toLowerCase().includes(normalizedQuery);
}

export function MonitoringPanel({
  panelIndex,
  target,
  resetSignal,
  onFilteredCountChange,
}: MonitoringPanelProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    isBackendMode,
    syncRevision,
    connections,
    selectConnection,
    selectWorksheet,
    syncWorksheet,
    updateDashboardPanel,
    queryServerData,
  } = useSpreadsheet();

  const colTargetId = useId();
  const searchInputId = useId();
  const pageSizeId = useId();

  const [targetColumnKey, setTargetColumnKey] = useState<string>('all');
  const [searchValue, setSearchValue] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [customSortConfig, setCustomSortConfig] = useState<
    { key: string; direction: 'asc' | 'desc' } | null | undefined
  >(undefined);
  const [columnDisplayMode, setColumnDisplayMode] = useState<'summary' | 'all'>('summary');
  const [page, setPage] = useState(1);
  const [showOptions, setShowOptions] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(target.config.title);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<SpreadsheetRow | null>(null);
  const [serverData, setServerData] = useState<ServerWorksheetDataResponse | null>(null);
  const [isServerLoading, setIsServerLoading] = useState(false);

  const pageSize = target.config.pageSize || 10;

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch((prev) => {
        if (prev !== searchValue && isBackendMode) setPage(1);
        return searchValue;
      });
    }, 180);
    return () => clearTimeout(t);
  }, [searchValue, isBackendMode]);

  useEffect(() => {
    setTitleDraft(target.config.title);
  }, [target.config.title]);

  useEffect(() => {
    setPage(1);
  }, [target.connection?.id, target.worksheet?.id]);

  useEffect(() => {
    if (resetSignal > 0) {
      setTargetColumnKey('all');
      setSearchValue('');
      setDebouncedSearch('');
      setCustomSortConfig(undefined);
      setPage(1);
    }
  }, [resetSignal]);

  useEffect(() => {
    if (!isBackendMode || !target.connection || !target.worksheet) {
      setServerData(null);
      return;
    }

    let cancelled = false;
    setIsServerLoading(true);

    queryServerData(target.connection.id, {
      worksheetId: target.worksheet.id,
      q: debouncedSearch,
      operator: 'contains',
      column: targetColumnKey,
      sortBy: customSortConfig === null ? 'none' : customSortConfig?.key,
      sortDir: customSortConfig?.direction,
      page,
      pageSize,
    })
      .then((res) => {
        if (!cancelled) {
          setServerData(res);
          if (res.page !== page) setPage(res.page);
        }
      })
      .catch(() => {
        // Keep previously rendered server rows on transient errors.
      })
      .finally(() => {
        if (!cancelled) {
          setIsServerLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    isBackendMode,
    target.connection,
    target.worksheet,
    debouncedSearch,
    targetColumnKey,
    customSortConfig,
    page,
    pageSize,
    syncRevision,
    queryServerData,
  ]);

  const localColumns: SpreadsheetColumn[] = target.dataset?.data.columns ?? [];
  const localRows: SpreadsheetRow[] = target.dataset?.data.rows ?? [];

  const localDetectedDateColumnKey = useMemo(
    () => (isBackendMode ? null : detectDateColumnKey(localColumns, localRows)),
    [isBackendMode, localColumns, localRows],
  );

  const columns: SpreadsheetColumn[] = isBackendMode
    ? (serverData?.columns ?? [])
    : localColumns;

  const detectedDateColumnKey = isBackendMode
    ? (serverData?.dateColumnKey ?? null)
    : localDetectedDateColumnKey;

  const visibleColumns = useMemo(() => {
    if (columnDisplayMode === 'all' || columns.length <= 4) {
      return columns;
    }
    const keys = selectSummaryColumnKeys(columns, detectedDateColumnKey);
    const colMap = new Map(columns.map((c) => [c.key, c]));
    return keys.map((k) => colMap.get(k)).filter((c): c is SpreadsheetColumn => Boolean(c));
  }, [columns, columnDisplayMode, detectedDateColumnKey]);

  const activeSort = useMemo<{ key: string; direction: 'asc' | 'desc' } | null>(() => {
    if (customSortConfig === null) {
      return null;
    }
    if (customSortConfig !== undefined) {
      return columns.some((c) => c.key === customSortConfig.key) ? customSortConfig : null;
    }
    if (isBackendMode && serverData?.sortBy && serverData.sortDir) {
      return { key: serverData.sortBy, direction: serverData.sortDir };
    }
    if (detectedDateColumnKey && columns.some((c) => c.key === detectedDateColumnKey)) {
      return { key: detectedDateColumnKey, direction: 'desc' };
    }
    return null;
  }, [customSortConfig, detectedDateColumnKey, columns, isBackendMode, serverData]);

  useEffect(() => {
    if (targetColumnKey !== 'all' && columns.length > 0 && !columns.some((c) => c.key === targetColumnKey)) {
      setTargetColumnKey('all');
    }
  }, [columns, targetColumnKey]);

  const filteredRows = useMemo(() => {
    if (isBackendMode) return [];
    const q = searchValue.trim();
    if (!q) return localRows;

    return localRows.filter((row) => {
      if (targetColumnKey === 'all') {
        return localColumns.some((col) => matchesContains(row.cells[col.key] ?? '', q));
      }
      return matchesContains(row.cells[targetColumnKey] ?? '', q);
    });
  }, [isBackendMode, localRows, localColumns, searchValue, targetColumnKey]);

  const totalMatchedCount = isBackendMode ? (serverData?.totalItems ?? 0) : filteredRows.length;
  const totalRawRowCount = isBackendMode
    ? (serverData?.rawRowCount ?? target.connection?.lastRecordCount ?? 0)
    : localRows.length;

  useEffect(() => {
    onFilteredCountChange?.(totalMatchedCount);
  }, [totalMatchedCount, onFilteredCountChange]);

  const activeSortDateMap = useMemo(() => {
    if (isBackendMode || !activeSort) return null;
    if (activeSort.key === localDetectedDateColumnKey) {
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
  }, [isBackendMode, activeSort, localDetectedDateColumnKey, filteredRows]);

  const sortedRows = useMemo(() => {
    if (isBackendMode) return [];
    if (!activeSort) {
      return filteredRows;
    }
    const mult = activeSort.direction === 'asc' ? 1 : -1;
    return [...filteredRows].sort((a, b) => {
      if (activeSortDateMap) {
        const tsA = activeSortDateMap.get(a.__rowId);
        const tsB = activeSortDateMap.get(b.__rowId);
        if (tsA !== undefined && tsB !== undefined && tsA !== tsB) {
          return (tsA - tsB) * mult;
        }
        if (tsA !== undefined && tsB === undefined) return -1;
        if (tsA === undefined && tsB !== undefined) return 1;
      }

      const res = compareValues(a.cells[activeSort.key] ?? '', b.cells[activeSort.key] ?? '');
      return res !== 0 ? res * mult : (a.__rowNumber - b.__rowNumber) * mult;
    });
  }, [isBackendMode, filteredRows, activeSort, activeSortDateMap]);

  const totalPages = isBackendMode
    ? Math.max(1, serverData?.totalPages ?? 1)
    : Math.max(1, Math.ceil(sortedRows.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const paginatedRows = useMemo(() => {
    if (isBackendMode) {
      return serverData?.rows ?? [];
    }
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [isBackendMode, serverData, sortedRows, safePage, pageSize]);

  const effectiveIsLoading = isBackendMode
    ? isServerLoading || target.isLoading
    : target.isLoading;
  const effectiveFetchedAt = isBackendMode
    ? (serverData?.fetchedAt ?? target.connection?.lastSyncedAt ?? null)
    : (target.dataset?.fetchedAt ?? null);

  const handleToggleSort = (columnKey: string) => {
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

  const handleToggleDateOrder = () => {
    if (!detectedDateColumnKey) return;
    setPage(1);
    setCustomSortConfig(() => {
      if (activeSort?.key === detectedDateColumnKey && activeSort.direction === 'desc') {
        return { key: detectedDateColumnKey, direction: 'asc' };
      }
      return { key: detectedDateColumnKey, direction: 'desc' };
    });
  };

  const handleCopyCell = async (cellKey: string, value: string) => {
    if (!value.trim() || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(cellKey);
      showToast({ title: 'Disalin ke clipboard', description: value, tone: 'info' });
      setTimeout(() => setCopiedKey((curr) => (curr === cellKey ? null : curr)), 1200);
    } catch {
      // Clipboard blocked in restricted browser contexts.
    }
  };

  const handleSaveTitle = () => {
    const trimmed = titleDraft.trim();
    if (trimmed) {
      updateDashboardPanel(panelIndex, { title: trimmed });
    } else {
      setTitleDraft(target.config.title);
    }
    setEditingTitle(false);
  };

  const handleOpenInViewer = async () => {
    if (!target.connection || !target.worksheet) return;
    selectConnection(target.connection.id);
    if (target.connection.activeWorksheetId !== target.worksheet.id) {
      await selectWorksheet(target.connection.id, target.worksheet.id);
    }
    navigate('/viewer');
  };

  const startRecord = totalMatchedCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endRecord = Math.min(safePage * pageSize, totalMatchedCount);

  return (
    <section
      aria-label={`Panel pemantauan ${target.config.title}`}
      className="flex min-w-0 flex-col gap-2.5"
    >
      {/* Simple Looker-Studio Search Card */}
      <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            {editingTitle ? (
              <div className="flex items-center gap-1">
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveTitle();
                    if (e.key === 'Escape') {
                      setTitleDraft(target.config.title);
                      setEditingTitle(false);
                    }
                  }}
                  aria-label="Ubah judul panel"
                  className="min-h-8 rounded-md border border-amber-300 bg-white px-2 py-1 text-xs font-bold uppercase tracking-wide text-text-primary focus:border-primary focus:outline-hidden"
                />
                <button
                  type="button"
                  onClick={handleSaveTitle}
                  aria-label="Simpan judul panel"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-primary text-white hover:bg-blue-700"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <>
                <h2 className="truncate text-xs font-bold uppercase tracking-wide text-text-primary sm:text-sm">
                  {target.config.title}, CARI DISINI
                </h2>
                <button
                  type="button"
                  onClick={() => setEditingTitle(true)}
                  aria-label={`Edit judul ${target.config.title}`}
                  title="Edit judul panel"
                  className="rounded p-1 text-slate-600 transition-colors hover:bg-amber-100 hover:text-text-primary"
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </button>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {detectedDateColumnKey ? (
              <button
                type="button"
                onClick={handleToggleDateOrder}
                title="Ubah urutan tanggal (Terbaru / Terlama)"
                className="inline-flex h-7 items-center gap-1 rounded-md border border-amber-200 bg-white px-2 text-[11px] font-medium text-text-primary hover:bg-amber-100/70"
              >
                <span>
                  {activeSort?.key === detectedDateColumnKey && activeSort.direction === 'asc'
                    ? 'Terlama ↑'
                    : 'Terbaru ↓'}
                </span>
              </button>
            ) : null}

            {columns.length > 4 ? (
              <button
                type="button"
                onClick={() =>
                  setColumnDisplayMode((prev) => (prev === 'summary' ? 'all' : 'summary'))
                }
                title="Ganti tampilan kolom ringkas atau semua kolom"
                className="inline-flex h-7 items-center rounded-md border border-amber-200 bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-amber-100/70 hover:text-text-primary"
              >
                {columnDisplayMode === 'summary' ? `Ringkas (${visibleColumns.length})` : 'Semua Kolom'}
              </button>
            ) : null}

            {target.worksheet ? (
              <button
                type="button"
                onClick={() => setShowOptions((prev) => !prev)}
                title={`Sheet aktif: ${target.worksheet.title} — klik untuk ganti sheet / opsi`}
                className="inline-flex h-7 max-w-36 items-center gap-1 rounded-md border border-amber-200 bg-white px-2 text-[11px] font-medium text-text-secondary hover:bg-amber-100/70 hover:text-text-primary"
              >
                <span className="truncate">{target.worksheet.title}</span>
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => setShowOptions((prev) => !prev)}
              aria-expanded={showOptions}
              title="Pilih spreadsheet, worksheet, atau kolom pencarian"
              className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                showOptions
                  ? 'border-primary bg-primary text-white'
                  : 'border-amber-200 bg-white text-text-primary hover:bg-amber-100/70'
              }`}
            >
              <Settings2 className="h-3 w-3" aria-hidden="true" />
              <span>Opsi</span>
            </button>

            {target.connection && target.worksheet ? (
              <button
                type="button"
                onClick={() =>
                  void syncWorksheet(target.connection!.id, target.worksheet!.id, 'manual')
                }
                disabled={effectiveIsLoading}
                aria-label={`Refresh ${target.config.title}`}
                title="Refresh panel ini"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-amber-200 bg-white text-text-primary hover:bg-amber-100/70 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3 w-3 text-primary ${effectiveIsLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            ) : null}
          </div>
        </div>

        {/* Clean Full-Width Search Bar */}
        <div className="relative">
          <label htmlFor={searchInputId} className="sr-only">
            Nilai pencarian {target.config.title}
          </label>
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
            aria-hidden="true"
          />
          <input
            id={searchInputId}
            type="text"
            value={searchValue}
            onChange={(e) => {
              setSearchValue(e.target.value);
              if (!isBackendMode) setPage(1);
            }}
            placeholder="Masukkan nilai (nama, no tiket, site)..."
            className="min-h-9.5 w-full rounded-lg border border-amber-200 bg-white py-1.5 pr-8 pl-8.5 text-xs text-text-primary placeholder:text-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
          />
          {searchValue ? (
            <button
              type="button"
              onClick={() => {
                setSearchValue('');
                setPage(1);
              }}
              aria-label="Hapus nilai pencarian"
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {/* Optional Source & Target Column Drawer */}
        {showOptions ? (
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-amber-200 bg-white p-2.5 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                Spreadsheet
              </label>
              <select
                value={target.connection?.id ?? ''}
                onChange={(e) => {
                  const nextConn = connections.find((c) => c.id === e.target.value);
                  updateDashboardPanel(panelIndex, {
                    connectionId: e.target.value || null,
                    worksheetId: nextConn?.worksheets[0]?.id ?? null,
                  });
                }}
                className="min-h-8.5 w-full rounded-md border border-border bg-white px-2 py-1 text-xs text-text-primary focus:border-primary focus:outline-hidden"
              >
                {connections.map((conn) => (
                  <option key={conn.id} value={conn.id}>
                    {conn.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-text-secondary">
                Worksheet / Tab
              </label>
              <select
                value={target.worksheet?.id ?? ''}
                onChange={(e) =>
                  updateDashboardPanel(panelIndex, {
                    connectionId: target.connection?.id ?? null,
                    worksheetId: e.target.value || null,
                  })
                }
                className="min-h-8.5 w-full rounded-md border border-border bg-white px-2 py-1 text-xs text-text-primary focus:border-primary focus:outline-hidden"
              >
                {(target.connection?.worksheets ?? []).map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.title}
                    {ws.gid !== undefined ? ` (GID: ${ws.gid})` : ''}
                  </option>
                ))}
              </select>
              {target.connection && target.connection.worksheets.length <= 1 ? (
                <p className="mt-1 text-[10px] leading-snug text-text-secondary">
                  Baru 1 sheet terdaftar.{' '}
                  <button
                    type="button"
                    onClick={() => navigate('/settings')}
                    className="font-semibold text-primary hover:underline"
                  >
                    Tambah tab ke-2 di Settings
                  </button>
                </p>
              ) : null}
            </div>

            <div>
              <label
                htmlFor={colTargetId}
                className="mb-1 block text-[11px] font-medium text-text-secondary"
              >
                Kolom Pencarian
              </label>
              <select
                id={colTargetId}
                value={targetColumnKey}
                onChange={(e) => {
                  setTargetColumnKey(e.target.value);
                  setPage(1);
                }}
                className="min-h-8.5 w-full rounded-md border border-border bg-white px-2 py-1 text-xs text-text-primary focus:border-primary focus:outline-hidden"
              >
                <option value="all">Semua Kolom</option>
                {columns.map((col) => (
                  <option key={col.key} value={col.key}>
                    {col.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
      </div>

      {/* Monitoring Data Table Card */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xs">
        {effectiveIsLoading && paginatedRows.length === 0 ? (
          <div className="space-y-2 p-3.5" aria-busy="true">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-9 w-full animate-pulse rounded-md bg-slate-100" />
            ))}
          </div>
        ) : target.connection?.lastError && paginatedRows.length === 0 ? (
          <div className="p-5 text-center space-y-2">
            <p className="text-xs font-semibold text-danger">{target.connection.lastError.message}</p>
            <p className="text-[11px] text-text-secondary">{target.connection.lastError.details}</p>
            {target.connection && target.worksheet ? (
              <button
                type="button"
                onClick={() =>
                  void syncWorksheet(target.connection!.id, target.worksheet!.id, 'manual')
                }
                className="inline-flex min-h-8 items-center gap-1 rounded-md border border-border px-3 py-1 text-xs font-medium text-text-primary hover:bg-slate-50"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                <span>Coba Lagi</span>
              </button>
            ) : null}
          </div>
        ) : visibleColumns.length === 0 || paginatedRows.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs text-text-secondary">
            {searchValue.trim()
              ? `Tidak ada data yang cocok untuk "${searchValue.trim()}".`
              : 'Belum ada baris data pada worksheet ini.'}
          </div>
        ) : (
          <>
            {/* Mobile Compact Monitoring Cards (<640px) */}
            <div className="divide-y divide-border sm:hidden">
              {paginatedRows.map((row) => (
                <div
                  key={row.__rowId}
                  onClick={() => setSelectedRow(row)}
                  className="cursor-pointer space-y-1.5 px-3.5 py-2.5 transition-colors even:bg-slate-50/70 hover:bg-primary/5"
                >
                  {visibleColumns.map((col, colIdx) => {
                    const val = row.cells[col.key] ?? '';
                    const copyId = makeDatasetKey(row.__rowId, col.key);
                    return (
                      <div key={col.key} className="flex items-start justify-between gap-2 text-xs">
                        <span
                          title={col.label}
                          className="max-w-36 shrink-0 truncate text-[11px] text-text-secondary"
                        >
                          {col.label}:
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleCopyCell(copyId, val);
                          }}
                          title={val ? 'Klik untuk menyalin' : undefined}
                          className={`min-w-0 text-right wrap-break-word ${
                            colIdx === 1
                              ? 'font-mono font-semibold text-text-primary'
                              : colIdx === 0
                                ? 'font-medium text-text-primary'
                                : 'text-slate-600 tabular-nums'
                          }`}
                        >
                          {val || '—'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {/* Desktop / Tablet Zebra-Striped Monitoring Table (>=640px) */}
            <div className="hidden w-full overflow-x-auto sm:block">
              <table
                className={`w-full border-collapse text-left ${
                  columnDisplayMode === 'summary' || columns.length <= 4 ? 'table-fixed' : ''
                }`}
              >
                <thead className="border-b border-border bg-slate-50/90">
                  <tr>
                    {visibleColumns.map((col, idx) => {
                      const isSorted = activeSort?.key === col.key;
                      const isCompactSummary =
                        columnDisplayMode === 'summary' || columns.length <= 4;
                      const isDateCol = isSummaryDateColumn(col, detectedDateColumnKey);
                      const isTicketCol = isSummaryTicketColumn(
                        col,
                        idx,
                        visibleColumns.length,
                        isDateCol,
                      );
                      const isLastRightAligned =
                        idx === visibleColumns.length - 1 && visibleColumns.length <= 4;

                      return (
                        <th
                          key={col.key}
                          scope="col"
                          title={col.label}
                          aria-sort={
                            isSorted
                              ? activeSort?.direction === 'asc'
                                ? 'ascending'
                                : 'descending'
                              : 'none'
                          }
                          className={`${isCompactSummary ? 'px-2' : 'px-3'} py-2 text-[11px] font-semibold tracking-wide text-slate-600 ${
                            isCompactSummary
                              ? isDateCol
                                ? 'w-40 whitespace-nowrap'
                                : isTicketCol
                                  ? 'w-28 whitespace-nowrap'
                                  : ''
                              : 'whitespace-nowrap'
                          } ${isLastRightAligned ? 'text-right' : ''}`}
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleSort(col.key)}
                            className={`inline-flex max-w-full items-center gap-1 rounded hover:text-text-primary ${
                              isLastRightAligned ? 'justify-end' : ''
                            }`}
                          >
                            <span className="truncate">{col.label}</span>
                            {isSorted ? (
                              activeSort?.direction === 'asc' ? (
                                <ArrowUp className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
                              ) : (
                                <ArrowDown className="h-3 w-3 shrink-0 text-primary" aria-hidden="true" />
                              )
                            ) : (
                              <ArrowUpDown className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
                            )}
                          </button>
                        </th>
                      );
                    })}
                    <th scope="col" className="w-8 px-1.5 py-2">
                      <span className="sr-only">Detail</span>
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-border/70">
                  {paginatedRows.map((row) => (
                    <tr
                      key={row.__rowId}
                      onClick={() => setSelectedRow(row)}
                      className="cursor-pointer transition-colors odd:bg-white even:bg-slate-50/75 hover:bg-primary/4"
                    >
                      {visibleColumns.map((col, idx) => {
                        const val = row.cells[col.key] ?? '';
                        const copyId = makeDatasetKey(row.__rowId, col.key);
                        const isCopied = copiedKey === copyId;
                        const isCompactSummary =
                          columnDisplayMode === 'summary' || columns.length <= 4;
                        const isDateCol = isSummaryDateColumn(col, detectedDateColumnKey);
                        const isTicketCol = isSummaryTicketColumn(
                          col,
                          idx,
                          visibleColumns.length,
                          isDateCol,
                        );
                        const isLastRightAligned =
                          idx === visibleColumns.length - 1 && visibleColumns.length <= 4;

                        return (
                          <td
                            key={col.key}
                            className={`${isCompactSummary ? 'px-2' : 'px-3'} py-2 text-xs text-text-primary ${
                              isDateCol ? 'tabular-nums whitespace-nowrap' : ''
                            } ${isLastRightAligned ? 'text-right tabular-nums' : ''}`}
                          >
                            {val ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleCopyCell(copyId, val);
                                }}
                                title={`${val} (klik untuk salin)`}
                                className={`group inline-flex ${
                                  isCompactSummary ? 'max-w-full' : 'max-w-48'
                                } items-center gap-1 truncate rounded px-0.5 text-left transition-colors hover:text-primary ${
                                  isTicketCol ? 'font-mono font-medium' : ''
                                } ${isLastRightAligned ? 'justify-end' : ''}`}
                              >
                                <span className={isDateCol ? 'whitespace-nowrap' : 'truncate'}>
                                  {val}
                                </span>
                                {isCopied ? (
                                  <Check className="h-3 w-3 shrink-0 text-success" aria-hidden="true" />
                                ) : (
                                  <Copy
                                    className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-60"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            ) : (
                              <span className="text-slate-300">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-1.5 py-2 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedRow(row);
                          }}
                          aria-label="Lihat detail baris"
                          title="Lihat detail tiket"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-text-secondary hover:bg-white hover:text-primary"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Panel Footer: Record Summary, Sync Time & Compact Pagination */}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border bg-slate-50/60 px-3 py-2 text-[11px] text-text-secondary">
          <div className="flex flex-wrap items-center gap-2">
            {target.worksheet ? (
              <span className="rounded bg-white px-1.5 py-0.5 font-medium text-slate-600 ring-1 ring-slate-200">
                {target.worksheet.title}
              </span>
            ) : null}
            <span className="tabular-nums">
              <strong className="font-semibold text-text-primary">
                {formatNumber(startRecord)}–{formatNumber(endRecord)}
              </strong>{' '}
              / {formatNumber(totalMatchedCount)}
              {totalMatchedCount !== totalRawRowCount ? ` (dari ${formatNumber(totalRawRowCount)})` : ''}
            </span>
            {effectiveFetchedAt ? (
              <span className="hidden sm:inline">
                • {formatDateTime(effectiveFetchedAt)}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor={pageSizeId} className="sr-only">
              Baris per panel
            </label>
            <select
              id={pageSizeId}
              value={pageSize}
              onChange={(e) => {
                updateDashboardPanel(panelIndex, { pageSize: Number(e.target.value) });
                setPage(1);
              }}
              className="h-7 rounded border border-border bg-white px-1.5 text-[11px] font-medium text-text-primary focus:border-primary focus:outline-hidden"
            >
              {[10, 25, 50].map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              aria-label="Halaman panel sebelumnya"
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <span className="px-1 font-medium text-text-primary tabular-nums">
              {safePage}/{totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              aria-label="Halaman panel berikutnya"
              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {target.connection && target.worksheet ? (
              <button
                type="button"
                onClick={() => void handleOpenInViewer()}
                title="Buka penuh di Data Viewer"
                aria-label={`Buka penuh ${target.config.title} di Data Viewer`}
                className="inline-flex h-7 items-center gap-1 rounded border border-border bg-white px-2 text-[11px] font-medium text-primary hover:bg-slate-50"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                <span className="hidden sm:inline">Viewer</span>
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <TicketDetailModal
        open={Boolean(selectedRow)}
        panelTitle={target.config.title}
        columns={columns}
        row={selectedRow}
        onClose={() => setSelectedRow(null)}
      />
    </section>
  );
}

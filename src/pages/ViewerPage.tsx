import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, Database, Link2, Plus, RefreshCw, Table2 } from 'lucide-react';
import {
  DynamicDataTable,
  type DynamicDataTableServerController,
} from '../components/spreadsheet/DynamicDataTable';
import { SyncErrorBanner } from '../components/spreadsheet/SyncErrorBanner';
import { WorksheetSelector } from '../components/spreadsheet/WorksheetSelector';
import { EmptyState } from '../components/ui/EmptyState';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSpreadsheet } from '../context/SpreadsheetContext';
import { useToast } from '../context/ToastContext';
import type { ServerWorksheetDataResponse } from '../services/api/apiClient';
import { exportRowsToSafeCsv } from '../services/spreadsheet';
import type { SpreadsheetRow } from '../types/spreadsheet';
import { formatDateTime, formatNumber } from '../utils/formatters';

export function ViewerPage() {
  const { showToast } = useToast();
  const {
    isBackendMode,
    syncRevision,
    connections,
    activeConnection,
    activeDataset,
    settings,
    isSyncing,
    nextSyncInSeconds,
    selectConnection,
    syncConnectionNow,
    queryServerData,
  } = useSpreadsheet();

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [columnFilters, setColumnFilters] = useState<Array<{ columnKey: string; value: string }>>(
    [],
  );
  const [customSort, setCustomSort] = useState<
    { key: string; direction: 'asc' | 'desc' } | null | undefined
  >(undefined);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(settings.defaultPageSize);
  const [serverData, setServerData] = useState<ServerWorksheetDataResponse | null>(null);
  const [isServerLoading, setIsServerLoading] = useState(false);

  useEffect(() => {
    setPageSize(settings.defaultPageSize);
  }, [settings.defaultPageSize]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput);
    }, 180);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
    setColumnFilters([]);
    setCustomSort(undefined);
  }, [activeConnection?.id, activeConnection?.activeWorksheetId]);

  useEffect(() => {
    if (!isBackendMode || !activeConnection) {
      setServerData(null);
      return;
    }

    let cancelled = false;
    setIsServerLoading(true);

    queryServerData(activeConnection.id, {
      worksheetId: activeConnection.activeWorksheetId,
      q: debouncedSearch,
      columnFilters,
      sortBy: customSort === null ? 'none' : customSort?.key,
      sortDir: customSort?.direction,
      page,
      pageSize,
    })
      .then((res) => {
        if (!cancelled) {
          setServerData(res);
          if (res.page !== page) {
            setPage(res.page);
          }
        }
      })
      .catch(() => {
        // Preserve previously loaded rows if transient query fails.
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
    activeConnection,
    debouncedSearch,
    columnFilters,
    customSort,
    page,
    pageSize,
    syncRevision,
    queryServerData,
  ]);

  if (!activeConnection) {
    return (
      <EmptyState
        icon={Table2}
        title="Belum ada spreadsheet yang aktif"
        description="Hubungkan URL Google Spreadsheet terlebih dahulu agar data tabel dapat dimuat, dicari, difilter, dan disinkronkan otomatis."
        action={
          <Link
            to="/settings?tab=spreadsheet"
            className="inline-flex min-h-10.5 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Hubungkan Spreadsheet</span>
          </Link>
        }
      />
    );
  }

  const activeWorksheet =
    activeConnection.worksheets.find((w) => w.id === activeConnection.activeWorksheetId) ??
    activeConnection.worksheets[0];

  const hasLocalData =
    activeDataset !== null && activeDataset.worksheetId === activeConnection.activeWorksheetId;
  const hasServerData = serverData !== null && serverData.worksheet.id === activeConnection.activeWorksheetId;
  const hasDataForActiveWorksheet = isBackendMode ? hasServerData : hasLocalData;

  const columns = isBackendMode
    ? (serverData?.columns ?? [])
    : hasLocalData
      ? activeDataset.data.columns
      : [];
  const rows = isBackendMode
    ? (serverData?.rows ?? [])
    : hasLocalData
      ? activeDataset.data.rows
      : [];
  const totalRawRowCount = isBackendMode
    ? (serverData?.rawRowCount ?? activeConnection.lastRecordCount)
    : hasLocalData
      ? rows.length
      : activeConnection.lastRecordCount;
  const effectiveFetchedAt = isBackendMode
    ? (serverData?.fetchedAt ?? activeConnection.lastSyncedAt)
    : hasLocalData
      ? activeDataset.fetchedAt
      : activeConnection.lastSyncedAt;
  const usedFallback = isBackendMode
    ? Boolean(serverData?.usedFallback)
    : Boolean(activeDataset?.usedFallback);

  const safeFilename = `${activeConnection.title}-${activeWorksheet?.title ?? 'sheet'}`
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-|-$/g, '');

  const effectiveSortConfig: { key: string; direction: 'asc' | 'desc' } | null =
    customSort === null
      ? null
      : customSort !== undefined
        ? customSort
        : serverData?.sortBy && serverData.sortDir
          ? { key: serverData.sortBy, direction: serverData.sortDir }
          : null;

  const handleServerExportCsv = async () => {
    if (!activeConnection || columns.length === 0) return;
    try {
      showToast({
        title: 'Menyiapkan ekspor CSV…',
        description: 'Mengambil baris sesuai filter aktif dari server.',
        tone: 'info',
      });
      const collected: SpreadsheetRow[] = [];
      let currentPage = 1;
      let maxPages = 1;
      do {
        const chunk = await queryServerData(activeConnection.id, {
          worksheetId: activeConnection.activeWorksheetId,
          q: debouncedSearch,
          columnFilters,
          sortBy: customSort === null ? 'none' : customSort?.key,
          sortDir: customSort?.direction,
          page: currentPage,
          pageSize: 200,
        });
        collected.push(...chunk.rows);
        maxPages = chunk.totalPages;
        currentPage += 1;
      } while (currentPage <= maxPages && currentPage <= 50);

      if (maxPages > 50) {
        showToast({
          title: 'Ekspor dibatasi 10.000 baris teratas',
          description: 'Gunakan filter/pencarian untuk mengekspor sebagian data spesifik.',
          tone: 'warning',
        });
      }

      const csvContent = exportRowsToSafeCsv(columns, collected);
      const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${safeFilename || 'spreadsheet-export'}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch {
      showToast({
        title: 'Gagal mengekspor CSV',
        description: 'Terjadi gangguan saat mengambil data dari backend.',
        tone: 'error',
      });
    }
  };

  const serverController: DynamicDataTableServerController | undefined = isBackendMode
    ? {
        totalItems: serverData?.totalItems ?? 0,
        rawRowCount: serverData?.rawRowCount ?? 0,
        totalPages: serverData?.totalPages ?? 1,
        dateColumnKey: serverData?.dateColumnKey ?? null,
        columnSuggestions: serverData?.columnSuggestions ?? {},
        searchQuery: searchInput,
        onSearchQueryChange: (q) => {
          setSearchInput(q);
          setPage(1);
        },
        columnFilters,
        onSetColumnFilter: (columnKey, value) => {
          setPage(1);
          setColumnFilters((prev) => {
            const trimmed = value.trim();
            if (!trimmed) return prev.filter((f) => f.columnKey !== columnKey);
            const exists = prev.some((f) => f.columnKey === columnKey);
            if (exists) {
              return prev.map((f) => (f.columnKey === columnKey ? { columnKey, value } : f));
            }
            return [...prev, { columnKey, value }];
          });
        },
        onRemoveColumnFilter: (columnKey) => {
          setPage(1);
          setColumnFilters((prev) => prev.filter((f) => f.columnKey !== columnKey));
        },
        onClearAllFilters: () => {
          setSearchInput('');
          setDebouncedSearch('');
          setColumnFilters([]);
          setCustomSort(undefined);
          setPage(1);
        },
        sortConfig: effectiveSortConfig,
        onToggleSort: (columnKey) => {
          setPage(1);
          const dateKey = serverData?.dateColumnKey ?? null;
          setCustomSort(() => {
            if (!effectiveSortConfig || effectiveSortConfig.key !== columnKey) {
              return { key: columnKey, direction: columnKey === dateKey ? 'desc' : 'asc' };
            }
            if (effectiveSortConfig.direction === 'asc') {
              return columnKey === dateKey ? null : { key: columnKey, direction: 'desc' };
            }
            return columnKey === dateKey ? { key: columnKey, direction: 'asc' } : null;
          });
        },
        page,
        onPageChange: setPage,
        pageSize,
        onPageSizeChange: (nextSize) => {
          setPageSize(nextSize);
          setPage(1);
        },
        onExportCsv: handleServerExportCsv,
      }
    : undefined;

  return (
    <div className="min-w-0 space-y-4">
      {/* Spreadsheet Context Header */}
      <section
        aria-label="Informasi spreadsheet dan worksheet aktif"
        className="rounded-xl border border-border bg-white p-4 shadow-xs space-y-4"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-base font-semibold text-text-primary">
                {activeConnection.title}
              </h2>
              <StatusBadge status={activeConnection.status} compact />
              {usedFallback ? (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  GViz Fallback
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-text-secondary">
              <span className="inline-flex items-center gap-1">
                <Database className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-text-primary tabular-nums">
                    {formatNumber(totalRawRowCount)}
                  </strong>{' '}
                  baris •{' '}
                  <strong className="font-semibold text-text-primary tabular-nums">
                    {columns.length}
                  </strong>{' '}
                  kolom
                </span>
              </span>

              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Diperbarui: {formatDateTime(effectiveFetchedAt)}</span>
              </span>

              {activeConnection.autoSyncEnabled && nextSyncInSeconds !== null ? (
                <span className="font-medium text-primary tabular-nums">
                  Auto-refresh dalam {nextSyncInSeconds}d
                </span>
              ) : (
                <span>Auto-refresh dijeda</span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {connections.length > 1 ? (
              <select
                aria-label="Ganti spreadsheet"
                value={activeConnection.id}
                onChange={(e) => selectConnection(e.target.value)}
                className="min-h-9.5 max-w-55 truncate rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-medium text-text-primary"
              >
                {connections.map((conn) => (
                  <option key={conn.id} value={conn.id}>
                    {conn.title}
                  </option>
                ))}
              </select>
            ) : null}

            <button
              type="button"
              onClick={() => void syncConnectionNow(activeConnection.id, 'manual')}
              disabled={isSyncing}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{isSyncing ? 'Memuat…' : 'Refresh Data'}</span>
            </button>

            <Link
              to="/settings?tab=spreadsheet"
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              <Link2 className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
              <span>Kelola</span>
            </Link>
          </div>
        </div>

        {/* Inline Worksheet Selector */}
        <div className="border-t border-border pt-3">
          <WorksheetSelector connection={activeConnection} compact />
        </div>
      </section>

      {/* Error / Stale Data Preservation Banner */}
      {activeConnection.lastError ? (
        <SyncErrorBanner
          error={activeConnection.lastError}
          preservingCachedData={hasDataForActiveWorksheet}
          isRetrying={isSyncing}
          onRetry={() => void syncConnectionNow(activeConnection.id, 'manual')}
        />
      ) : null}

      {/* Data Table */}
      {hasDataForActiveWorksheet || isSyncing || isServerLoading || !activeConnection.lastError ? (
        <DynamicDataTable
          columns={columns}
          rows={rows}
          isLoading={isSyncing || isServerLoading}
          defaultPageSize={settings.defaultPageSize}
          density={settings.tableDensity}
          showRowNumbers={settings.showRowNumbers}
          wrapCellText={settings.wrapCellText}
          exportFilenamePrefix={safeFilename || 'spreadsheet-export'}
          serverController={serverController}
        />
      ) : null}
    </div>
  );
}

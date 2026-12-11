import { useEffect, useId, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  Search,
  X,
} from 'lucide-react';
import {
  makeDatasetKey,
  useSpreadsheet,
  type ResolvedPanelTarget,
} from '../../context/SpreadsheetContext';
import { useToast } from '../../context/ToastContext';
import type {
  FilterOperator,
  SpreadsheetColumn,
  SpreadsheetRow,
} from '../../types/spreadsheet';
import { selectSummaryColumnKeys } from '../../utils/dateParser';
import { formatDateTime, formatNumber } from '../../utils/formatters';
import { TicketDetailModal } from './TicketDetailModal';

interface CsoTicketPanelProps {
  target: ResolvedPanelTarget;
  dateFilter: 'all' | 'today';
  resetSignal: number;
}

const OPERATOR_OPTIONS: Array<{ value: FilterOperator; label: string }> = [
  { value: 'contains', label: 'Di dalam' },
  { value: 'equals', label: 'Sama dengan' },
  { value: 'starts_with', label: 'Diawali' },
  { value: 'not_contains', label: 'Tidak memuat' },
];

export function CsoTicketPanel({ target, dateFilter, resetSignal }: CsoTicketPanelProps) {
  const { showToast } = useToast();
  const { isBackendMode, syncRevision, queryServerData } = useSpreadsheet();

  const operatorId = useId();
  const searchId = useId();

  const [operator, setOperator] = useState<FilterOperator>('contains');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = target.config.pageSize || 12;

  const [columns, setColumns] = useState<SpreadsheetColumn[]>([]);
  const [rows, setRows] = useState<SpreadsheetRow[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [rawRowCount, setRawRowCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [dateColumnKey, setDateColumnKey] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<SpreadsheetRow | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch((prev) => {
        if (prev !== searchInput) setPage(1);
        return searchInput;
      });
    }, 180);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (resetSignal > 0) {
      setOperator('contains');
      setSearchInput('');
      setDebouncedSearch('');
      setSortDir('desc');
      setPage(1);
    }
  }, [resetSignal]);

  useEffect(() => {
    setPage(1);
  }, [dateFilter, target.connection?.id, target.worksheet?.id]);

  useEffect(() => {
    if (!isBackendMode || !target.connection || !target.worksheet) return;

    let cancelled = false;
    setLoading(true);

    queryServerData(target.connection.id, {
      worksheetId: target.worksheet.id,
      q: debouncedSearch,
      operator,
      dateFilter,
      sortDir,
      page,
      pageSize,
    })
      .then((res) => {
        if (cancelled) return;
        setColumns(res.columns);
        setRows(res.rows);
        setTotalItems(res.totalItems);
        setRawRowCount(res.rawRowCount);
        setTotalPages(res.totalPages);
        setDateColumnKey(res.dateColumnKey);
        setFetchedAt(res.fetchedAt);
        if (res.page !== page) {
          setPage(res.page);
        }
      })
      .catch(() => {
        // Keep last visible rows on transient query error.
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isBackendMode,
    target.connection,
    target.worksheet,
    debouncedSearch,
    operator,
    dateFilter,
    sortDir,
    page,
    pageSize,
    syncRevision,
    queryServerData,
  ]);

  const summaryColumns = useMemo(() => {
    if (columns.length <= 4) return columns;
    const keys = selectSummaryColumnKeys(columns, dateColumnKey);
    const map = new Map(columns.map((c) => [c.key, c]));
    return keys.map((k) => map.get(k)).filter((c): c is SpreadsheetColumn => Boolean(c));
  }, [columns, dateColumnKey]);

  const handleCopy = async (e: React.MouseEvent, copyId: string, val: string) => {
    e.stopPropagation();
    if (!val.trim() || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(copyId);
      showToast({ title: 'Disalin ke clipboard', description: val, tone: 'info' });
      setTimeout(() => setCopiedKey((c) => (c === copyId ? null : c)), 1200);
    } catch {
      // Ignore clipboard errors.
    }
  };

  const startRecord = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endRecord = Math.min(page * pageSize, totalItems);

  return (
    <section
      aria-label={`Pencarian ${target.config.title}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xs"
    >
      {/* Clean Warm Header + Instant Search */}
      <div className="border-b border-amber-200 bg-amber-50/90 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold tracking-wide text-text-primary uppercase">
              {target.config.title}
            </h2>
            <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-amber-200 tabular-nums">
              {formatNumber(totalItems)}
              {totalItems !== rawRowCount ? ` / ${formatNumber(rawRowCount)}` : ''}
            </span>
          </div>

          {dateColumnKey ? (
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              className="inline-flex h-7 items-center rounded-md border border-amber-200 bg-white px-2 text-[11px] font-medium text-text-primary hover:bg-amber-100/70"
            >
              {sortDir === 'desc' ? 'Terbaru ↓' : 'Terlama ↑'}
            </button>
          ) : dateFilter === 'today' && columns.length > 0 ? (
            <span className="text-[11px] font-medium text-warning">
              Kolom tanggal tidak terdeteksi
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
          <div className="sm:col-span-4">
            <label htmlFor={operatorId} className="sr-only">
              Operator pencarian
            </label>
            <select
              id={operatorId}
              value={operator}
              onChange={(e) => {
                setOperator(e.target.value as FilterOperator);
                setPage(1);
              }}
              className="min-h-10 w-full rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-xs font-medium text-text-primary focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
            >
              {OPERATOR_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="relative sm:col-span-8">
            <label htmlFor={searchId} className="sr-only">
              Cari tiket
            </label>
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              id={searchId}
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nama CSO, nomor tiket, atau site..."
              className="min-h-10 w-full rounded-lg border border-amber-200 bg-white py-2 pr-8 pl-8 text-xs text-text-primary placeholder:text-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
            />
            {searchInput ? (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Hapus pencarian"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      {/* Compact Data Body */}
      {loading && rows.length === 0 ? (
        <div className="space-y-2 p-4" aria-busy="true">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-10 w-full animate-pulse rounded-md bg-slate-100" />
          ))}
        </div>
      ) : !target.connection || !target.worksheet ? (
        <div className="px-4 py-12 text-center text-xs text-text-secondary">
          Panel ini belum dihubungkan oleh Admin ke spreadsheet.
        </div>
      ) : rows.length === 0 ? (
        <div className="px-4 py-12 text-center text-xs text-text-secondary">
          {debouncedSearch
            ? `Tidak ditemukan tiket untuk "${debouncedSearch}".`
            : 'Belum ada data pada worksheet ini.'}
        </div>
      ) : (
        <>
          {/* Mobile Compact Cards */}
          <div className="divide-y divide-border sm:hidden">
            {rows.map((row) => (
              <div
                key={row.__rowId}
                role="button"
                tabIndex={0}
                onClick={() => setSelectedRow(row)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedRow(row);
                  }
                }}
                className="cursor-pointer space-y-1.5 px-3.5 py-3 transition-colors even:bg-slate-50/70 hover:bg-primary/5"
              >
                {summaryColumns.map((col, idx) => {
                  const val = row.cells[col.key] ?? '';
                  const copyId = makeDatasetKey(row.__rowId, col.key);
                  return (
                    <div key={col.key} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] text-text-secondary">{col.label}</span>
                      <span
                        className={`truncate font-medium ${
                          idx === 1 ? 'font-mono text-primary' : 'text-text-primary'
                        }`}
                      >
                        {val || '—'}
                      </span>
                      {idx === 1 && val ? (
                        <button
                          type="button"
                          onClick={(e) => void handleCopy(e, copyId, val)}
                          aria-label={`Salin ${val}`}
                          className="rounded p-1 text-text-secondary hover:bg-white"
                        >
                          {copiedKey === copyId ? (
                            <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Desktop / Tablet 4-Column Compact Table */}
          <div className="hidden w-full overflow-x-auto sm:block">
            <table className="w-full border-collapse text-left">
              <thead className="border-b border-border bg-slate-50">
                <tr>
                  {summaryColumns.map((col, idx) => (
                    <th
                      key={col.key}
                      scope="col"
                      className={`px-3 py-2 text-[11px] font-semibold tracking-wide text-slate-600 whitespace-nowrap ${
                        idx === summaryColumns.length - 1 ? 'text-right' : ''
                      }`}
                    >
                      {col.label}
                    </th>
                  ))}
                  <th scope="col" className="w-10 px-2 py-2 text-right text-[11px] text-slate-400">
                    <span className="sr-only">Detail</span>
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border/70">
                {rows.map((row) => (
                  <tr
                    key={row.__rowId}
                    onClick={() => setSelectedRow(row)}
                    className="cursor-pointer transition-colors odd:bg-white even:bg-slate-50/70 hover:bg-primary/5"
                  >
                    {summaryColumns.map((col, idx) => {
                      const val = row.cells[col.key] ?? '';
                      const copyId = makeDatasetKey(row.__rowId, col.key);
                      const isCopied = copiedKey === copyId;
                      const isTicketCol =
                        idx === 1 || /\b(id|tiket|ticket|no\.?\s*tiket)\b/i.test(col.label);
                      const isLast = idx === summaryColumns.length - 1;

                      return (
                        <td
                          key={col.key}
                          className={`px-3 py-2.5 text-xs text-text-primary ${
                            isLast ? 'text-right tabular-nums whitespace-nowrap' : ''
                          }`}
                        >
                          {isTicketCol && val ? (
                            <button
                              type="button"
                              onClick={(e) => void handleCopy(e, copyId, val)}
                              title="Klik untuk salin nomor tiket"
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-text-primary transition-colors hover:bg-primary/10 hover:text-primary"
                            >
                              <span>{val}</span>
                              {isCopied ? (
                                <Check className="h-3 w-3 text-success" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3 opacity-50" aria-hidden="true" />
                              )}
                            </button>
                          ) : (
                            <span className="block max-w-44 truncate">
                              {val || <span className="text-slate-300">—</span>}
                            </span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-2 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedRow(row);
                        }}
                        aria-label="Lihat detail tiket"
                        title="Lihat detail lengkap"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md text-text-secondary hover:bg-white hover:text-primary"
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

      {/* Clean Minimal Footer */}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border bg-slate-50/70 px-3.5 py-2 text-[11px] text-text-secondary">
        <span className="tabular-nums">
          Menampilkan <strong className="text-text-primary">{formatNumber(startRecord)}–{formatNumber(endRecord)}</strong>{' '}
          dari <strong className="text-text-primary">{formatNumber(totalItems)}</strong>
          {fetchedAt ? ` • ${formatDateTime(fetchedAt)}` : ''}
        </span>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
            aria-label="Halaman sebelumnya"
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <span className="px-1.5 font-medium text-text-primary tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
            aria-label="Halaman berikutnya"
            className="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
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

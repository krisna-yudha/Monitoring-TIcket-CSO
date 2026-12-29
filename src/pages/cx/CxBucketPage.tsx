import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  FilterX,
  Inbox,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { CxCallFormModal } from '../../components/cx/CxCallFormModal';
import { CxTicketDetailModal } from '../../components/cx/CxTicketDetailModal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxBatchRecord,
  CxCallStatus,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import {
  CX_CALL_OUTCOME_LABELS,
  CX_CALL_STATUS_META,
  CX_CONFORMITY_META,
  buildCxBatchLabelMap,
  classifyCxTicketSource,
  extractBucketTicketSnippet,
  formatCxUploadDateLabel,
} from '../../utils/cxLabels';
import {
  clearAllCxFormDraftsForTicket,
  hasCxFormDraftForTicket,
} from '../../utils/cxFormDraft';
import { formatDateTime, formatNumber } from '../../utils/formatters';

const STATUS_DOT_CLASS: Record<CxCallStatus, string> = {
  pending: 'bg-slate-400',
  callback: 'bg-amber-500',
  completed: 'bg-emerald-500',
  disconnected: 'bg-rose-500',
};

export function CxBucketPage() {
  const { showToast } = useToast();

  const [batches, setBatches] = useState<CxBatchRecord[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'' | 'gangguan' | 'aktivasi'>('');
  const [statusFilter, setStatusFilter] = useState<'all' | CxCallStatus>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [tickets, setTickets] = useState<CxTicketRecord[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [statusCounts, setStatusCounts] = useState<{
    pending: number;
    callback: number;
    completed: number;
    disconnected: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedTicketId, setCopiedTicketId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState<{ ids: string[]; label: string } | null>(
    null,
  );
  const [deletingTickets, setDeletingTickets] = useState(false);

  const [detailTicket, setDetailTicket] = useState<CxTicketRecord | null>(null);
  const [modalState, setModalState] = useState<{
    ticket: CxTicketRecord;
    branch: 'connected' | 'disconnected';
  } | null>(null);

  const loadBatches = useCallback(async () => {
    try {
      const res = await apiClient.cxListBatches();
      setBatches(res.batches);
    } catch {
      // ignore
    }
  }, []);

  const loadBucket = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.cxQueryTickets({
        scope: 'bucket',
        assignedTo: 'me',
        batchId: selectedBatchId || undefined,
        category: categoryFilter || undefined,
        callStatus: statusFilter === 'all' ? undefined : statusFilter,
        q: search || undefined,
        page,
        pageSize: 20,
      });
      setTickets(res.items);
      setTotalItems(res.totalItems);
      setTotalPages(res.totalPages);
      setStatusCounts(res.statusCounts ?? null);
      setSelectedIds((prev) => prev.filter((id) => res.items.some((item) => item.id === id)));
      if (res.page < page) {
        setPage(res.page);
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memuat bucket tiket.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId, categoryFilter, statusFilter, search, page, showToast]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    void loadBucket();
  }, [loadBucket]);

  const columnsByBatch = new Map<string, SpreadsheetColumn[]>(
    batches.map((b) => [b.id, b.columns]),
  );
  const batchLabelMap = useMemo(() => buildCxBatchLabelMap(batches), [batches]);

  const openConfirmationModal = (
    ticket: CxTicketRecord,
    branch: 'connected' | 'disconnected',
  ) => {
    setModalState({ ticket, branch });
  };

  const toggleSelectTicket = (ticketId: string) => {
    setSelectedIds((prev) =>
      prev.includes(ticketId) ? prev.filter((id) => id !== ticketId) : [...prev, ticketId],
    );
  };

  const allVisibleSelected =
    tickets.length > 0 && tickets.every((t) => selectedIds.includes(t.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !tickets.some((t) => t.id === id)));
      return;
    }
    setSelectedIds((prev) => {
      const merged = new Set(prev);
      for (const t of tickets) merged.add(t.id);
      return Array.from(merged);
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm || deletingTickets) return;
    const targetIds = deleteConfirm.ids;
    setDeletingTickets(true);
    try {
      const res =
        targetIds.length === 1
          ? await apiClient.cxDeleteTicket(targetIds[0]!)
          : await apiClient.cxBulkDeleteTickets(targetIds);
      for (const deletedId of res.deletedIds) {
        clearAllCxFormDraftsForTicket(deletedId);
      }
      setSelectedIds((prev) => prev.filter((id) => !res.deletedIds.includes(id)));
      setDeleteConfirm(null);
      showToast({
        title: `${res.deletedCount} tiket dihapus dari bucket`,
        tone: 'success',
      });
      if (res.deletedIds.length >= tickets.length && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        await loadBucket();
      }
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menghapus tiket.';
      showToast({ title: 'Hapus gagal', description: msg, tone: 'error' });
    } finally {
      setDeletingTickets(false);
    }
  };

  const handleCopyIdentifier = async (
    e: MouseEvent<HTMLButtonElement>,
    ticketId: string,
    identifier: string,
  ) => {
    e.stopPropagation();
    if (!identifier || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(identifier);
      setCopiedTicketId(ticketId);
      showToast({ title: 'Disalin ke clipboard', description: identifier, tone: 'info' });
      setTimeout(() => {
        setCopiedTicketId((prev) => (prev === ticketId ? null : prev));
      }, 1200);
    } catch {
      // ignore clipboard errors
    }
  };

  const hasActiveFilters = Boolean(selectedBatchId || categoryFilter || search.trim());

  const handleResetFilters = () => {
    setSelectedBatchId('');
    setCategoryFilter('');
    setSearch('');
    setPage(1);
  };

  const getTabCount = (tabId: 'all' | CxCallStatus): number | null => {
    if (!statusCounts) return null;
    if (tabId === 'all') {
      return statusCounts.pending + statusCounts.callback + statusCounts.completed;
    }
    return statusCounts[tabId];
  };

  const emptyStateMeta = (() => {
    if (hasActiveFilters) {
      return {
        title: 'Tidak ada tiket sesuai filter',
        description: 'Ubah kata kunci pencarian, kategori, atau reset filter untuk melihat antrean.',
      };
    }
    switch (statusFilter) {
      case 'disconnected':
        return {
          title: 'Rekap Tidak Terhubung kosong',
          description: 'Belum ada tiket yang dipindahkan ke rekap Tidak Terhubung.',
        };
      case 'callback':
        return {
          title: 'Belum ada tiket Callback',
          description: 'Tiket yang dijadwalkan untuk dihubungi ulang akan muncul di sini.',
        };
      case 'completed':
        return {
          title: 'Belum ada tiket Selesai',
          description: 'Tiket yang sudah selesai dikonfirmasi akan tercatat di tab ini.',
        };
      case 'pending':
        return {
          title: 'Semua tiket sudah dihubungi',
          description: 'Tidak ada lagi antrean Belum Dihubungi saat ini.',
        };
      default:
        return {
          title: 'Bucket kosong',
          description: 'Belum ada tiket yang dibagikan ke bucket Anda.',
        };
    }
  })();

  return (
    <div className="space-y-4">
      {/* Compact Refined Toolbar */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-white p-3.5 shadow-xs 2xl:flex-row 2xl:items-center 2xl:justify-between">
        <div
          role="tablist"
          aria-label="Rekap status bucket"
          className="inline-flex flex-wrap items-center gap-1 self-start rounded-lg border border-border bg-slate-50/80 p-1 2xl:shrink-0"
        >
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'pending', label: 'Belum Dihubungi' },
              { id: 'callback', label: 'Callback' },
              { id: 'completed', label: 'Selesai' },
              { id: 'disconnected', label: 'Tidak Terhubung' },
            ] as const
          ).map((tab) => {
            const tabCount = getTabCount(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-label={tab.label}
                aria-selected={statusFilter === tab.id}
                onClick={() => {
                  setStatusFilter(tab.id);
                  setPage(1);
                }}
                className={`inline-flex items-center whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold transition-all focus-visible:outline-2 focus-visible:outline-primary ${statusFilter === tab.id
                  ? 'bg-white text-text-primary shadow-xs ring-1 ring-slate-200/70'
                  : 'text-text-secondary hover:text-text-primary'
                  }`}
              >
                <span>{tab.label}</span>
                {tabCount !== null ? (
                  <span
                    aria-hidden="true"
                    className={`ml-1.5 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                      statusFilter === tab.id
                        ? 'bg-primary/10 text-primary'
                        : tab.id === 'disconnected' && tabCount > 0
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {formatNumber(tabCount)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <select
            aria-label="Filter batch bucket"
            value={selectedBatchId}
            onChange={(e) => {
              setSelectedBatchId(e.target.value);
              setPage(1);
            }}
            className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary transition-colors focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/15 sm:flex-initial sm:max-w-44"
          >
            <option value="">Semua Tanggal</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {batchLabelMap.get(b.id) ?? formatCxUploadDateLabel(b.createdAt)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter kategori bucket"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as '' | 'gangguan' | 'aktivasi');
              setPage(1);
            }}
            className="h-9 shrink-0 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary transition-colors focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/15"
          >
            <option value="">Semua Kategori</option>
            <option value="gangguan">Gangguan</option>
            <option value="aktivasi">Aktivasi</option>
          </select>

          <div className="relative min-w-44 flex-1 2xl:w-52 2xl:flex-initial">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari no tiket / ID permohonan..."
              className="h-9 w-full rounded-lg border border-border bg-white py-1.5 pr-3 pl-8 text-xs text-text-primary transition-colors focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/15"
            />
          </div>

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-slate-50 hover:text-text-primary"
            >
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void loadBucket()}
            disabled={loading}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-3 text-xs font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      {loading && tickets.length === 0 ? (
        <div className="rounded-xl border border-border bg-white p-8 text-center text-xs text-text-secondary">
          Memuat bucket…
        </div>
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={emptyStateMeta.title}
          description={emptyStateMeta.description}
          action={
            hasActiveFilters ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3.5 text-xs font-semibold text-text-primary hover:bg-slate-50"
              >
                <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Filter</span>
              </button>
            ) : statusFilter !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setPage(1);
                }}
                className="inline-flex min-h-9 items-center rounded-lg border border-border bg-white px-3.5 text-xs font-semibold text-text-primary hover:bg-slate-50"
              >
                <span>Lihat Antrean Semua</span>
              </button>
            ) : undefined
          }
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
          {selectedIds.length > 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/15 bg-primary/5 px-3.5 py-2 text-xs">
              <span className="font-semibold text-primary tabular-nums">
                {selectedIds.length} tiket dipilih
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="inline-flex h-7.5 items-center rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-slate-50 hover:text-text-primary"
                >
                  Batal Pilih
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDeleteConfirm({
                      ids: selectedIds,
                      label: `${selectedIds.length} tiket terpilih`,
                    })
                  }
                  className="inline-flex h-7.5 items-center gap-1.5 rounded-lg bg-danger px-3 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-red-700"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hapus Terpilih ({selectedIds.length})</span>
                </button>
              </div>
            </div>
          ) : null}

          {/* Mobile Cards */}
          <div className="divide-y divide-border md:hidden">
            {tickets.map((t, idx) => {
              const sourceInfo = classifyCxTicketSource(t);
              const snippet = extractBucketTicketSnippet(t, columnsByBatch.get(t.batchId) ?? []);
              const savedConnected = Boolean(t.formSubmittedAt && t.callOutcome === 'tersambung');
              const savedDisconnected = Boolean(
                t.formSubmittedAt && t.callOutcome && t.callOutcome !== 'tersambung',
              );
              const hasDraft = hasCxFormDraftForTicket(t.id);
              const isSelected = selectedIds.includes(t.id);
              const rowOrder = (page - 1) * 20 + idx + 1;
              return (
                <div key={t.id} className="space-y-3 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectTicket(t.id)}
                          aria-label={`Pilih tiket ${sourceInfo.identifier}`}
                          className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
                        />
                        <span className="font-mono text-[11px] text-slate-400">#{rowOrder}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${sourceInfo.kind === 'new_activation'
                            ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100'
                            : 'bg-sky-50 text-sky-700 ring-1 ring-sky-100'
                            }`}
                        >
                          {sourceInfo.idLabel}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailTicket(t)}
                          title="Lihat detail tiket"
                          className="text-left font-mono text-sm font-bold text-text-primary transition-colors hover:text-primary hover:underline"
                        >
                          {sourceInfo.identifier}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleCopyIdentifier(e, t.id, sourceInfo.identifier)}
                          aria-label={`Salin ${sourceInfo.identifier}`}
                          className="rounded p-1 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
                        >
                          {copiedTicketId === t.id ? (
                            <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {snippet.summaryLine ? (
                        <p className="truncate text-[11px] text-text-secondary">
                          {snippet.summaryLine}
                        </p>
                      ) : null}
                      {snippet.areaLabel || snippet.dateLabel ? (
                        <p className="truncate text-[11px] text-slate-500">
                          {[snippet.areaLabel, snippet.dateLabel].filter(Boolean).join(' • ')}
                        </p>
                      ) : null}
                      {t.formSubmittedAt && t.callOutcome ? (
                        <p className="text-[11px] text-text-secondary">
                          {CX_CALL_OUTCOME_LABELS[t.callOutcome]}
                          {t.conformityStatus && t.conformityStatus !== 'belum_terkonfirmasi'
                            ? ` • ${CX_CONFORMITY_META[t.conformityStatus].label}`
                            : ''}
                        </p>
                      ) : null}
                      {t.callStatus === 'callback' &&
                      (t.callbackAt || t.formAnswers?.waktuDihubungi) ? (
                        <p className="text-[11px] font-medium text-amber-700">
                          Jadwal:{' '}
                          {t.callbackAt
                            ? formatDateTime(t.callbackAt)
                            : t.formAnswers?.waktuDihubungi}
                        </p>
                      ) : null}
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${CX_CALL_STATUS_META[t.callStatus].badgeClass
                        }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT_CLASS[t.callStatus]}`}
                        aria-hidden="true"
                      />
                      <span>{CX_CALL_STATUS_META[t.callStatus].label}</span>
                    </span>
                  </div>

                  {hasDraft ? (
                    <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Draf Form Tersimpan
                    </span>
                  ) : null}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openConfirmationModal(t, 'connected')}
                      className={`inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors ${savedConnected
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        : 'border-primary/25 bg-primary/8 text-blue-700 hover:border-primary hover:bg-primary hover:text-white'
                        }`}
                    >
                      <PhoneCall className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Call Terhubung</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openConfirmationModal(t, 'disconnected')}
                      className={`inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors ${savedDisconnected
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-border bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800'
                        }`}
                    >
                      <PhoneOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Tidak Terhubung</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDeleteConfirm({
                          ids: [t.id],
                          label: sourceInfo.identifier,
                        })
                      }
                      title="Hapus tiket dari bucket"
                      aria-label={`Hapus tiket ${sourceInfo.identifier}`}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-white text-danger transition-colors hover:border-danger hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Refined Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="w-16 py-2.5 pr-2 pl-3">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        disabled={tickets.length === 0}
                        aria-label="Pilih semua tiket di halaman ini"
                        className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
                      />
                      <span>#</span>
                    </div>
                  </th>
                  <th className="min-w-68 px-3 py-2.5">Nomor Tiket / ID Permohonan</th>
                  <th className="min-w-48 px-3 py-2.5">Area &amp; Tanggal</th>
                  <th className="w-32 px-3 py-2.5 whitespace-nowrap">Status</th>
                  <th className="w-64 py-2.5 pr-3 pl-2 text-right whitespace-nowrap">Pilihan Call &amp; Form</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tickets.map((t, idx) => {
                  const sourceInfo = classifyCxTicketSource(t);
                  const snippet = extractBucketTicketSnippet(
                    t,
                    columnsByBatch.get(t.batchId) ?? [],
                  );
                  const savedConnected = Boolean(
                    t.formSubmittedAt && t.callOutcome === 'tersambung',
                  );
                  const savedDisconnected = Boolean(
                    t.formSubmittedAt && t.callOutcome && t.callOutcome !== 'tersambung',
                  );
                  const hasDraft = hasCxFormDraftForTicket(t.id);
                  const isSelected = selectedIds.includes(t.id);
                  const rowOrder = (page - 1) * 20 + idx + 1;
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setDetailTicket(t)}
                      title="Klik baris atau nomor tiket untuk lihat Detail & Nomor Telepon"
                      className={`group cursor-pointer transition-colors hover:bg-slate-50/80 ${
                        isSelected ? 'bg-primary/5' : ''
                      }`}
                    >
                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="w-16 py-3 pr-2 pl-3 align-middle font-mono text-[11px] text-slate-400 tabular-nums"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectTicket(t.id)}
                            aria-label={`Pilih tiket ${sourceInfo.identifier}`}
                            className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary/30"
                          />
                          <span>{rowOrder}</span>
                        </div>
                      </td>
                      <td className="min-w-68 px-3 py-3 align-middle">
                        <div className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDetailTicket(t);
                            }}
                            title="Lihat detail tiket"
                            className="font-mono text-[13px] font-bold tracking-tight text-slate-800 transition-colors hover:text-primary hover:underline group-hover:text-primary"
                          >
                            {sourceInfo.identifier}
                          </button>
                          <button
                            type="button"
                            onClick={(e) =>
                              void handleCopyIdentifier(e, t.id, sourceInfo.identifier)
                            }
                            aria-label={`Salin ${sourceInfo.identifier}`}
                            title="Salin nomor"
                            className="rounded p-0.5 text-slate-400 opacity-75 transition-colors hover:bg-slate-200/70 hover:text-slate-700 group-hover:opacity-100"
                          >
                            {copiedTicketId === t.id ? (
                              <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                          <span
                            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${sourceInfo.kind === 'new_activation'
                              ? 'bg-indigo-50/90 text-indigo-700 ring-1 ring-indigo-100'
                              : 'bg-sky-50/90 text-sky-700 ring-1 ring-sky-100'
                              }`}
                          >
                            {sourceInfo.idLabel}
                          </span>
                        </div>
                        {snippet.summaryLine ? (
                          <p
                            title={snippet.summaryLine}
                            className="mt-1 max-w-xs truncate text-[11px] font-medium text-text-secondary lg:max-w-sm"
                          >
                            {snippet.summaryLine}
                          </p>
                        ) : null}
                      </td>

                      <td className="min-w-52 px-3 py-3 align-middle">
                        <p
                          title={snippet.areaLabel || t.batchName || undefined}
                          className="max-w-xs truncate text-xs font-medium text-slate-700 xl:max-w-sm"
                        >
                          {snippet.areaLabel || t.batchName || '—'}
                        </p>
                        {snippet.dateLabel ? (
                          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
                            {snippet.dateLabel}
                          </p>
                        ) : null}
                      </td>

                      <td className="w-36 px-3 py-3 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${CX_CALL_STATUS_META[t.callStatus].badgeClass
                            }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT_CLASS[t.callStatus]}`}
                            aria-hidden="true"
                          />
                          <span>{CX_CALL_STATUS_META[t.callStatus].label}</span>
                        </span>
                        {hasDraft ? (
                          <span className="mt-1 inline-block rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                            Draf Tersimpan
                          </span>
                        ) : null}
                        {t.formSubmittedAt && t.callOutcome ? (
                          <p className="mt-1 text-[11px] text-text-secondary">
                            {CX_CALL_OUTCOME_LABELS[t.callOutcome]}
                            {t.conformityStatus && t.conformityStatus !== 'belum_terkonfirmasi'
                              ? ` • ${CX_CONFORMITY_META[t.conformityStatus].label}`
                              : ''}
                          </p>
                        ) : null}
                        {t.callStatus === 'callback' &&
                        (t.callbackAt || t.formAnswers?.waktuDihubungi) ? (
                          <p className="mt-0.5 text-[11px] font-medium text-amber-700">
                            Jadwal:{' '}
                            {t.callbackAt
                              ? formatDateTime(t.callbackAt)
                              : t.formAnswers?.waktuDihubungi}
                          </p>
                        ) : null}
                      </td>

                      <td
                        onClick={(e) => e.stopPropagation()}
                        className="w-64 py-3 pr-3 pl-2 text-right align-middle whitespace-nowrap"
                      >
                        <div className="inline-flex flex-nowrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openConfirmationModal(t, 'connected');
                            }}
                            className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${savedConnected
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                              : 'border-primary/25 bg-primary/8 text-blue-700 hover:border-primary hover:bg-primary hover:text-white'
                              }`}
                          >
                            <PhoneCall className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Call Terhubung</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openConfirmationModal(t, 'disconnected');
                            }}
                            className={`inline-flex h-8 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${savedDisconnected
                              ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                              : 'border-border bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800'
                              }`}
                          >
                            <PhoneOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Tidak Terhubung</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteConfirm({
                                ids: [t.id],
                                label: sourceInfo.identifier,
                              });
                            }}
                            title="Hapus tiket dari bucket"
                            aria-label={`Hapus tiket ${sourceInfo.identifier}`}
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-red-200 bg-white text-danger transition-colors hover:border-danger hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-border bg-slate-50/60 px-4 py-2.5 text-xs text-text-secondary">
            <span className="tabular-nums">
              {formatNumber(totalItems)} tiket • Hal {page}/{totalPages}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label="Halaman sebelumnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-md border border-border bg-white transition-colors hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                aria-label="Halaman berikutnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded-md border border-border bg-white transition-colors hover:bg-slate-50 disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      <CxTicketDetailModal
        open={Boolean(detailTicket)}
        ticket={detailTicket}
        columns={detailTicket ? (columnsByBatch.get(detailTicket.batchId) ?? []) : []}
        onClose={() => setDetailTicket(null)}
      />

      <CxCallFormModal
        open={Boolean(modalState)}
        ticket={modalState?.ticket ?? null}
        columns={modalState ? (columnsByBatch.get(modalState.ticket.batchId) ?? []) : []}
        initialConnectionBranch={modalState?.branch}
        canEdit={true}
        onClose={() => setModalState(null)}
        onSaved={() => {
          void loadBucket();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        title={
          deleteConfirm && deleteConfirm.ids.length > 1
            ? `Hapus ${deleteConfirm.ids.length} Tiket?`
            : 'Hapus Tiket dari Bucket?'
        }
        description={
          deleteConfirm
            ? deleteConfirm.ids.length > 1
              ? `${deleteConfirm.ids.length} tiket terpilih akan dihapus permanen dari bucket Anda.`
              : `Tiket "${deleteConfirm.label}" akan dihapus permanen dari bucket Anda.`
            : ''
        }
        confirmLabel={deletingTickets ? 'Menghapus…' : 'Hapus'}
        tone="danger"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deletingTickets) setDeleteConfirm(null);
        }}
      />
    </div>
  );
}

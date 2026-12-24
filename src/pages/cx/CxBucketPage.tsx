import { useCallback, useEffect, useState, type MouseEvent } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Inbox,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Search,
} from 'lucide-react';
import { CxCallFormModal } from '../../components/cx/CxCallFormModal';
import { CxTicketDetailModal } from '../../components/cx/CxTicketDetailModal';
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
  classifyCxTicketSource,
  extractBucketTicketSnippet,
} from '../../utils/cxLabels';
import { formatNumber } from '../../utils/formatters';

const STATUS_DOT_CLASS: Record<CxCallStatus, string> = {
  pending: 'bg-slate-400',
  callback: 'bg-amber-500',
  completed: 'bg-emerald-500',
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
  const [loading, setLoading] = useState(true);
  const [copiedTicketId, setCopiedTicketId] = useState<string | null>(null);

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

  const openConfirmationModal = (
    ticket: CxTicketRecord,
    branch: 'connected' | 'disconnected',
  ) => {
    setModalState({ ticket, branch });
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

  return (
    <div className="space-y-4">
      {/* Compact Refined Toolbar */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-slate-50/80 p-1">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'pending', label: 'Belum Dihubungi' },
              { id: 'callback', label: 'Callback' },
              { id: 'completed', label: 'Selesai' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id);
                setPage(1);
              }}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-all ${
                statusFilter === tab.id
                  ? 'bg-white text-text-primary shadow-xs ring-1 ring-slate-200/70'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter batch bucket"
            value={selectedBatchId}
            onChange={(e) => {
              setSelectedBatchId(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary transition-colors focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/15"
          >
            <option value="">Semua Batch</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.batchName}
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
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary transition-colors focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/15"
          >
            <option value="">Semua Kategori</option>
            <option value="gangguan">Gangguan</option>
            <option value="aktivasi">Aktivasi</option>
          </select>

          <div className="relative w-full sm:w-56">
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

          <button
            type="button"
            onClick={() => void loadBucket()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-60"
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
          title="Bucket kosong"
          description="Belum ada tiket di antrean ini."
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
          {/* Mobile Cards */}
          <div className="divide-y divide-border md:hidden">
            {tickets.map((t, idx) => {
              const sourceInfo = classifyCxTicketSource(t);
              const snippet = extractBucketTicketSnippet(t, columnsByBatch.get(t.batchId) ?? []);
              const savedConnected = Boolean(t.formSubmittedAt && t.callOutcome === 'tersambung');
              const savedDisconnected = Boolean(
                t.formSubmittedAt && t.callOutcome && t.callOutcome !== 'tersambung',
              );
              const rowOrder = (page - 1) * 20 + idx + 1;
              return (
                <div key={t.id} className="space-y-3 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] text-slate-400">#{rowOrder}</span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                            sourceInfo.kind === 'new_activation'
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
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        CX_CALL_STATUS_META[t.callStatus].badgeClass
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT_CLASS[t.callStatus]}`}
                        aria-hidden="true"
                      />
                      <span>{CX_CALL_STATUS_META[t.callStatus].label}</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openConfirmationModal(t, 'connected')}
                      className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        savedConnected
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                          : 'border-primary/25 bg-primary/8 text-blue-700 hover:border-primary hover:bg-primary hover:text-white'
                      }`}
                    >
                      <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Call Terhubung</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openConfirmationModal(t, 'disconnected')}
                      className={`inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        savedDisconnected
                          ? 'border-amber-300 bg-amber-50 text-amber-900'
                          : 'border-border bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800'
                      }`}
                    >
                      <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tidak Terhubung</span>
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
                  <th className="py-2.5 pr-3 pl-4 w-12">#</th>
                  <th className="px-3 py-2.5">Nomor Tiket / ID Permohonan</th>
                  <th className="px-3 py-2.5">Area &amp; Tanggal</th>
                  <th className="px-3 py-2.5 whitespace-nowrap">Status</th>
                  <th className="py-2.5 pr-4 pl-3 text-right whitespace-nowrap">Pilihan Call &amp; Form</th>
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
                  const rowOrder = (page - 1) * 20 + idx + 1;
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setDetailTicket(t)}
                      className="group cursor-pointer transition-colors hover:bg-slate-50/80"
                    >
                      <td className="py-3 pr-3 pl-4 align-top font-mono text-[11px] text-slate-400 tabular-nums">
                        {rowOrder}
                      </td>
                      <td className="px-3 py-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                            className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                              sourceInfo.kind === 'new_activation'
                                ? 'bg-indigo-50/90 text-indigo-700 ring-1 ring-indigo-100'
                                : 'bg-sky-50/90 text-sky-700 ring-1 ring-sky-100'
                            }`}
                          >
                            {sourceInfo.idLabel}
                          </span>
                        </div>
                        {snippet.summaryLine ? (
                          <p className="mt-1 text-[11px] font-medium text-text-secondary">
                            {snippet.summaryLine}
                          </p>
                        ) : null}
                      </td>

                      <td className="px-3 py-3 align-top">
                        <p className="text-xs font-medium text-slate-700">
                          {snippet.areaLabel || t.batchName || '—'}
                        </p>
                        {snippet.dateLabel ? (
                          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
                            {snippet.dateLabel}
                          </p>
                        ) : null}
                      </td>

                      <td className="px-3 py-3 align-middle whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            CX_CALL_STATUS_META[t.callStatus].badgeClass
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT_CLASS[t.callStatus]}`}
                            aria-hidden="true"
                          />
                          <span>{CX_CALL_STATUS_META[t.callStatus].label}</span>
                        </span>
                        {t.formSubmittedAt && t.callOutcome ? (
                          <p className="mt-1 text-[11px] text-text-secondary">
                            {CX_CALL_OUTCOME_LABELS[t.callOutcome]}
                            {t.conformityStatus && t.conformityStatus !== 'belum_terkonfirmasi'
                              ? ` • ${CX_CONFORMITY_META[t.conformityStatus].label}`
                              : ''}
                          </p>
                        ) : null}
                      </td>

                      <td className="py-3 pr-4 pl-3 text-right align-middle whitespace-nowrap">
                        <div className="inline-flex flex-nowrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openConfirmationModal(t, 'connected');
                            }}
                            className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                              savedConnected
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
                            className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                              savedDisconnected
                                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                : 'border-border bg-white text-slate-600 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-800'
                            }`}
                          >
                            <PhoneOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Tidak Terhubung</span>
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
    </div>
  );
}

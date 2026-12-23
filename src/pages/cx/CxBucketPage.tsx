import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Inbox,
  Phone,
  PhoneCall,
  RefreshCw,
  Search,
} from 'lucide-react';
import { CxCallFormModal } from '../../components/cx/CxCallFormModal';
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
  CX_SERVICE_TYPE_LABELS,
} from '../../utils/cxLabels';
import { formatDateTime, formatNumber } from '../../utils/formatters';

export function CxBucketPage() {
  const { showToast } = useToast();

  const [batches, setBatches] = useState<CxBatchRecord[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CxCallStatus>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [tickets, setTickets] = useState<CxTicketRecord[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeTicket, setActiveTicket] = useState<CxTicketRecord | null>(null);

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
  }, [selectedBatchId, statusFilter, search, page, showToast]);

  useEffect(() => {
    void loadBatches();
  }, [loadBatches]);

  useEffect(() => {
    void loadBucket();
  }, [loadBucket]);

  const columnsByBatch = new Map<string, SpreadsheetColumn[]>(
    batches.map((b) => [b.id, b.columns]),
  );

  const getTicketPreviewText = (ticket: CxTicketRecord) => {
    const fallbackValues = Object.values(ticket.cells).filter(Boolean).slice(0, 3);
    return {
      primary: ticket.ticketNo || fallbackValues[0] || `Baris #${ticket.rowNumber}`,
      secondary: ticket.customerName || fallbackValues[1] || 'Customer',
      phone: ticket.customerPhone || '',
    };
  };

  const handleCopyPhone = async (e: React.MouseEvent, id: string, phone: string) => {
    e.stopPropagation();
    if (!phone || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(phone);
      setCopiedId(id);
      showToast({ title: 'Nomor disalin', description: phone, tone: 'info' });
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1200);
    } catch {
      // ignore clipboard error
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Toolbar */}
      <section className="flex flex-col gap-2.5 rounded-xl border border-border bg-white p-3.5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-slate-50 p-0.5">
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
              className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                statusFilter === tab.id
                  ? 'bg-white text-text-primary shadow-xs'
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
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary"
          >
            <option value="">Semua Batch</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.batchName}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-60">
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
              placeholder="Cari tiket, nama, HP..."
              className="h-9 w-full rounded-lg border border-border bg-white py-1.5 pr-3 pl-8 text-xs text-text-primary focus:border-primary focus:outline-hidden"
            />
          </div>

          <button
            type="button"
            onClick={() => void loadBucket()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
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
            {tickets.map((t) => {
              const info = getTicketPreviewText(t);
              return (
                <div
                  key={t.id}
                  onClick={() => setActiveTicket(t)}
                  className="cursor-pointer space-y-2 p-3.5 hover:bg-slate-50/70"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-xs font-bold text-primary">{info.primary}</p>
                      <p className="truncate text-sm font-semibold text-text-primary">
                        {info.secondary}
                      </p>
                      {info.phone ? (
                        <div className="mt-1 flex items-center gap-2">
                          <a
                            href={`tel:${info.phone}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 font-mono text-xs font-medium text-primary hover:underline"
                          >
                            <Phone className="h-3 w-3" aria-hidden="true" />
                            <span>{info.phone}</span>
                          </a>
                          <button
                            type="button"
                            onClick={(e) => void handleCopyPhone(e, t.id, info.phone)}
                            aria-label="Salin nomor telepon"
                            className="rounded p-1 text-text-secondary hover:bg-slate-100"
                          >
                            {copiedId === t.id ? (
                              <Check className="h-3 w-3 text-success" aria-hidden="true" />
                            ) : (
                              <Copy className="h-3 w-3" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      ) : null}
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                        CX_CALL_STATUS_META[t.callStatus].badgeClass
                      }`}
                    >
                      {CX_CALL_STATUS_META[t.callStatus].label}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="truncate text-[11px] text-text-secondary">
                      {t.sourceCategory || t.batchName || ''}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveTicket(t);
                      }}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white"
                    >
                      <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.formSubmittedAt ? 'Edit Form' : 'Isi Form'}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Tiket</th>
                  <th className="px-3 py-2.5">Customer &amp; Kontak</th>
                  <th className="px-3 py-2.5">Kategori / Sumber</th>
                  <th className="px-3 py-2.5">Antrean</th>
                  <th className="px-3 py-2.5">Hasil Form</th>
                  <th className="px-3 py-2.5">Waktu</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tickets.map((t) => {
                  const info = getTicketPreviewText(t);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setActiveTicket(t)}
                      className="cursor-pointer hover:bg-primary/4"
                    >
                      <td className="px-4 py-2.5 font-mono font-semibold text-primary">
                        {info.primary}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-text-primary">{info.secondary}</p>
                        {info.phone ? (
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <a
                              href={`tel:${info.phone}`}
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
                            >
                              <Phone className="h-3 w-3" aria-hidden="true" />
                              <span>{info.phone}</span>
                            </a>
                            <button
                              type="button"
                              onClick={(e) => void handleCopyPhone(e, t.id, info.phone)}
                              aria-label="Salin nomor telepon"
                              className="rounded p-0.5 text-text-secondary hover:bg-slate-100"
                            >
                              {copiedId === t.id ? (
                                <Check className="h-3 w-3 text-success" aria-hidden="true" />
                              ) : (
                                <Copy className="h-3 w-3" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-text-secondary">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-text-primary">{t.sourceCategory || '—'}</p>
                        <p className="text-[11px] text-text-secondary">
                          {t.cells.col_0 && t.cells.col_0 !== t.ticketNo ? t.cells.col_0 : t.batchName || ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            CX_CALL_STATUS_META[t.callStatus].badgeClass
                          }`}
                        >
                          {CX_CALL_STATUS_META[t.callStatus].label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {t.formSubmittedAt ? (
                          <div className="space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1">
                              {t.serviceType ? (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                                  {CX_SERVICE_TYPE_LABELS[t.serviceType]}
                                </span>
                              ) : null}
                              {t.conformityStatus ? (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                    CX_CONFORMITY_META[t.conformityStatus].badgeClass
                                  }`}
                                >
                                  {CX_CONFORMITY_META[t.conformityStatus].label}
                                </span>
                              ) : null}
                            </div>
                            {t.callOutcome ? (
                              <p className="text-[11px] text-text-secondary">
                                {CX_CALL_OUTCOME_LABELS[t.callOutcome]}
                              </p>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-text-secondary">Belum diisi</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-text-secondary">
                        {t.callStatus === 'callback' && t.callbackAt
                          ? `Callback: ${formatDateTime(t.callbackAt)}`
                          : t.formSubmittedAt
                            ? formatDateTime(t.formSubmittedAt)
                            : formatDateTime(t.assignedAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveTicket(t);
                          }}
                          className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          {t.formSubmittedAt ? (
                            <>
                              <ClipboardCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit Form</span>
                            </>
                          ) : (
                            <>
                              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Isi Form</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-border bg-slate-50/70 px-4 py-2 text-xs text-text-secondary">
            <span className="tabular-nums">
              {formatNumber(totalItems)} tiket • Hal {page}/{totalPages}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label="Halaman sebelumnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
                aria-label="Halaman berikutnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      <CxCallFormModal
        open={Boolean(activeTicket)}
        ticket={activeTicket}
        columns={activeTicket ? (columnsByBatch.get(activeTicket.batchId) ?? []) : []}
        canEdit={true}
        onClose={() => setActiveTicket(null)}
        onSaved={() => {
          void loadBucket();
        }}
      />
    </div>
  );
}

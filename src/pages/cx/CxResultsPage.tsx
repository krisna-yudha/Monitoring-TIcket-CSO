import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FilterX,
  Pencil,
  RefreshCw,
  Search,
} from 'lucide-react';
import { CxCallFormModal } from '../../components/cx/CxCallFormModal';
import { CxOffDutyReportModal } from '../../components/cx/CxOffDutyReportModal';
import { CxReassignModal } from '../../components/cx/CxReassignModal';
import { CxTicketDetailModal } from '../../components/cx/CxTicketDetailModal';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxAgentStatus,
  CxBatchRecord,
  CxCallStatus,
  CxConformityStatus,
  CxNsFollowupCounts,
  CxNsFollowupFilter,
  CxServiceType,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import {
  CX_CALL_OUTCOME_LABELS,
  CX_CALL_STATUS_META,
  CX_CONFORMITY_META,
  CX_SERVICE_TYPE_LABELS,
  buildCxBatchLabelMap,
  downloadBlobFile,
  formatCxUploadDateLabel,
  formatSafeCustomerName,
  getCxNsOptionBadgeMeta,
} from '../../utils/cxLabels';
import { formatDateTime, formatNumber } from '../../utils/formatters';

export function CxResultsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const canReassign = user?.role === 'team_leader' || user?.role === 'admin';

  const [batches, setBatches] = useState<CxBatchRecord[]>([]);
  const [agents, setAgents] = useState<CxAgentStatus[]>([]);

  const [batchId, setBatchId] = useState('');
  const [agentFilterId, setAgentFilterId] = useState('');
  const [serviceType, setServiceType] = useState<'' | CxServiceType>('');
  const [conformityStatus, setConformityStatus] = useState<'' | CxConformityStatus>('');
  const [callStatus, setCallStatus] = useState<'' | CxCallStatus>('');
  const [nsFollowup, setNsFollowup] = useState<'' | CxNsFollowupFilter>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [tickets, setTickets] = useState<CxTicketRecord[]>([]);
  const [nsCounts, setNsCounts] = useState<CxNsFollowupCounts | null>(null);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);

  const [selectedTicket, setSelectedTicket] = useState<CxTicketRecord | null>(null);
  const [detailTicket, setDetailTicket] = useState<CxTicketRecord | null>(null);
  const [reassignTarget, setReassignTarget] = useState<CxTicketRecord | null>(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const loadMeta = useCallback(async () => {
    try {
      const [bRes, aRes] = await Promise.all([
        apiClient.cxListBatches(),
        apiClient.cxGetAgents(),
      ]);
      setBatches(bRes.batches);
      setAgents(aRes.agents);
    } catch {
      // ignore
    }
  }, []);

  const loadResults = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.cxQueryTickets({
        scope: 'results',
        batchId: batchId || undefined,
        assignedToUserId: agentFilterId || undefined,
        serviceType: serviceType || undefined,
        conformityStatus: conformityStatus || undefined,
        callStatus: callStatus || undefined,
        nsFollowup: nsFollowup || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        q: search || undefined,
        page,
        pageSize: 20,
      });
      setTickets(res.items);
      setTotalItems(res.totalItems);
      setTotalPages(res.totalPages);
      setNsCounts(res.nsCounts ?? null);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal memuat hasil pengisian CX.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [
    batchId,
    agentFilterId,
    serviceType,
    conformityStatus,
    callStatus,
    nsFollowup,
    dateFrom,
    dateTo,
    search,
    page,
    showToast,
  ]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadResults();
  }, [loadResults]);

  const columnsByBatch = new Map<string, SpreadsheetColumn[]>(
    batches.map((b) => [b.id, b.columns]),
  );
  const batchLabelMap = useMemo(() => buildCxBatchLabelMap(batches), [batches]);

  const resolvedNsCounts = useMemo<CxNsFollowupCounts>(() => {
    if (nsCounts) return nsCounts;
    let outboundCall = 0;
    let waMyIcon = 0;
    let perluNs = 0;
    let tidakPerlu = 0;
    let belumDiisi = 0;
    for (const t of tickets) {
      const list = t.formAnswers?.tindakLanjutNs ?? [];
      const hasOutbound = list.some((v) => /outbound\s*call/i.test(v));
      const hasWa = list.some((v) => /wa\s*-?\s*tindak\s*lanjut/i.test(v));
      const hasNone = list.some((v) => /tidak\s+perlu/i.test(v));
      if (hasOutbound) outboundCall += 1;
      if (hasWa) waMyIcon += 1;
      if (hasOutbound || hasWa) perluNs += 1;
      else if (hasNone) tidakPerlu += 1;
      else belumDiisi += 1;
    }
    return {
      total: tickets.length,
      outboundCall,
      waMyIcon,
      perluNs,
      tidakPerlu,
      belumDiisi,
    };
  }, [nsCounts, tickets]);

  const hasActiveFilters = Boolean(
    batchId ||
      agentFilterId ||
      serviceType ||
      conformityStatus ||
      callStatus ||
      nsFollowup ||
      dateFrom ||
      dateTo ||
      search,
  );

  const handleResetFilters = () => {
    setBatchId('');
    setAgentFilterId('');
    setServiceType('');
    setConformityStatus('');
    setCallStatus('');
    setNsFollowup('');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setPage(1);
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    try {
      const blob = await apiClient.cxExportResults(format, {
        batchId: batchId || undefined,
        assignedToUserId: agentFilterId || undefined,
        serviceType: serviceType || undefined,
        conformityStatus: conformityStatus || undefined,
        callStatus: callStatus || undefined,
        nsFollowup: nsFollowup || undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        q: search || undefined,
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const categorySuffix =
        serviceType === 'keluhan'
          ? '-gangguan'
          : serviceType === 'new_activation'
            ? '-aktivasi'
            : '';
      downloadBlobFile(blob, `hasil-cx${categorySuffix}-${stamp}.${format}`);
      showToast({
        title: `Ekspor .${format} selesai`,
        description:
          format === 'xlsx' && !serviceType
            ? 'Sheet Survei Gangguan & Survei Aktivasi dipisah sesuai form masing-masing.'
            : undefined,
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal mengekspor laporan.';
      showToast({ title: 'Ekspor gagal', description: msg, tone: 'error' });
    } finally {
      setExporting(null);
    }
  };

  const canEditTicket = (ticket: CxTicketRecord) =>
    user?.role === 'admin' ||
    user?.role === 'team_leader' ||
    ticket.assignedToUserId === user?.id;

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-3.5 shadow-xs space-y-2.5">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
          <div className="relative xl:col-span-2">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Cari hasil pengisian"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari tiket, customer, agent, catatan..."
              className="h-9 w-full rounded-lg border border-border bg-white py-1.5 pr-3 pl-8 text-xs"
            />
          </div>

          <select
            aria-label="Filter batch"
            value={batchId}
            onChange={(e) => {
              setBatchId(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Tanggal</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {batchLabelMap.get(b.id) ?? formatCxUploadDateLabel(b.createdAt)}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Agent CX"
            value={agentFilterId}
            onChange={(e) => {
              setAgentFilterId(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Agent CX</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter jenis layanan"
            value={serviceType}
            onChange={(e) => {
              setServiceType(e.target.value as '' | CxServiceType);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Layanan</option>
            <option value="keluhan">Keluhan</option>
            <option value="new_activation">New Activation</option>
          </select>

          <select
            aria-label="Filter kesesuaian"
            value={conformityStatus}
            onChange={(e) => {
              setConformityStatus(e.target.value as '' | CxConformityStatus);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Kesesuaian</option>
            <option value="sesuai">Sesuai</option>
            <option value="tidak_sesuai">Tidak Sesuai</option>
            <option value="belum_terkonfirmasi">Belum Terkonfirmasi</option>
          </select>

          <select
            aria-label="Filter status antrean"
            value={callStatus}
            onChange={(e) => {
              setCallStatus(e.target.value as '' | CxCallStatus);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Status</option>
            <option value="completed">Selesai</option>
            <option value="callback">Callback</option>
            <option value="disconnected">Tidak Terhubung</option>
          </select>

          <select
            aria-label="Filter Tindak Lanjut NS"
            value={nsFollowup}
            onChange={(e) => {
              setNsFollowup(e.target.value as '' | CxNsFollowupFilter);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Tindak Lanjut NS</option>
            <option value="perlu_ns">Perlu tindak lanjut NS (Semua)</option>
            <option value="outbound_call">Perlu NS (Outbound call)</option>
            <option value="wa_myicon">Perlu NS (WA- Tindak lanjut MyICON+)</option>
            <option value="tidak_perlu">Tidak perlu tindak lanjut NS</option>
            <option value="none">Belum Terisi NS</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-medium text-text-secondary">Tanggal:</span>
            <input
              type="date"
              aria-label="Tanggal mulai"
              title="Tanggal mulai"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="h-8.5 rounded-lg border border-border bg-white px-2 text-xs"
            />
            <span className="text-text-secondary">s.d.</span>
            <input
              type="date"
              aria-label="Tanggal akhir"
              title="Tanggal akhir"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-8.5 rounded-lg border border-border bg-white px-2 text-xs"
            />
            {hasActiveFilters ? (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-secondary hover:bg-slate-50 hover:text-text-primary"
              >
                <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-primary hover:bg-primary/10"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Template Off-Duty</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport('xlsx')}
              disabled={exporting !== null}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-primary hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              <span>{exporting === 'xlsx' ? 'Ekspor…' : 'Ekspor .xlsx'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport('csv')}
              disabled={exporting !== null}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-primary hover:bg-slate-50 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>{exporting === 'csv' ? 'Ekspor…' : 'Ekspor .csv'}</span>
            </button>
            <button
              type="button"
              onClick={() => void loadResults()}
              disabled={loading}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </section>

      {/* Rekap Hasil Pilihan Tindak Lanjut Negative Solver (NS) */}
      <section
        aria-label="Rekap hasil Tindak Lanjut Negative Solver"
        className="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
      >
        {(
          [
            {
              key: '' as const,
              label: 'Semua Hasil Survei',
              count: resolvedNsCounts.total,
              active: nsFollowup === '',
              baseClass: 'border-border bg-white hover:bg-slate-50',
              activeClass: 'border-primary bg-primary/5 ring-1 ring-primary/25',
              countClass: 'text-text-primary',
            },
            {
              key: 'outbound_call' as const,
              label: 'Perlu tindak lanjut NS (Outbound call)',
              count: resolvedNsCounts.outboundCall,
              active: nsFollowup === 'outbound_call',
              baseClass: 'border-amber-200 bg-amber-50/50 hover:bg-amber-50',
              activeClass: 'border-amber-400 bg-amber-50 ring-1 ring-amber-300',
              countClass: 'text-amber-800',
            },
            {
              key: 'wa_myicon' as const,
              label: 'Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)',
              count: resolvedNsCounts.waMyIcon,
              active: nsFollowup === 'wa_myicon',
              baseClass: 'border-blue-200 bg-blue-50/50 hover:bg-blue-50',
              activeClass: 'border-primary bg-blue-50 ring-1 ring-primary/30',
              countClass: 'text-blue-800',
            },
            {
              key: 'tidak_perlu' as const,
              label: 'Tidak perlu tindak lanjut NS',
              count: resolvedNsCounts.tidakPerlu,
              active: nsFollowup === 'tidak_perlu',
              baseClass: 'border-emerald-200 bg-emerald-50/40 hover:bg-emerald-50/70',
              activeClass: 'border-emerald-400 bg-emerald-50 ring-1 ring-emerald-300',
              countClass: 'text-emerald-800',
            },
          ]
        ).map((card) => (
          <button
            key={card.label}
            type="button"
            aria-pressed={card.active}
            onClick={() => {
              setNsFollowup((prev) =>
                card.key === '' ? '' : prev === card.key ? '' : card.key,
              );
              setPage(1);
            }}
            className={`rounded-xl border px-3.5 py-2.5 text-left transition-all ${
              card.active ? card.activeClass : card.baseClass
            }`}
          >
            <p className="text-[11px] font-medium leading-snug text-text-secondary">
              {card.label}
            </p>
            <p className={`mt-1 text-lg font-bold tabular-nums ${card.countClass}`}>
              {formatNumber(card.count)}
            </p>
          </button>
        ))}
      </section>

      {loading && tickets.length === 0 ? (
        <div className="rounded-xl border border-border bg-white p-8 text-center text-xs text-text-secondary">
          Memuat hasil pengisian…
        </div>
      ) : tickets.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="Belum ada hasil pengisian"
          description="Form call yang sudah diisi di Bucket akan tampil di sini."
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Tiket &amp; Customer</th>
                  <th className="px-3 py-2.5">Agent CX &amp; SBU</th>
                  <th className="px-3 py-2.5">Layanan</th>
                  <th className="px-3 py-2.5">Panggilan</th>
                  <th className="px-3 py-2.5">Hasil Survei / Kesesuaian</th>
                  <th className="px-3 py-2.5">Temuan / Catatan</th>
                  <th className="px-3 py-2.5">Tindak Lanjut NS</th>
                  <th className="px-3 py-2.5">Waktu</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tickets.map((t) => {
                  const editable = canEditTicket(t);
                  const ans = t.formAnswers;
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setDetailTicket(t)}
                      className="cursor-pointer hover:bg-primary/4"
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-mono font-semibold text-primary">
                          {t.ticketNo || `#${t.rowNumber}`}
                        </p>
                        <p className="font-medium text-text-primary">
                          {formatSafeCustomerName(t) || '—'}
                        </p>
                        <p className="font-mono text-[11px] text-text-secondary">
                          {ans?.noTelepon || t.customerPhone || ''}
                        </p>
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-text-primary">
                          {t.assignedToName || '—'}
                        </p>
                        {ans?.sbu ? (
                          <p className="text-[11px] font-medium text-slate-600">{ans.sbu}</p>
                        ) : null}
                        <p className="text-[11px] text-text-secondary">
                          {batchLabelMap.get(t.batchId) || formatCxUploadDateLabel(t.createdAt)}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {t.serviceType ? (
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                            {CX_SERVICE_TYPE_LABELS[t.serviceType]}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-1">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              CX_CALL_STATUS_META[t.callStatus].badgeClass
                            }`}
                          >
                            {CX_CALL_STATUS_META[t.callStatus].label}
                          </span>
                          {t.callOutcome ? (
                            <p className="text-[11px] text-text-secondary">
                              {CX_CALL_OUTCOME_LABELS[t.callOutcome]}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="space-y-1">
                          {t.conformityStatus ? (
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                CX_CONFORMITY_META[t.conformityStatus].badgeClass
                              }`}
                            >
                              {CX_CONFORMITY_META[t.conformityStatus].label}
                            </span>
                          ) : (
                            '—'
                          )}
                          {ans?.layananBisaDigunakan || ans?.kondisiInternet ? (
                            <p className="text-[11px] font-medium text-text-primary">
                              {ans?.layananBisaDigunakan ?? ans?.kondisiInternet}
                              {ans?.realisasiPemasangan ? ` • ${ans.realisasiPemasangan}` : ''}
                            </p>
                          ) : null}
                          {ans?.statusKelengkapan ||
                          ans?.statusHubungkanAkun ||
                          ans?.csatScore !== undefined ? (
                            <p className="text-[11px] text-text-secondary">
                              {[
                                ans?.statusKelengkapan ? `Survei: ${ans.statusKelengkapan}` : '',
                                ans?.csatScore !== undefined ? `CSAT ${ans.csatScore}` : '',
                                ans?.npsScore !== undefined ? `NPS ${ans.npsScore}` : '',
                                ans?.statusHubungkanAkun
                                  ? `MyICON+: ${ans.statusHubungkanAkun}`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' • ')}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td className="max-w-72 px-3 py-2.5">
                        {t.discrepancyReason ? (
                          <p className="font-medium text-danger">{t.discrepancyReason}</p>
                        ) : null}
                        {t.agentNotes ? (
                          <p className="line-clamp-2 text-[11px] text-text-primary">
                            {t.agentNotes}
                          </p>
                        ) : null}
                        {t.callStatus === 'callback' && t.callbackAt ? (
                          <p className="text-[11px] font-medium text-amber-700">
                            Jadwal: {formatDateTime(t.callbackAt)}
                          </p>
                        ) : null}
                        {ans?.waktuDihubungi ? (
                          <p className="text-[11px] text-amber-700">
                            Hubungi lagi: {ans.waktuDihubungi}
                          </p>
                        ) : null}
                        {ans?.kontakAlternatif ? (
                          <p className="text-[11px] text-slate-600">
                            Kontak lain: {ans.kontakAlternatif}
                          </p>
                        ) : null}
                        {!t.discrepancyReason &&
                        !t.agentNotes &&
                        !(t.callStatus === 'callback' && t.callbackAt) &&
                        !ans?.waktuDihubungi &&
                        !ans?.kontakAlternatif ? (
                          <span className="text-slate-300">—</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5">
                        {ans?.tindakLanjutNs?.length ? (
                          <div className="flex flex-col items-start gap-1">
                            {ans.tindakLanjutNs.map((nsOpt) => {
                              const meta = getCxNsOptionBadgeMeta(nsOpt);
                              return (
                                <span
                                  key={nsOpt}
                                  title={meta.label}
                                  className={`inline-flex rounded-full border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                                >
                                  {meta.label}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-text-secondary whitespace-nowrap">
                        {formatDateTime(t.formUpdatedAt || t.formSubmittedAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (editable) {
                                setSelectedTicket(t);
                              } else {
                                setDetailTicket(t);
                              }
                            }}
                            title={editable ? 'Edit hasil form' : 'Lihat detail & hasil survei'}
                            className="inline-flex h-8 min-w-18 items-center justify-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
                          >
                            {editable ? (
                              <>
                                <Pencil className="h-3 w-3 text-primary" aria-hidden="true" />
                                <span>Edit</span>
                              </>
                            ) : (
                              <>
                                <Eye className="h-3 w-3 text-text-secondary" aria-hidden="true" />
                                <span>Detail</span>
                              </>
                            )}
                          </button>
                          {canReassign ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setReassignTarget(t);
                              }}
                              title="Reassign ke Agent CX lain"
                              aria-label="Reassign tiket"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-border bg-slate-50/70 px-4 py-2 text-xs text-text-secondary">
            <span className="tabular-nums">
              {formatNumber(totalItems)} hasil • Hal {page}/{totalPages}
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

      <CxTicketDetailModal
        open={Boolean(detailTicket)}
        ticket={detailTicket}
        columns={detailTicket ? (columnsByBatch.get(detailTicket.batchId) ?? []) : []}
        showSubmittedSummary={true}
        onClose={() => setDetailTicket(null)}
      />

      <CxCallFormModal
        open={Boolean(selectedTicket)}
        ticket={selectedTicket}
        columns={selectedTicket ? (columnsByBatch.get(selectedTicket.batchId) ?? []) : []}
        canEdit={selectedTicket ? canEditTicket(selectedTicket) : false}
        onClose={() => setSelectedTicket(null)}
        onSaved={() => {
          void loadResults();
        }}
      />

      <CxReassignModal
        open={Boolean(reassignTarget)}
        ticket={reassignTarget}
        agents={agents}
        onClose={() => setReassignTarget(null)}
        onReassigned={() => {
          void loadMeta();
          void loadResults();
        }}
      />

      <CxOffDutyReportModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        initialBatchId={batchId}
        initialReportDate={dateTo || undefined}
      />
    </div>
  );
}

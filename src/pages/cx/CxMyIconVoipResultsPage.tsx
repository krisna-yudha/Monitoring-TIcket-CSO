import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  Pencil,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { CxMyIconVoipDetailModal } from '../../components/cx/CxMyIconVoipDetailModal';
import { CxMyIconVoipModal } from '../../components/cx/CxMyIconVoipModal';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ApiClientError, apiClient } from '../../services/api/apiClient';
import type {
  CxAgentStatus,
  CxCallStatus,
  CxMyIconVoipSatisfactionStatus,
  CxMyIconVoipSurveyRecord,
  CxMyIconVoipSurveyStats,
} from '../../types/spreadsheet';
import { formatCallbackInputDisplay } from '../../utils/cxCallbackSchedule';
import { CX_CALL_OUTCOME_LABELS, CX_CALL_STATUS_META } from '../../utils/cxLabels';

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function CxMyIconVoipResultsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const canSupervise = user?.role === 'team_leader' || user?.role === 'admin';

  const [surveys, setSurveys] = useState<CxMyIconVoipSurveyRecord[]>([]);
  const [stats, setStats] = useState<CxMyIconVoipSurveyStats | null>(null);
  const [agents, setAgents] = useState<CxAgentStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState<'xlsx' | 'csv' | null>(null);

  const [agentFilter, setAgentFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<CxCallStatus | 'all'>('all');
  const [myIconFilter, setMyIconFilter] = useState<CxMyIconVoipSatisfactionStatus | 'none' | 'all'>(
    'all',
  );
  const [voipFilter, setVoipFilter] = useState<CxMyIconVoipSatisfactionStatus | 'none' | 'all'>(
    'all',
  );
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [detailSurvey, setDetailSurvey] = useState<CxMyIconVoipSurveyRecord | null>(null);
  const [editSurvey, setEditSurvey] = useState<CxMyIconVoipSurveyRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CxMyIconVoipSurveyRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    void apiClient
      .cxGetAgents()
      .then((res) => setAgents(res.agents))
      .catch(() => {});
  }, []);

  const loadSurveys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.cxListMyIconVoipSurveys({
        agentUserId: canSupervise ? agentFilter || undefined : undefined,
        assignedTo: !canSupervise ? 'me' : undefined,
        callStatus: statusFilter === 'all' ? undefined : statusFilter,
        myIconSatisfaction: myIconFilter === 'all' ? undefined : myIconFilter,
        voipSatisfaction: voipFilter === 'all' ? undefined : voipFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        q: search || undefined,
        page,
        pageSize: 20,
      });
      setSurveys(res.items);
      setStats(res.stats);
      setTotalPages(res.totalPages);
      setTotalItems(res.totalItems);
      if (res.page < page) {
        setPage(res.page);
      }
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat jawaban Rating MyICON+ dan VoIP.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [
    canSupervise,
    agentFilter,
    statusFilter,
    myIconFilter,
    voipFilter,
    dateFrom,
    dateTo,
    search,
    page,
    showToast,
  ]);

  useEffect(() => {
    void loadSurveys();
  }, [loadSurveys]);

  const handleExport = async (format: 'xlsx' | 'csv') => {
    setExporting(format);
    try {
      const blob = await apiClient.cxExportMyIconVoipSurveys(format, {
        agentUserId: canSupervise ? agentFilter || undefined : undefined,
        assignedTo: !canSupervise ? 'me' : undefined,
        callStatus: statusFilter === 'all' ? undefined : statusFilter,
        myIconSatisfaction: myIconFilter === 'all' ? undefined : myIconFilter,
        voipSatisfaction: voipFilter === 'all' ? undefined : voipFilter,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        q: search || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rating-myicon-voip-${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast({
        title: `Ekspor ${format.toUpperCase()} berhasil`,
        description: 'Laporan jawaban Call Ratting MyICON+ dan VoIP berhasil diunduh.',
        tone: 'success',
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal mengekspor data survei.';
      showToast({ title: 'Gagal Ekspor', description: msg, tone: 'error' });
    } finally {
      setExporting(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await apiClient.cxDeleteMyIconVoipSurvey(deleteTarget.id);
      showToast({
        title: 'Data rating dihapus',
        description: `${deleteTarget.customerName} (${deleteTarget.idPermohonan})`,
        tone: 'success',
      });
      setDeleteTarget(null);
      await loadSurveys();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menghapus data survei.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Export */}
      <section className="rounded-xl border border-border bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-text-primary">
                Jawaban Rating MyICON+ &amp; VoIP
              </h2>
              <p className="text-xs text-text-secondary">
                Pantau, filter, dan tarik ekspor hasil pengisian Call Ratting MyICON+ dan VoIP dari tim Agent CX.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExport('xlsx')}
              disabled={exporting !== null}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{exporting === 'xlsx' ? 'Mengunduh…' : 'Export Excel (.xlsx)'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExport('csv')}
              disabled={exporting !== null}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-primary hover:bg-slate-50 disabled:opacity-60"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{exporting === 'csv' ? 'Mengunduh…' : 'Export CSV'}</span>
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-border bg-slate-50/70 px-3 py-2">
            <p className="text-[11px] font-medium text-text-secondary">Total Survei</p>
            <p className="mt-0.5 text-lg font-bold text-text-primary tabular-nums">
              {stats?.total ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2">
            <p className="text-[11px] font-medium text-blue-700">Call Terhubung</p>
            <p className="mt-0.5 text-lg font-bold text-blue-800 tabular-nums">
              {stats?.connected ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
            <p className="text-[11px] font-medium text-emerald-700">Puas MyICON+</p>
            <p className="mt-0.5 text-lg font-bold text-emerald-800 tabular-nums">
              {stats?.puasMyIcon ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2">
            <p className="text-[11px] font-medium text-amber-700">Tidak Puas MyICON+</p>
            <p className="mt-0.5 text-lg font-bold text-amber-800 tabular-nums">
              {stats?.tidakPuasMyIcon ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-slate-50/70 px-3 py-2">
            <p className="text-[11px] font-medium text-text-secondary">Pengguna VoIP</p>
            <p className="mt-0.5 text-lg font-bold text-text-primary tabular-nums">
              {stats?.voipUsed ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2">
            <p className="text-[11px] font-medium text-indigo-700">Puas / Tdk VoIP</p>
            <p className="mt-0.5 text-lg font-bold text-indigo-900 tabular-nums">
              {stats?.voipPuas ?? 0} / {stats?.voipTidakPuas ?? 0}
            </p>
          </div>
        </div>
      </section>

      {/* Filters */}
      <section className="rounded-xl border border-border bg-white p-4 shadow-xs">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label htmlFor="mv-res-search" className="mb-1 block text-[11px] font-medium text-text-secondary">
              Cari
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="mv-res-search"
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Nama, ID, SBU, catatan..."
                className="h-9 w-full rounded-lg border border-border bg-white pr-2.5 pl-8 text-xs focus:border-primary focus:outline-hidden"
              />
            </div>
          </div>

          {canSupervise ? (
            <div>
              <label htmlFor="mv-res-agent" className="mb-1 block text-[11px] font-medium text-text-secondary">
                Agent CX
              </label>
              <select
                id="mv-res-agent"
                value={agentFilter}
                onChange={(e) => {
                  setAgentFilter(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs focus:border-primary focus:outline-hidden"
              >
                <option value="">Semua Agent CX</option>
                {agents.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label htmlFor="mv-res-status" className="mb-1 block text-[11px] font-medium text-text-secondary">
              Status Call
            </label>
            <select
              id="mv-res-status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as CxCallStatus | 'all');
                setPage(1);
              }}
              className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs focus:border-primary focus:outline-hidden"
            >
              <option value="all">Semua Status</option>
              <option value="completed">Selesai</option>
              <option value="callback">Callback</option>
              <option value="disconnected">Tidak Terhubung</option>
            </select>
          </div>

          <div>
            <label htmlFor="mv-res-myicon" className="mb-1 block text-[11px] font-medium text-text-secondary">
              Kepuasan MyICON+
            </label>
            <select
              id="mv-res-myicon"
              value={myIconFilter}
              onChange={(e) => {
                setMyIconFilter(e.target.value as CxMyIconVoipSatisfactionStatus | 'none' | 'all');
                setPage(1);
              }}
              className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs focus:border-primary focus:outline-hidden"
            >
              <option value="all">Semua</option>
              <option value="puas">Puas MyICON+</option>
              <option value="tidak_puas">Tidak Puas MyICON+</option>
              <option value="none">Belum Terisi</option>
            </select>
          </div>

          <div>
            <label htmlFor="mv-res-voip" className="mb-1 block text-[11px] font-medium text-text-secondary">
              Kepuasan VoIP
            </label>
            <select
              id="mv-res-voip"
              value={voipFilter}
              onChange={(e) => {
                setVoipFilter(e.target.value as CxMyIconVoipSatisfactionStatus | 'none' | 'all');
                setPage(1);
              }}
              className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs focus:border-primary focus:outline-hidden"
            >
              <option value="all">Semua</option>
              <option value="puas">Puas Suara VoIP</option>
              <option value="tidak_puas">Tidak Puas VoIP</option>
              <option value="none">Tidak Menilai VoIP</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label htmlFor="mv-res-from" className="mb-1 block text-[11px] font-medium text-text-secondary">
                Dari
              </label>
              <input
                id="mv-res-from"
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-border bg-white px-2 text-xs focus:border-primary focus:outline-hidden"
              />
            </div>
            <div>
              <label htmlFor="mv-res-to" className="mb-1 block text-[11px] font-medium text-text-secondary">
                Sampai
              </label>
              <input
                id="mv-res-to"
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setPage(1);
                }}
                className="h-9 w-full rounded-lg border border-border bg-white px-2 text-xs focus:border-primary focus:outline-hidden"
              />
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex justify-end">
          <button
            type="button"
            onClick={() => void loadSurveys()}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh Data</span>
          </button>
        </div>
      </section>

      {/* Results Table */}
      {surveys.length === 0 && !loading ? (
        <EmptyState
          title="Belum Ada Jawaban Rating MyICON+ dan VoIP"
          description="Jawaban survei yang diinput Agent CX melalui menu Call Ratting Myicon+ dan Voip akan muncul di sini."
          icon={Smartphone}
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-235 border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-slate-50 text-[11px] font-semibold text-text-secondary uppercase">
                  <th className="px-3 py-2.5">Waktu</th>
                  <th className="px-3 py-2.5">Agent CX</th>
                  <th className="px-3 py-2.5">Pelanggan &amp; ID</th>
                  <th className="px-3 py-2.5">SBU</th>
                  <th className="px-3 py-2.5">Status Call</th>
                  <th className="px-3 py-2.5">MyICON+ &amp; VoIP</th>
                  <th className="px-3 py-2.5">Keterangan &amp; Advance Solver</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {surveys.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 align-top whitespace-nowrap text-[11px] text-text-secondary">
                      {formatShortDate(s.formUpdatedAt || s.formSubmittedAt)}
                    </td>
                    <td className="px-3 py-2.5 align-top font-medium text-text-primary">
                      {s.agentName || '-'}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <p className="font-semibold text-text-primary">{s.customerName}</p>
                      <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                        {s.customerPhone} • {s.idPelanggan}
                      </p>
                      <p className="font-mono text-[11px] text-blue-700">{s.idPermohonan}</p>
                    </td>
                    <td className="px-3 py-2.5 align-top text-text-primary">{s.sbu}</td>
                    <td className="px-3 py-2.5 align-top">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          CX_CALL_STATUS_META[s.callStatus].badgeClass
                        }`}
                      >
                        {CX_CALL_STATUS_META[s.callStatus].label}
                      </span>
                      {s.callOutcome && s.callOutcome !== 'tersambung' ? (
                        <p className="mt-1 text-[11px] text-text-secondary">
                          {CX_CALL_OUTCOME_LABELS[s.callOutcome]}
                        </p>
                      ) : null}
                      {s.callbackAt ? (
                        <p className="mt-0.5 text-[11px] text-amber-700">
                          {formatCallbackInputDisplay(s.callbackAt)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 align-top space-y-1">
                      <div>
                        {s.myIconSatisfaction === 'puas' ? (
                          <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                            MyICON+: Puas
                          </span>
                        ) : s.myIconSatisfaction === 'tidak_puas' ? (
                          <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                            MyICON+: Tidak Puas
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-400">MyICON+: -</span>
                        )}
                      </div>
                      <div>
                        {s.usedVoip === 'tidak' ? (
                          <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                            VoIP: Belum Pakai
                          </span>
                        ) : s.voipSatisfaction === 'puas' ? (
                          <span className="inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
                            VoIP: Puas Suara
                          </span>
                        ) : s.voipSatisfaction === 'tidak_puas' ? (
                          <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
                            VoIP: Tidak Puas
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <p className="line-clamp-2 max-w-xs text-text-primary">
                        {s.agentNotes || '-'}
                      </p>
                      {s.formAnswers?.tindakLanjutAdvanceSolver?.length ? (
                        <p className="mt-0.5 text-[11px] text-text-secondary">
                          {s.formAnswers.tindakLanjutAdvanceSolver.join('; ')}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-right align-top">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDetailSurvey(s)}
                          aria-label={`Detail ${s.customerName}`}
                          className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-white px-2 text-[11px] font-medium text-text-primary hover:bg-slate-50"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Detail</span>
                        </button>
                        {canSupervise ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditSurvey(s)}
                              aria-label={`Edit ${s.customerName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-primary/30 bg-primary/5 text-blue-700 hover:bg-primary/10"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(s)}
                              aria-label={`Hapus ${s.customerName}`}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-red-200 bg-white text-danger hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-slate-50/70 px-4 py-2.5 text-xs text-text-secondary">
            <span>
              Menampilkan {surveys.length} dari {totalItems} jawaban (Hal {page}/{totalPages})
            </span>
            <div className="flex items-center gap-1.5">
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

      <CxMyIconVoipDetailModal
        open={Boolean(detailSurvey)}
        survey={detailSurvey}
        onClose={() => setDetailSurvey(null)}
      />

      <CxMyIconVoipModal
        open={Boolean(editSurvey)}
        survey={editSurvey}
        initialBranch={
          editSurvey?.callOutcome && editSurvey.callOutcome !== 'tersambung'
            ? 'disconnected'
            : 'connected'
        }
        canEdit={canSupervise}
        onClose={() => setEditSurvey(null)}
        onSaved={() => {
          void loadSurveys();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Jawaban Rating MyICON+ & VoIP?"
        description={
          deleteTarget
            ? `Data "${deleteTarget.customerName} (${deleteTarget.idPermohonan})" akan dihapus permanen.`
            : ''
        }
        confirmLabel={deleting ? 'Menghapus…' : 'Hapus'}
        tone="danger"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
      />
    </div>
  );
}

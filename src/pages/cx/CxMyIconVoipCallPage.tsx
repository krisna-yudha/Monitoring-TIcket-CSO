import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Search,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { CxMyIconVoipDetailModal } from '../../components/cx/CxMyIconVoipDetailModal';
import {
  CxMyIconVoipModal,
  type MyIconVoipCallBranch,
} from '../../components/cx/CxMyIconVoipModal';
import { useToast } from '../../context/ToastContext';
import { ApiClientError, apiClient } from '../../services/api/apiClient';
import type {
  CxCallStatus,
  CxMyIconVoipSurveyRecord,
  CxMyIconVoipSurveyStats,
} from '../../types/spreadsheet';
import { formatCallbackInputDisplay } from '../../utils/cxCallbackSchedule';
import { CX_CALL_STATUS_META } from '../../utils/cxLabels';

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

function renderMyIconBadge(val: CxMyIconVoipSurveyRecord['myIconSatisfaction']) {
  if (val === 'puas') {
    return (
      <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
        Puas MyICON+
      </span>
    );
  }
  if (val === 'tidak_puas') {
    return (
      <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        Tidak Puas
      </span>
    );
  }
  return <span className="text-[11px] text-slate-400">-</span>;
}

function renderVoipBadge(survey: CxMyIconVoipSurveyRecord) {
  if (survey.usedVoip === 'tidak') {
    return (
      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
        Belum Pakai VoIP
      </span>
    );
  }
  if (survey.voipSatisfaction === 'puas') {
    return (
      <span className="inline-flex rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-800">
        VoIP Puas
      </span>
    );
  }
  if (survey.voipSatisfaction === 'tidak_puas') {
    return (
      <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
        VoIP Tidak Puas
      </span>
    );
  }
  return <span className="text-[11px] text-slate-400">-</span>;
}

export function CxMyIconVoipCallPage() {
  const { showToast } = useToast();

  const [surveys, setSurveys] = useState<CxMyIconVoipSurveyRecord[]>([]);
  const [stats, setStats] = useState<CxMyIconVoipSurveyStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<CxCallStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState<{ ids: string[]; label: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const [detailSurvey, setDetailSurvey] = useState<CxMyIconVoipSurveyRecord | null>(null);
  const [modalState, setModalState] = useState<{
    open: boolean;
    survey: CxMyIconVoipSurveyRecord | null;
    branch: MyIconVoipCallBranch;
  }>({ open: false, survey: null, branch: 'connected' });

  const loadSurveys = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.cxListMyIconVoipSurveys({
        assignedTo: 'me',
        callStatus: statusFilter === 'all' ? undefined : statusFilter,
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
      setSelectedIds((prev) => prev.filter((id) => res.items.some((item) => item.id === id)));
      if (res.page < page) {
        setPage(res.page);
      }
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Gagal memuat data Call Ratting MyICON+ dan VoIP.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter, dateFrom, dateTo, search, page, showToast]);

  useEffect(() => {
    void loadSurveys();
  }, [loadSurveys]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const allVisibleSelected =
    surveys.length > 0 && surveys.every((item) => selectedIds.includes(item.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      setSelectedIds((prev) => prev.filter((id) => !surveys.some((item) => item.id === id)));
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const s of surveys) next.add(s.id);
      return Array.from(next);
    });
  };

  const handleConfirmDelete = async () => {
    if (!deleteConfirm || deleting) return;
    setDeleting(true);
    try {
      const res =
        deleteConfirm.ids.length === 1
          ? await apiClient.cxDeleteMyIconVoipSurvey(deleteConfirm.ids[0]!)
          : await apiClient.cxBulkDeleteMyIconVoipSurveys(deleteConfirm.ids);
      showToast({
        title: `${res.deletedCount} data rating dihapus`,
        tone: 'success',
      });
      setSelectedIds((prev) => prev.filter((id) => !res.deletedIds.includes(id)));
      setDeleteConfirm(null);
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
      {/* Header & Quick Call Actions */}
      <section className="rounded-xl border border-border bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Smartphone className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-base font-bold text-text-primary">
                Call Ratting Myicon+ dan Voip
              </h2>
              <p className="text-xs text-text-secondary">
                Input dan isi survei kepuasan aplikasi MyICON+ serta fitur suara VoIP tanpa perlu upload dataset terlebih dahulu.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setModalState({ open: true, survey: null, branch: 'connected' })}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-blue-700"
            >
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              <span>+ Call Terhubung</span>
            </button>
            <button
              type="button"
              onClick={() => setModalState({ open: true, survey: null, branch: 'disconnected' })}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 transition-colors hover:bg-amber-100"
            >
              <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>+ Tidak Terhubung</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <div className="rounded-lg border border-border bg-slate-50/70 px-3 py-2">
            <p className="text-[11px] font-medium text-text-secondary">Total Input</p>
            <p className="mt-0.5 text-lg font-bold text-text-primary tabular-nums">
              {stats?.total ?? 0}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-blue-50/60 px-3 py-2">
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
          <div className="rounded-lg border border-border bg-indigo-50/60 px-3 py-2">
            <p className="text-[11px] font-medium text-indigo-700">Puas / Tdk VoIP</p>
            <p className="mt-0.5 text-lg font-bold text-indigo-900 tabular-nums">
              {stats?.voipPuas ?? 0} / {stats?.voipTidakPuas ?? 0}
            </p>
          </div>
        </div>
      </section>

      {/* Filters & Toolbar */}
      <section className="rounded-xl border border-border bg-white p-4 shadow-xs">
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['all', `Semua (${stats?.total ?? 0})`],
                ['completed', `Selesai (${stats?.completed ?? 0})`],
                ['callback', `Callback (${stats?.callback ?? 0})`],
                ['disconnected', `Tidak Terhubung (${stats?.disconnected ?? 0})`],
              ] as Array<[CxCallStatus | 'all', string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  setStatusFilter(val);
                  setPage(1);
                }}
                className={`inline-flex h-9 items-center rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  statusFilter === val
                    ? 'border-primary bg-primary text-white'
                    : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative min-w-48 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama, ID Pelanggan, ID Permohonan, SBU..."
              aria-label="Cari data Call Ratting MyICON+ dan VoIP"
              className="h-9 w-full rounded-lg border border-border bg-white pr-3 pl-8 text-xs focus:border-primary focus:outline-hidden"
            />
          </div>

          <div>
            <label htmlFor="mv-agent-from" className="mb-1 block text-[11px] font-medium text-text-secondary">
              Dari
            </label>
            <input
              id="mv-agent-from"
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs focus:border-primary focus:outline-hidden"
            />
          </div>
          <div>
            <label htmlFor="mv-agent-to" className="mb-1 block text-[11px] font-medium text-text-secondary">
              Sampai
            </label>
            <input
              id="mv-agent-to"
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs focus:border-primary focus:outline-hidden"
            />
          </div>

          {selectedIds.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                setDeleteConfirm({
                  ids: selectedIds,
                  label: `${selectedIds.length} data terpilih`,
                })
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-semibold text-danger hover:bg-red-100"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hapus ({selectedIds.length})</span>
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => void loadSurveys()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </section>

      {/* Table */}
      {surveys.length === 0 && !loading ? (
        <EmptyState
          title="Belum Ada Pengisian Call Ratting MyICON+ dan VoIP"
          description='Klik "+ Call Terhubung" atau "+ Tidak Terhubung" untuk mulai mengisi form survei kepuasan MyICON+ dan VoIP.'
          icon={Smartphone}
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-220 border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-slate-50 text-[11px] font-semibold text-text-secondary uppercase">
                  <th className="w-10 px-3 py-2.5 text-center">
                    <button
                      type="button"
                      onClick={toggleSelectAllVisible}
                      aria-label={allVisibleSelected ? 'Batal pilih semua' : 'Pilih semua di halaman ini'}
                      className={`inline-flex h-4 w-4 items-center justify-center rounded border ${
                        allVisibleSelected
                          ? 'border-primary bg-primary text-white'
                          : 'border-slate-300 bg-white text-transparent'
                      }`}
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                    </button>
                  </th>
                  <th className="px-3 py-2.5">Pelanggan &amp; ID</th>
                  <th className="px-3 py-2.5">SBU</th>
                  <th className="px-3 py-2.5">Status Call</th>
                  <th className="px-3 py-2.5">Kepuasan MyICON+</th>
                  <th className="px-3 py-2.5">VoIP</th>
                  <th className="px-3 py-2.5">Keterangan &amp; Waktu</th>
                  <th className="px-3 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {surveys.map((s) => {
                  const checked = selectedIds.includes(s.id);
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 text-center align-top">
                        <button
                          type="button"
                          onClick={() => toggleSelect(s.id)}
                          aria-label={`Pilih ${s.customerName}`}
                          className={`mt-0.5 inline-flex h-4 w-4 items-center justify-center rounded border ${
                            checked
                              ? 'border-primary bg-primary text-white'
                              : 'border-slate-300 bg-white text-transparent'
                          }`}
                        >
                          <Check className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <p className="font-semibold text-text-primary">{s.customerName}</p>
                        <p className="mt-0.5 font-mono text-[11px] text-text-secondary">
                          {s.customerPhone} • ID Pel: {s.idPelanggan}
                        </p>
                        <p className="font-mono text-[11px] text-blue-700">
                          Permohonan: {s.idPermohonan}
                        </p>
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
                        {s.callbackAt ? (
                          <p className="mt-1 text-[11px] text-amber-700">
                            CB: {formatCallbackInputDisplay(s.callbackAt)}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-2.5 align-top">{renderMyIconBadge(s.myIconSatisfaction)}</td>
                      <td className="px-3 py-2.5 align-top">{renderVoipBadge(s)}</td>
                      <td className="px-3 py-2.5 align-top">
                        <p className="line-clamp-2 max-w-xs text-text-primary">
                          {s.agentNotes || '-'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-text-secondary">
                          {formatShortDate(s.formUpdatedAt || s.formSubmittedAt)}
                        </p>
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
                          <button
                            type="button"
                            onClick={() =>
                              setModalState({
                                open: true,
                                survey: s,
                                branch:
                                  s.callOutcome && s.callOutcome !== 'tersambung'
                                    ? 'disconnected'
                                    : 'connected',
                              })
                            }
                            className="inline-flex h-8 items-center rounded-md border border-primary/30 bg-primary/5 px-2.5 text-[11px] font-semibold text-blue-700 hover:bg-primary/10"
                          >
                            {s.callStatus === 'callback' ? 'Lanjut Callback' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteConfirm({
                                ids: [s.id],
                                label: `${s.customerName} (${s.idPermohonan})`,
                              })
                            }
                            aria-label={`Hapus ${s.customerName}`}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-red-200 bg-white text-danger hover:bg-red-50"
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

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-slate-50/70 px-4 py-2.5 text-xs text-text-secondary">
            <span>
              Menampilkan {surveys.length} dari {totalItems} entri (Hal {page}/{totalPages})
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
        open={modalState.open}
        survey={modalState.survey}
        initialBranch={modalState.branch}
        canEdit={true}
        onClose={() => setModalState((prev) => ({ ...prev, open: false, survey: null }))}
        onSaved={() => {
          void loadSurveys();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteConfirm)}
        title={
          deleteConfirm && deleteConfirm.ids.length > 1
            ? `Hapus ${deleteConfirm.ids.length} Data Rating?`
            : 'Hapus Data Call Rating?'
        }
        description={
          deleteConfirm
            ? `Data "${deleteConfirm.label}" akan dihapus permanen.`
            : ''
        }
        confirmLabel={deleting ? 'Menghapus…' : 'Hapus'}
        tone="danger"
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => {
          if (!deleting) setDeleteConfirm(null);
        }}
      />
    </div>
  );
}

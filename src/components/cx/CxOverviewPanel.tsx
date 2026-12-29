import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  FilterX,
  PhoneCall,
  RefreshCw,
  Table2,
  Users,
  XCircle,
} from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type { CxBatchRecord, CxDashboardSummary } from '../../types/spreadsheet';
import { buildCxBatchLabelMap, formatCxUploadDateLabel } from '../../utils/cxLabels';
import { formatNumber } from '../../utils/formatters';
import {
  CxAgentWorkloadChart,
  CxMyIconAccumulationChart,
  CxMyIconSatisfactionChart,
  CxPipelineDonutChart,
  CxServiceComparisonChart,
} from './CxCharts';
import { CxOffDutyReportModal } from './CxOffDutyReportModal';
import { CxSbuDashboardSection } from './CxSbuDashboardSection';

interface CxOverviewPanelProps {
  allowToggleAgentDuty?: boolean;
}

export function CxOverviewPanel({
  allowToggleAgentDuty = false,
}: CxOverviewPanelProps) {
  const { showToast } = useToast();
  const batchSelectId = useId();
  const dateFromId = useId();
  const dateToId = useId();

  const [batches, setBatches] = useState<CxBatchRecord[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [summary, setSummary] = useState<CxDashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [agentView, setAgentView] = useState<'both' | 'chart' | 'table'>('both');
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [batchesRes, dashRes] = await Promise.all([
        apiClient.cxListBatches(),
        apiClient.cxGetDashboard({
          batchId: selectedBatchId || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
        }),
      ]);
      setBatches(batchesRes.batches);
      setSummary(dashRes.summary);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal memuat ringkasan dashboard CX.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [selectedBatchId, dateFrom, dateTo, showToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleAgentDuty = async (agentId: string, currentDuty: boolean) => {
    try {
      await apiClient.cxSetAgentDuty(agentId, !currentDuty);
      showToast({
        title: !currentDuty ? 'Status akun: Ready' : 'Status akun: Belum Ready',
        tone: 'info',
      });
      void loadData();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal mengubah status duty.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    }
  };

  const completionPct =
    summary && summary.totalDistributed > 0
      ? Math.round((summary.completedCount / summary.totalDistributed) * 100)
      : 0;
  const eliminatedPct =
    summary && summary.totalUploaded > 0
      ? Math.round((summary.totalEliminated / summary.totalUploaded) * 100)
      : 0;
  const totalConfirmed = summary ? summary.sesuaiCount + summary.tidakSesuaiCount : 0;
  const sesuaiPct =
    summary && totalConfirmed > 0 ? Math.round((summary.sesuaiCount / totalConfirmed) * 100) : 0;

  const activeCallQueue = (summary?.pendingCount ?? 0) + (summary?.callbackCount ?? 0);
  const batchLabelMap = useMemo(() => buildCxBatchLabelMap(batches), [batches]);

  return (
    <div className="space-y-4">
      {/* Compact Filter Bar */}
      <section className="rounded-xl border border-border bg-white p-3.5 shadow-xs space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-2.5">
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label htmlFor={batchSelectId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                Tanggal Upload
              </label>
              <select
                id={batchSelectId}
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="min-h-8.5 rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden"
              >
                <option value="">Semua Tanggal ({batches.length})</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {batchLabelMap.get(b.id) ?? formatCxUploadDateLabel(b.createdAt)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor={dateFromId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                Dari
              </label>
              <input
                id={dateFromId}
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="min-h-8.5 rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden"
              />
            </div>

            <div>
              <label htmlFor={dateToId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                Sampai
              </label>
              <input
                id={dateToId}
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="min-h-8.5 rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden"
              />
            </div>

            {selectedBatchId || dateFrom || dateTo ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedBatchId('');
                  setDateFrom('');
                  setDateTo('');
                }}
                className="inline-flex min-h-8.5 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-secondary hover:bg-slate-50 hover:text-text-primary"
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
              className="inline-flex min-h-8.5 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-primary hover:bg-primary/10"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Laporan Off-Duty</span>
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={loading}
              className="inline-flex min-h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </section>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Total Upload</span>
            <FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-text-primary tabular-nums">
            {formatNumber(summary?.totalUploaded ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
            Lolos: <strong className="text-text-primary">{formatNumber(summary?.totalEligible ?? 0)}</strong>
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Tereliminasi</span>
            <XCircle className="h-4 w-4 text-warning" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-text-primary tabular-nums">
            {formatNumber(summary?.totalEliminated ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
            Tersaring: <strong className="text-text-primary">{eliminatedPct}%</strong> dari upload
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Terdistribusi</span>
            <Users className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-text-primary tabular-nums">
            {formatNumber(summary?.totalDistributed ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
            Siap bagi: <strong className="text-text-primary">{formatNumber(summary?.totalUnassigned ?? 0)}</strong>{' '}
            • Antrean: <strong className="text-text-primary">{formatNumber(activeCallQueue)}</strong>
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Call Selesai</span>
            <PhoneCall className="h-4 w-4 text-success" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-text-primary tabular-nums">
            {formatNumber(summary?.completedCount ?? 0)}
          </p>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${completionPct}%` }}
              />
            </div>
            <span className="text-[11px] font-semibold text-text-primary tabular-nums">
              {completionPct}%
            </span>
          </div>
        </div>

        <div className="col-span-2 rounded-xl border border-border bg-white p-3.5 shadow-xs lg:col-span-1">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Kesesuaian</span>
            <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-success tabular-nums">
            {sesuaiPct}% <span className="text-xs font-normal text-text-secondary">Sesuai</span>
          </p>
          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
            <strong className="text-success">{formatNumber(summary?.sesuaiCount ?? 0)}</strong> vs{' '}
            <strong className="text-danger">{formatNumber(summary?.tidakSesuaiCount ?? 0)}</strong>
          </p>
        </div>
      </div>

      {/* SBU Target & Pencapaian Section (Aktivasi, Gangguan, Gabungan) */}
      {summary?.sbuReport ? (
        <CxSbuDashboardSection
          summary={summary}
          allowEditTargets={allowToggleAgentDuty}
          onTargetsUpdated={() => void loadData()}
        />
      ) : null}

      {/* MyICON+ Charts (Daily Connected vs Cumulative Linkage + Satisfaction Breakdown) */}
      {summary?.myIconTrend ? (
        <div className="space-y-4">
          <CxMyIconAccumulationChart trend={summary.myIconTrend} />
          <CxMyIconSatisfactionChart trend={summary.myIconTrend} />
        </div>
      ) : null}

      {/* Interactive Theme-Matched Charts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <CxPipelineDonutChart summary={summary} />
        <CxServiceComparisonChart summary={summary} />
      </div>

      {/* Agent CX Workload Chart & Table */}
      <section className="rounded-xl border border-border bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-text-primary">
            Performa & Status Agent CX ({summary?.agents.length ?? 0})
          </h3>
          <div className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5">
            {(
              [
                { id: 'both', label: 'Semua', icon: BarChart3 },
                { id: 'chart', label: 'Grafik', icon: BarChart3 },
                { id: 'table', label: 'Tabel', icon: Table2 },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAgentView(opt.id)}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    agentView === opt.id
                      ? 'bg-white text-text-primary shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {opt.id !== 'both' ? <Icon className="h-3 w-3" aria-hidden="true" /> : null}
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {!summary || summary.agents.length === 0 ? (
          <p className="p-6 text-center text-xs text-text-secondary">
            Belum ada akun Agent CX aktif.
          </p>
        ) : (
          <>
            {agentView === 'both' || agentView === 'chart' ? (
              <div className={agentView === 'both' ? 'border-b border-border' : ''}>
                <CxAgentWorkloadChart summary={summary} />
              </div>
            ) : null}

            {agentView === 'both' || agentView === 'table' ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5">Agent CX</th>
                      <th className="px-3 py-2.5">Duty</th>
                      <th className="px-3 py-2.5 text-right">Bucket</th>
                      <th className="px-3 py-2.5 text-right">Belum Call</th>
                      <th className="px-3 py-2.5 text-right">Callback</th>
                      <th className="px-3 py-2.5 text-right">Tidak Terhubung</th>
                      <th className="px-3 py-2.5 text-right">Selesai</th>
                      <th className="px-3 py-2.5 text-right">Sesuai</th>
                      <th className="px-3 py-2.5 text-right">Tidak Sesuai</th>
                      <th className="px-4 py-2.5 text-right">Progres</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {summary.agents.map((agent) => {
                      const pct =
                        agent.totalAssignedCount > 0
                          ? Math.round((agent.completedCount / agent.totalAssignedCount) * 100)
                          : 0;
                      return (
                        <tr key={agent.id} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5">
                            <p className="font-semibold text-text-primary">{agent.name}</p>
                            <p className="text-[11px] text-text-secondary">@{agent.username}</p>
                          </td>
                          <td className="px-3 py-2.5">
                            {allowToggleAgentDuty ? (
                              <button
                                type="button"
                                onClick={() => void handleToggleAgentDuty(agent.id, agent.isOnDuty)}
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                                  agent.isOnDuty
                                    ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    agent.isOnDuty ? 'bg-success' : 'bg-slate-400'
                                  }`}
                                />
                                <span>{agent.isOnDuty ? 'Ready Akun' : 'Belum Ready'}</span>
                              </button>
                            ) : (
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                                  agent.isOnDuty
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${
                                    agent.isOnDuty ? 'bg-success' : 'bg-slate-400'
                                  }`}
                                />
                                <span>{agent.isOnDuty ? 'Ready Akun' : 'Belum Ready'}</span>
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums">
                            {formatNumber(agent.totalAssignedCount)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-text-secondary">
                            {formatNumber(agent.pendingCount)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-warning">
                            {formatNumber(agent.callbackCount)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-rose-700">
                            {formatNumber(agent.disconnectedCount)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-primary">
                            {formatNumber(agent.completedCount)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-success">
                            {formatNumber(agent.sesuaiCount)}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-danger">
                            {formatNumber(agent.tidakSesuaiCount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                            {pct}%
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        )}
      </section>

      <CxOffDutyReportModal
        open={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        initialBatchId={selectedBatchId}
        initialReportDate={dateTo || undefined}
      />
    </div>
  );
}

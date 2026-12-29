import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowRightLeft,
  ChevronLeft,
  ChevronRight,
  Power,
  RefreshCw,
  Search,
  Send,
  Users,
} from 'lucide-react';
import { CxReassignModal } from '../../components/cx/CxReassignModal';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxAgentStatus,
  CxBatchRecord,
  CxDistributionMode,
  CxTicketRecord,
} from '../../types/spreadsheet';
import {
  CX_CALL_STATUS_META,
  buildCxBatchLabelMap,
  classifyCxTicketSource,
  formatCxUploadDateLabel,
  formatSafeCustomerName,
} from '../../utils/cxLabels';
import { formatDateTime, formatNumber } from '../../utils/formatters';

export function CxDistributionPage({ basePath = '' }: { basePath?: string }) {
  const { user, updateCurrentUser } = useAuth();
  const { showToast } = useToast();
  const batchIdInput = useId();
  const quotaInputId = useId();

  const [batches, setBatches] = useState<CxBatchRecord[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [agents, setAgents] = useState<CxAgentStatus[]>([]);
  const [selectedAgentIds, setSelectedAgentIds] = useState<string[]>([]);
  const [mode, setMode] = useState<CxDistributionMode>('round_robin');
  const [globalQuota, setGlobalQuota] = useState(20);
  const [perAgentQuotas, setPerAgentQuotas] = useState<Record<string, number>>({});
  const [distributing, setDistributing] = useState(false);

  const [tickets, setTickets] = useState<CxTicketRecord[]>([]);
  const [scope, setScope] = useState<'assigned' | 'unassigned' | 'eligible'>('assigned');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [togglingAgentId, setTogglingAgentId] = useState<string | null>(null);
  const [activatingAll, setActivatingAll] = useState(false);

  const [reassignTarget, setReassignTarget] = useState<CxTicketRecord | null>(null);

  const loadMeta = useCallback(async () => {
    setLoading(true);
    try {
      const [batchesRes, agentsRes] = await Promise.all([
        apiClient.cxListBatches(),
        apiClient.cxGetAgents(),
      ]);
      setBatches(batchesRes.batches);
      setAgents(agentsRes.agents);
      setSelectedBatchId((prev) => {
        if (prev && batchesRes.batches.some((b) => b.id === prev)) return prev;
        const withUnassigned = batchesRes.batches.find(
          (b) => b.eligibleCount - b.distributedCount > 0,
        );
        return withUnassigned?.id ?? batchesRes.batches[0]?.id ?? '';
      });

      const onDutyIds = agentsRes.agents.filter((a) => a.isOnDuty).map((a) => a.id);
      setSelectedAgentIds((prev) => {
        const validPrev = prev.filter((id) => onDutyIds.includes(id));
        return validPrev.length > 0 ? validPrev : onDutyIds;
      });
      setPerAgentQuotas((prev) => {
        const next = { ...prev };
        for (const a of agentsRes.agents) {
          if (next[a.id] === undefined) next[a.id] = 10;
        }
        return next;
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memuat data distribusi.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  const loadBatchTickets = useCallback(async () => {
    if (!selectedBatchId) {
      setTickets([]);
      setTotalItems(0);
      setTotalPages(1);
      return;
    }
    try {
      const res = await apiClient.cxQueryTickets({
        batchId: selectedBatchId,
        scope,
        q: search || undefined,
        page,
        pageSize: 15,
      });
      setTickets(res.items);
      setTotalItems(res.totalItems);
      setTotalPages(res.totalPages);
    } catch {
      // ignore transient error
    }
  }, [selectedBatchId, scope, search, page]);

  useEffect(() => {
    void loadBatchTickets();
  }, [loadBatchTickets]);

  const activeBatch = batches.find((b) => b.id === selectedBatchId) ?? null;
  const remainingPool = activeBatch
    ? Math.max(0, activeBatch.eligibleCount - activeBatch.distributedCount)
    : 0;
  const onDutyAgents = useMemo(() => agents.filter((a) => a.isOnDuty), [agents]);
  const offDutyAgents = useMemo(() => agents.filter((a) => !a.isOnDuty), [agents]);
  const canManageDuty = user?.role === 'admin' || user?.role === 'team_leader';
  const batchLabelMap = useMemo(() => buildCxBatchLabelMap(batches), [batches]);

  // Live simulation of how many tickets each selected On-Duty agent will receive
  const simulation = useMemo(() => {
    const targets = onDutyAgents.filter((a) => selectedAgentIds.includes(a.id));
    const counts = new Map<string, number>(targets.map((a) => [a.id, 0]));
    if (targets.length === 0 || remainingPool === 0) {
      return { counts, totalAssigned: 0, leftover: remainingPool };
    }

    const quotaLeft = new Map<string, number>(
      targets.map((a) => [
        a.id,
        mode === 'global_quota'
          ? Math.max(0, globalQuota)
          : mode === 'per_agent_quota'
            ? Math.max(0, perAgentQuotas[a.id] ?? 0)
            : Number.MAX_SAFE_INTEGER,
      ]),
    );

    let cursor = 0;
    let totalAssigned = 0;
    for (let t = 0; t < remainingPool; t += 1) {
      let placed = false;
      for (let attempt = 0; attempt < targets.length; attempt += 1) {
        const idx = (cursor + attempt) % targets.length;
        const a = targets[idx]!;
        const rem = quotaLeft.get(a.id) ?? 0;
        if (rem > 0) {
          counts.set(a.id, (counts.get(a.id) ?? 0) + 1);
          quotaLeft.set(a.id, rem - 1);
          cursor = (idx + 1) % targets.length;
          totalAssigned += 1;
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }

    return { counts, totalAssigned, leftover: remainingPool - totalAssigned };
  }, [onDutyAgents, selectedAgentIds, remainingPool, mode, globalQuota, perAgentQuotas]);

  const toggleTargetAgent = (id: string) => {
    setSelectedAgentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleSelfOnDuty = async () => {
    try {
      const res = await apiClient.cxToggleDuty(true);
      updateCurrentUser((prev) => (prev ? { ...prev, isOnDuty: res.user.isOnDuty } : prev));
      showToast({ title: 'Status akun Anda sekarang Ready', tone: 'success' });
      await loadMeta();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal mengubah status Duty.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    }
  };

  const handleToggleAgentDuty = async (agent: CxAgentStatus) => {
    setTogglingAgentId(agent.id);
    try {
      const nextDuty = !agent.isOnDuty;
      const res = await apiClient.cxSetAgentDuty(agent.id, nextDuty);
      if (res.user.isOnDuty) {
        setSelectedAgentIds((prev) => (prev.includes(agent.id) ? prev : [...prev, agent.id]));
      }
      showToast({
        title: res.user.isOnDuty
          ? `${agent.name} diaktifkan Ready Akun`
          : `${agent.name} di-set Belum Ready`,
        tone: res.user.isOnDuty ? 'success' : 'info',
      });
      await loadMeta();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal mengubah status Duty agent.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setTogglingAgentId(null);
    }
  };

  const handleActivateAllOffDuty = async () => {
    if (offDutyAgents.length === 0) return;
    setActivatingAll(true);
    try {
      const results = await Promise.allSettled(
        offDutyAgents.map((a) => apiClient.cxSetAgentDuty(a.id, true)),
      );
      const activatedIds: string[] = [];
      let failedCount = 0;
      results.forEach((res, idx) => {
        if (res.status === 'fulfilled' && res.value.user.isOnDuty) {
          activatedIds.push(offDutyAgents[idx]!.id);
        } else {
          failedCount += 1;
        }
      });
      if (activatedIds.length > 0) {
        setSelectedAgentIds((prev) => Array.from(new Set([...prev, ...activatedIds])));
      }
      showToast({
        title: `${activatedIds.length} Agent CX diaktifkan Ready Akun`,
        description:
          failedCount > 0 ? `${failedCount} akun gagal diperbarui.` : 'Siap menerima distribusi.',
        tone: failedCount > 0 ? 'warning' : 'success',
      });
      await loadMeta();
    } finally {
      setActivatingAll(false);
    }
  };

  const handleDistribute = async () => {
    if (!activeBatch) return;
    setDistributing(true);
    try {
      const res = await apiClient.cxDistributeBatch(activeBatch.id, {
        mode,
        agentIds: selectedAgentIds,
        globalQuota: mode === 'global_quota' ? globalQuota : undefined,
        perAgentQuotas: mode === 'per_agent_quota' ? perAgentQuotas : undefined,
      });
      const summaryParts = [
        res.breakdown.map((b) => `${b.agentName}: ${b.count}`).join(' • '),
      ];
      if (res.remainingUnassignedCount > 0) {
        summaryParts.push(`Sisa: ${res.remainingUnassignedCount}`);
      }
      if ((res.autoEliminatedCount ?? 0) > 0) {
        summaryParts.push(
          `${res.autoEliminatedCount} tiket duplikat/sudah dikerjakan otomatis tereliminasi`,
        );
      }
      showToast({
        title: `${res.assignedCount} tiket terdistribusi`,
        description: summaryParts.filter(Boolean).join(' • '),
        tone: 'success',
      });
      await loadMeta();
      await loadBatchTickets();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal mendistribusikan tiket.';
      showToast({ title: 'Distribusi gagal', description: msg, tone: 'error' });
    } finally {
      setDistributing(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-white p-4 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-text-primary">
            Pengaturan Distribusi ({onDutyAgents.length}/{agents.length} Ready Akun)
          </h2>
          <div className="flex items-center gap-2">
            {activeBatch && activeBatch.distributedCount > 0 ? (
              <Link
                to={`${basePath}/bucket`}
                className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-primary hover:bg-primary/10"
              >
                <span>Buka Bucket</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            ) : null}
            <button
              type="button"
              onClick={() => void loadMeta()}
              disabled={loading}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {batches.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Belum ada batch siap distribusi"
            description="Upload file Excel di menu Upload & Eliminasi terlebih dahulu."
          />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div>
                <label htmlFor={batchIdInput} className="mb-1 block text-xs font-medium text-slate-600">
                  Tanggal Upload
                </label>
                <select
                  id={batchIdInput}
                  value={selectedBatchId}
                  onChange={(e) => {
                    setSelectedBatchId(e.target.value);
                    setPage(1);
                  }}
                  className="min-h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-primary focus:border-primary focus:outline-hidden"
                >
                  {batches.map((b) => {
                    const pool = Math.max(0, b.eligibleCount - b.distributedCount);
                    const dateLabel =
                      batchLabelMap.get(b.id) ?? formatCxUploadDateLabel(b.createdAt);
                    return (
                      <option key={b.id} value={b.id}>
                        {dateLabel} (Siap: {pool})
                      </option>
                    );
                  })}
                </select>
                {activeBatch ? (
                  <p className="mt-1 text-[11px] text-text-secondary tabular-nums">
                    Pool tersedia: <strong className="text-primary">{formatNumber(remainingPool)}</strong> • Terbagi:{' '}
                    <strong className="text-text-primary">{formatNumber(activeBatch.distributedCount)}</strong>
                    {activeBatch.eliminationConfig.samplingConfig?.enabled
                      ? ' • Sampling SBU aktif (Acak Merata)'
                      : ' • Distribusi acak merata'}
                  </p>
                ) : null}
              </div>

              <div>
                <span className="mb-1 block text-xs font-medium text-slate-600">Metode</span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'round_robin', label: 'Bagi Sama Rata' },
                      { id: 'global_quota', label: 'Kuota Global' },
                      { id: 'per_agent_quota', label: 'Kuota Per-Agent' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMode(m.id)}
                      className={`min-h-9.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                        mode === m.id
                          ? 'border-primary bg-primary/10 text-blue-700'
                          : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {mode === 'global_quota' ? (
                  <div className="mt-2 flex items-center gap-2">
                    <label htmlFor={quotaInputId} className="text-xs font-medium text-slate-600">
                      Maks/Agent:
                    </label>
                    <input
                      id={quotaInputId}
                      type="number"
                      min={1}
                      max={10000}
                      value={globalQuota}
                      onChange={(e) => setGlobalQuota(Math.max(1, Number(e.target.value) || 1))}
                      className="h-8.5 w-24 rounded-lg border border-border bg-white px-2.5 text-xs font-semibold tabular-nums"
                    />
                  </div>
                ) : null}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-background/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-text-secondary">
                  Target Akun Ready
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {canManageDuty && offDutyAgents.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => void handleActivateAllOffDuty()}
                      disabled={activatingAll}
                      className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-60"
                    >
                      <Power className="h-3 w-3" aria-hidden="true" />
                      <span>
                        {activatingAll
                          ? 'Mengaktifkan…'
                          : `Aktifkan Semua Off-Duty (${offDutyAgents.length})`}
                      </span>
                    </button>
                  ) : null}
                  {onDutyAgents.length > 0 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedAgentIds(
                          selectedAgentIds.length === onDutyAgents.length
                            ? []
                            : onDutyAgents.map((a) => a.id),
                        )
                      }
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      {selectedAgentIds.length === onDutyAgents.length ? 'Kosongkan' : 'Pilih Semua'}
                    </button>
                  ) : null}
                </div>
              </div>

              {user?.role === 'agent' && !user.isOnDuty ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  <span>Akun wajib Ready terlebih dahulu sebelum menerima distribusi.</span>
                  <button
                    type="button"
                    onClick={() => void handleSelfOnDuty()}
                    className="inline-flex h-7.5 items-center gap-1 rounded-md bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                  >
                    <Power className="h-3 w-3" aria-hidden="true" />
                    <span>Aktifkan Ready Akun</span>
                  </button>
                </div>
              ) : null}

              {onDutyAgents.length === 0 && (!canManageDuty || agents.length === 0) ? (
                <div className="rounded-lg border border-dashed border-border bg-white p-3 text-center text-xs text-text-secondary">
                  Belum ada akun yang berstatus Ready. Wajib Ready Akun terlebih dahulu.
                </div>
              ) : (
                <>
                  {onDutyAgents.length === 0 && canManageDuty ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                      Semua Agent CX masih Off-Duty. Klik <strong>Set Ready</strong> pada agent di
                      bawah agar siap menerima distribusi.
                    </div>
                  ) : null}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {agents.map((agent) => {
                      const checked = selectedAgentIds.includes(agent.id);
                      const willGet = simulation.counts.get(agent.id) ?? 0;
                      return (
                        <div
                          key={agent.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 ${
                            !agent.isOnDuty
                              ? 'border-border bg-slate-50/90'
                              : checked
                                ? 'border-primary/40 bg-white shadow-xs'
                                : 'border-border bg-white'
                          }`}
                        >
                          <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              disabled={!agent.isOnDuty}
                              checked={agent.isOnDuty && checked}
                              onChange={() => toggleTargetAgent(agent.id)}
                              className="h-4 w-4 rounded border-slate-300 text-primary disabled:opacity-50"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-text-primary">
                                {agent.name}
                              </p>
                              <p className="text-[11px] text-text-secondary tabular-nums">
                                {agent.isOnDuty ? (
                                  <span className="font-medium text-success">Ready Akun</span>
                                ) : (
                                  'Belum Ready'
                                )}{' '}
                                • Bucket: {agent.totalAssignedCount}
                              </p>
                            </div>
                          </label>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {agent.isOnDuty && checked && willGet > 0 ? (
                              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary tabular-nums">
                                +{formatNumber(willGet)}
                              </span>
                            ) : null}
                            {mode === 'per_agent_quota' && agent.isOnDuty && checked ? (
                              <input
                                type="number"
                                min={0}
                                max={10000}
                                aria-label={`Kuota untuk ${agent.name}`}
                                value={perAgentQuotas[agent.id] ?? 0}
                                onChange={(e) =>
                                  setPerAgentQuotas((prev) => ({
                                    ...prev,
                                    [agent.id]: Math.max(0, Number(e.target.value) || 0),
                                  }))
                                }
                                className="h-7.5 w-14 rounded border border-border bg-white px-1.5 text-right text-xs font-semibold tabular-nums"
                              />
                            ) : null}
                            {canManageDuty ? (
                              <button
                                type="button"
                                disabled={togglingAgentId === agent.id || activatingAll}
                                onClick={() => void handleToggleAgentDuty(agent)}
                                title={
                                  agent.isOnDuty
                                    ? `Set ${agent.name} ke Off-Duty`
                                    : `Aktifkan ${agent.name} Ready Akun`
                                }
                                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[10px] font-semibold transition-colors disabled:opacity-50 ${
                                  agent.isOnDuty
                                    ? 'border-border bg-white text-slate-600 hover:bg-slate-100'
                                    : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                }`}
                              >
                                <Power className="h-3 w-3" aria-hidden="true" />
                                <span>{agent.isOnDuty ? 'Off-Duty' : 'Set Ready'}</span>
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs text-text-secondary tabular-nums">
                  {remainingPool === 0 && activeBatch ? (
                    'Semua tiket lolos pada batch ini sudah terdistribusi. Gunakan Reassign di bawah jika perlu memindahkan tiket.'
                  ) : onDutyAgents.length > 0 && selectedAgentIds.length === 0 ? (
                    'Pilih minimal 1 akun Ready untuk membagi tiket.'
                  ) : (
                    <>
                      Simulasi:{' '}
                      <strong className="text-text-primary">
                        {formatNumber(simulation.totalAssigned)}
                      </strong>{' '}
                      dibagi
                      {simulation.leftover > 0
                        ? ` • Sisa pool: ${formatNumber(simulation.leftover)}`
                        : ''}
                    </>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => void handleDistribute()}
                  disabled={distributing || simulation.totalAssigned === 0}
                  className="inline-flex h-9.5 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {distributing
                      ? 'Mendistribusikan…'
                      : `Distribusikan (${formatNumber(simulation.totalAssigned)})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {selectedBatchId ? (
        <section className="rounded-xl border border-border bg-white shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
            <h3 className="text-sm font-semibold text-text-primary">Tiket Batch &amp; Reassign</h3>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-52">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  aria-label="Cari tiket distribusi"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari tiket, customer, agent..."
                  className="h-8.5 w-full rounded-lg border border-border bg-white pr-3 pl-8 text-xs focus:border-primary focus:outline-hidden"
                />
              </div>
              <div className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5">
                {(
                  [
                    { id: 'assigned', label: 'Terbagi' },
                    { id: 'unassigned', label: 'Queue (Pool)' },
                    { id: 'eligible', label: 'Semua Lolos' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setScope(tab.id);
                      setPage(1);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      scope === tab.id
                        ? 'bg-white text-text-primary shadow-xs'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {tickets.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-secondary">
              {search.trim() ? 'Tidak ada tiket yang cocok dengan pencarian.' : 'Belum ada tiket pada tab ini.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Tiket</th>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Kategori</th>
                    <th className="px-3 py-2.5">Agent CX</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Assign</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {tickets.map((t) => {
                    const sourceInfo = classifyCxTicketSource(t);
                    return (
                      <tr key={t.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-mono font-semibold text-primary">
                          {sourceInfo.identifier}
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-medium text-text-primary">
                            {formatSafeCustomerName(t) || '—'}
                          </p>
                          <p className="text-[11px] text-text-secondary">{t.customerPhone || ''}</p>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-medium ${
                              sourceInfo.kind === 'new_activation'
                                ? 'bg-indigo-50 text-indigo-700'
                                : 'bg-sky-50 text-sky-700'
                            }`}
                          >
                            {sourceInfo.idLabel}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {t.assignedToName ? (
                            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                              {t.assignedToName}
                            </span>
                          ) : (
                            <span className="text-text-secondary">Pool</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              CX_CALL_STATUS_META[t.callStatus].badgeClass
                            }`}
                          >
                            {CX_CALL_STATUS_META[t.callStatus].label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-[11px] text-text-secondary">
                          {formatDateTime(t.assignedAt)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setReassignTarget(t)}
                            disabled={agents.length === 0 && t.distributionStatus !== 'assigned'}
                            className="inline-flex h-8 min-w-22 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50 disabled:opacity-40"
                          >
                            <ArrowRightLeft className="h-3 w-3 text-primary" aria-hidden="true" />
                            <span>
                              {t.distributionStatus === 'assigned' ? 'Reassign' : 'Assign'}
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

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
      ) : null}

      <CxReassignModal
        open={Boolean(reassignTarget)}
        ticket={reassignTarget}
        agents={agents}
        onClose={() => setReassignTarget(null)}
        onReassigned={() => {
          void loadMeta();
          void loadBatchTickets();
        }}
      />
    </div>
  );
}

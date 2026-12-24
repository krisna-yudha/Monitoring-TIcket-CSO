import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  FilterX,
  List,
  LogIn,
  LogOut,
  Power,
  PowerOff,
  RefreshCw,
  Search,
  Users,
} from 'lucide-react';
import { EmptyState } from '../ui/EmptyState';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxAgentActivityEventType,
  CxAgentActivityLog,
  CxAgentActivityTodayStats,
  CxAgentShiftSession,
  CxAgentStatus,
} from '../../types/spreadsheet';
import { formatCxUploadDateLabel } from '../../utils/cxLabels';
import { formatDateTime, formatNumber } from '../../utils/formatters';

const EVENT_META: Record<
  CxAgentActivityEventType,
  { label: string; badgeClass: string; icon: typeof LogIn }
> = {
  login: {
    label: 'Login',
    badgeClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
    icon: LogIn,
  },
  on_duty: {
    label: 'On-Duty',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    icon: Power,
  },
  end_shift: {
    label: 'End Shift',
    badgeClass: 'bg-amber-100 text-amber-900',
    icon: PowerOff,
  },
  logout: {
    label: 'Logout',
    badgeClass: 'bg-slate-100 text-slate-700',
    icon: LogOut,
  },
};

const SHIFT_STATUS_META: Record<
  CxAgentShiftSession['status'],
  { label: string; badgeClass: string; dotClass: string }
> = {
  on_duty: {
    label: 'Sedang On-Duty',
    badgeClass: 'bg-emerald-100 text-emerald-800',
    dotClass: 'bg-success',
  },
  ended: {
    label: 'Selesai Shift',
    badgeClass: 'bg-amber-50 text-amber-900 ring-1 ring-amber-200',
    dotClass: 'bg-amber-500',
  },
  logged_in: {
    label: 'Login (Belum Ready)',
    badgeClass: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200',
    dotClass: 'bg-sky-500',
  },
  logged_out: {
    label: 'Logout',
    badgeClass: 'bg-slate-100 text-slate-600',
    dotClass: 'bg-slate-400',
  },
};

function formatWibClockTime(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const ss = parts.find((p) => p.type === 'second')?.value ?? '00';
  return `${hh}:${mm}:${ss} WIB`;
}

function formatShiftDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '—';
  if (seconds < 60) return `${seconds}d`;
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${mins}m`;
  return `${hours}j ${mins}m`;
}

function TimestampCell({
  iso,
  highlightClass = 'text-text-primary',
  emptyFallback,
}: {
  iso: string | null;
  highlightClass?: string;
  emptyFallback?: string;
}) {
  if (!iso) {
    return (
      <span className="text-[11px] text-slate-400">{emptyFallback ?? '—'}</span>
    );
  }
  return (
    <div className="whitespace-nowrap">
      <p className={`font-mono text-xs font-semibold tabular-nums ${highlightClass}`}>
        {formatWibClockTime(iso)}
      </p>
      <p className="text-[11px] text-text-secondary tabular-nums">
        {formatCxUploadDateLabel(iso)}
      </p>
    </div>
  );
}

export function CxAgentActivityLogsPanel() {
  const { showToast } = useToast();

  const [viewMode, setViewMode] = useState<'shifts' | 'events'>('shifts');
  const [agents, setAgents] = useState<CxAgentStatus[]>([]);
  const [shifts, setShifts] = useState<CxAgentShiftSession[]>([]);
  const [logs, setLogs] = useState<CxAgentActivityLog[]>([]);
  const [todayStats, setTodayStats] = useState<CxAgentActivityTodayStats>({
    loginCount: 0,
    onDutyCount: 0,
    endShiftCount: 0,
    logoutCount: 0,
  });

  const [agentUserId, setAgentUserId] = useState('');
  const [eventType, setEventType] = useState<'' | CxAgentActivityEventType>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [shiftsTotalItems, setShiftsTotalItems] = useState(0);
  const [shiftsTotalPages, setShiftsTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const [agentsRes, logsRes] = await Promise.all([
        apiClient.cxGetAgents(),
        apiClient.cxListAgentLogs({
          agentUserId: agentUserId || undefined,
          eventType: eventType || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          q: search || undefined,
          page,
          pageSize: 25,
        }),
      ]);
      setAgents(agentsRes.agents);
      setLogs(logsRes.items);
      setTotalItems(logsRes.totalItems);
      setTotalPages(logsRes.totalPages);
      setShifts(logsRes.shifts ?? []);
      setShiftsTotalItems(logsRes.shiftsTotalItems ?? (logsRes.shifts?.length ?? 0));
      setShiftsTotalPages(logsRes.shiftsTotalPages ?? 1);
      setTodayStats(logsRes.todayStats);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal memuat log aktivitas agent CX.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [agentUserId, eventType, dateFrom, dateTo, search, page, showToast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const readyAgentsCount = agents.filter((a) => a.isOnDuty).length;
  const hasFilters = Boolean(agentUserId || eventType || dateFrom || dateTo || search.trim());

  const handleReset = () => {
    setAgentUserId('');
    setEventType('');
    setDateFrom('');
    setDateTo('');
    setSearch('');
    setPage(1);
  };

  const activeTotalItems = viewMode === 'shifts' ? shiftsTotalItems : totalItems;
  const activeTotalPages = viewMode === 'shifts' ? shiftsTotalPages : totalPages;

  return (
    <div className="space-y-4">
      {/* Compact Today Shift & Login Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Ready Akun Saat Ini</span>
            <Users className="h-4 w-4 text-success" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-text-primary tabular-nums">
            {formatNumber(readyAgentsCount)}
            <span className="text-xs font-normal text-text-secondary">/{formatNumber(agents.length)}</span>
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>Login Hari Ini</span>
            <LogIn className="h-4 w-4 text-primary" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-text-primary tabular-nums">
            {formatNumber(todayStats.loginCount)}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>On-Duty Hari Ini</span>
            <Power className="h-4 w-4 text-success" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-success tabular-nums">
            {formatNumber(todayStats.onDutyCount)}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-3.5 shadow-xs">
          <div className="flex items-center justify-between text-xs text-text-secondary">
            <span>End Shift Hari Ini</span>
            <PowerOff className="h-4 w-4 text-warning" aria-hidden="true" />
          </div>
          <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
            {formatNumber(todayStats.endShiftCount)}
          </p>
        </div>
      </div>

      {/* Filters + View Mode Switcher */}
      <section className="rounded-xl border border-border bg-white p-3.5 shadow-xs space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Cari log aktivitas agent"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari nama agent, username, keterangan..."
              className="h-9 w-full rounded-lg border border-border bg-white py-1.5 pr-3 pl-8 text-xs focus:border-primary focus:outline-hidden"
            />
          </div>

          <select
            aria-label="Filter agent log"
            value={agentUserId}
            onChange={(e) => {
              setAgentUserId(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Agent CX</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.isOnDuty ? 'Ready' : 'Off-Duty'})
              </option>
            ))}
          </select>

          <select
            aria-label="Filter jenis aktivitas"
            value={eventType}
            onChange={(e) => {
              setEventType(e.target.value as '' | CxAgentActivityEventType);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
          >
            <option value="">Semua Aktivitas</option>
            <option value="login">Login</option>
            <option value="on_duty">On-Duty (Ready)</option>
            <option value="end_shift">End Shift (Off-Duty)</option>
            <option value="logout">Logout</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-medium text-text-secondary">Tanggal:</span>
            <input
              type="date"
              aria-label="Tanggal mulai log"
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
              aria-label="Tanggal akhir log"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="h-8.5 rounded-lg border border-border bg-white px-2 text-xs"
            />
            {hasFilters ? (
              <button
                type="button"
                onClick={handleReset}
                className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-secondary hover:bg-slate-50 hover:text-text-primary"
              >
                <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setViewMode('shifts');
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                  viewMode === 'shifts'
                    ? 'bg-white text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>Rekap Shift</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('events');
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                  viewMode === 'events'
                    ? 'bg-white text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <List className="h-3 w-3" aria-hidden="true" />
                <span>Log Detail</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void loadLogs()}
              disabled={loading}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Refresh</span>
            </button>
          </div>
        </div>
      </section>

      {/* Content */}
      {loading && activeTotalItems === 0 ? (
        <div className="rounded-xl border border-border bg-white p-8 text-center text-xs text-text-secondary">
          Memuat data shift agent…
        </div>
      ) : viewMode === 'shifts' ? (
        shifts.length === 0 ? (
          <EmptyState
            icon={Clock}
            title="Belum ada riwayat shift"
            description="Jam Login, On-Duty, dan End Shift Agent CX akan tercatat otomatis di sini."
          />
        ) : (
          <section className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Agent CX</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Jam Login</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Jam On-Duty</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Jam End Shift</th>
                    <th className="px-3 py-2.5 whitespace-nowrap">Durasi Shift</th>
                    <th className="px-4 py-2.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shifts.map((shift) => {
                    const meta = SHIFT_STATUS_META[shift.status];
                    return (
                      <tr key={shift.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 align-middle">
                          <p className="font-semibold text-text-primary">{shift.agentName}</p>
                          <p className="text-[11px] text-text-secondary">@{shift.agentUsername}</p>
                        </td>
                        <td className="px-3 py-2.5 align-middle whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                              aria-hidden="true"
                            />
                            <span>{meta.label}</span>
                          </span>
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <TimestampCell iso={shift.loginAt} />
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <TimestampCell
                            iso={shift.onDutyAt}
                            highlightClass="text-emerald-700"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          {shift.endShiftAt ? (
                            <TimestampCell
                              iso={shift.endShiftAt}
                              highlightClass="text-amber-800"
                            />
                          ) : shift.isCurrentlyOnDuty ? (
                            <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                              Masih On-Duty
                            </span>
                          ) : (
                            <span className="text-[11px] text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-middle font-mono text-xs font-semibold text-text-primary tabular-nums whitespace-nowrap">
                          {formatShiftDuration(shift.durationSeconds)}
                        </td>
                        <td className="px-4 py-2.5 align-middle text-text-secondary">
                          <p className="text-xs text-text-primary">{shift.note || '—'}</p>
                          {shift.actorName && shift.actorName !== shift.agentName ? (
                            <p className="text-[11px] text-text-secondary">
                              Oleh: {shift.actorName}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-border bg-slate-50/70 px-4 py-2 text-xs text-text-secondary">
              <span className="tabular-nums">
                {formatNumber(shiftsTotalItems)} sesi shift • Hal {page}/{shiftsTotalPages}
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
                  onClick={() => setPage((p) => Math.min(shiftsTotalPages, p + 1))}
                  disabled={page >= shiftsTotalPages}
                  aria-label="Halaman berikutnya"
                  className="inline-flex h-7.5 w-7.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>
        )
      ) : logs.length === 0 ? (
        <EmptyState
          icon={Clock}
          title="Belum ada log aktivitas"
          description="Catatan login, On-Duty, End Shift, dan logout Agent CX akan tampil di sini."
        />
      ) : (
        <section className="overflow-hidden rounded-xl border border-border bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Waktu</th>
                  <th className="px-3 py-2.5">Agent CX</th>
                  <th className="px-3 py-2.5">Aktivitas</th>
                  <th className="px-3 py-2.5">Keterangan</th>
                  <th className="px-4 py-2.5 text-right">Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((log) => {
                  const meta = EVENT_META[log.eventType];
                  const Icon = meta.icon;
                  const changedByOther =
                    log.actorUserId && log.actorUserId !== log.agentUserId;
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 text-[11px] font-medium text-text-secondary tabular-nums whitespace-nowrap">
                        {formatDateTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold text-text-primary">{log.agentName}</p>
                        <p className="text-[11px] text-text-secondary">@{log.agentUsername}</p>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                        >
                          <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{meta.label}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-text-primary">
                        {log.note || <span className="text-slate-300">—</span>}
                      </td>
                      <td className="px-4 py-2.5 text-right text-[11px] text-text-secondary whitespace-nowrap">
                        {changedByOther ? (
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                            {log.actorName || 'Admin'}
                          </span>
                        ) : (
                          'Sendiri'
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-border bg-slate-50/70 px-4 py-2 text-xs text-text-secondary">
            <span className="tabular-nums">
              {formatNumber(activeTotalItems)} log • Hal {page}/{activeTotalPages}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1}
                aria-label="Halaman log sebelumnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(activeTotalPages, p + 1))}
                disabled={page >= activeTotalPages}
                aria-label="Halaman log berikutnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

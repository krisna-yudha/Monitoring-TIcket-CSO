import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Columns2,
  FileSpreadsheet,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Square,
  Table2,
} from 'lucide-react';
import { MonitoringPanel } from '../components/dashboard/MonitoringPanel';
import { EmptyState } from '../components/ui/EmptyState';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSpreadsheet } from '../context/SpreadsheetContext';
import { formatDateTime, formatNumber, formatRelativeTime } from '../utils/formatters';

const TRIGGER_LABELS = {
  initial: 'Koneksi Awal',
  auto: 'Auto',
  manual: 'Manual',
  worksheet_change: 'Ganti Tab',
} as const;

export function DashboardPage() {
  const navigate = useNavigate();
  const {
    connections,
    activeConnection,
    dashboardConfig,
    syncLogs,
    isSyncing,
    nextSyncInSeconds,
    resolvePanelTarget,
    selectConnection,
    syncConnectionNow,
    syncAllDashboardTargets,
    updateDashboardConfig,
  } = useSpreadsheet();

  const [resetCounter, setResetCounter] = useState(0);
  const [editingBanner, setEditingBanner] = useState(false);
  const [bannerTitleDraft, setBannerTitleDraft] = useState(dashboardConfig.title);
  const [showActivityDrawer, setShowActivityDrawer] = useState(false);
  const [leftFilteredCount, setLeftFilteredCount] = useState<number | null>(null);
  const [rightFilteredCount, setRightFilteredCount] = useState<number | null>(null);

  const leftTarget = resolvePanelTarget(0);
  const rightTarget = resolvePanelTarget(1);

  const totalConnected = connections.length;
  const leftTotal =
    leftTarget.dataset?.data.rawRowCount ??
    leftTarget.connection?.lastRecordCount ??
    activeConnection?.lastRecordCount ??
    0;
  const rightTotal =
    rightTarget.dataset?.data.rawRowCount ?? rightTarget.connection?.lastRecordCount ?? 0;

  const handleSaveBannerTitle = () => {
    const trimmed = bannerTitleDraft.trim();
    if (trimmed) {
      updateDashboardConfig({ title: trimmed });
    } else {
      setBannerTitleDraft(dashboardConfig.title);
    }
    setEditingBanner(false);
  };

  return (
    <div className="space-y-4">
      {/* Compact Unified Monitoring Header + Slim KPI Row */}
      <section
        aria-label="Header dashboard monitoring"
        className="rounded-xl border border-border bg-white p-4 shadow-xs space-y-3"
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-white shadow-xs">
              <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
              {editingBanner ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={bannerTitleDraft}
                    onChange={(e) => setBannerTitleDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSaveBannerTitle();
                      if (e.key === 'Escape') {
                        setBannerTitleDraft(dashboardConfig.title);
                        setEditingBanner(false);
                      }
                    }}
                    aria-label="Edit judul dashboard"
                    className="min-h-8 w-full max-w-md rounded-md border border-border bg-white px-2.5 py-1 text-sm font-bold text-text-primary focus:border-primary focus:outline-hidden"
                  />
                  <button
                    type="button"
                    onClick={handleSaveBannerTitle}
                    aria-label="Simpan judul dashboard"
                    className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Simpan</span>
                  </button>
                </div>
              ) : (
                <div className="flex min-w-0 items-start gap-1.5">
                  <h2 className="min-w-0 flex-1 wrap-break-word text-sm font-bold tracking-tight text-text-primary underline decoration-primary/40 decoration-2 underline-offset-4 sm:text-lg">
                    {dashboardConfig.title}
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setBannerTitleDraft(dashboardConfig.title);
                      setEditingBanner(true);
                    }}
                    aria-label="Edit judul dashboard"
                    title="Ubah judul dashboard"
                    className="rounded p-1 text-text-secondary transition-colors hover:bg-slate-100 hover:text-text-primary"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                {activeConnection ? (
                  <StatusBadge status={activeConnection.status} compact />
                ) : (
                  <StatusBadge status="disconnected" compact />
                )}
                <span>
                  Terhubung: <strong className="text-text-primary">{formatNumber(totalConnected)}</strong>{' '}
                  sheet
                </span>
                <span>•</span>
                <span>
                  Update terakhir:{' '}
                  <strong className="text-text-primary">
                    {activeConnection ? formatRelativeTime(activeConnection.lastSyncedAt) : 'Belum pernah'}
                  </strong>
                </span>
                {activeConnection?.autoSyncEnabled && nextSyncInSeconds !== null ? (
                  <>
                    <span>•</span>
                    <span className="font-medium text-primary tabular-nums">
                      Auto-sync {nextSyncInSeconds}d
                    </span>
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {connections.length > 0 ? (
              <>
                <div
                  className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5"
                  role="group"
                  aria-label="Mode tata letak dashboard"
                >
                  <button
                    type="button"
                    onClick={() => updateDashboardConfig({ layoutMode: 'split' })}
                    aria-pressed={dashboardConfig.layoutMode === 'split'}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      dashboardConfig.layoutMode === 'split'
                        ? 'bg-white text-text-primary shadow-xs'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>2 Panel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => updateDashboardConfig({ layoutMode: 'single' })}
                    aria-pressed={dashboardConfig.layoutMode === 'single'}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      dashboardConfig.layoutMode === 'single'
                        ? 'bg-white text-text-primary shadow-xs'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <Square className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>1 Panel</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setResetCounter((c) => c + 1)}
                  className="inline-flex min-h-8.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1 text-xs font-medium text-text-primary hover:bg-slate-50"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
                  <span>Reset</span>
                </button>

                <button
                  type="button"
                  onClick={() => void syncAllDashboardTargets('manual')}
                  disabled={isSyncing}
                  className="inline-flex min-h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3 py-1 text-xs font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{isSyncing ? 'Menyinkronkan…' : 'Sync Semua'}</span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        {/* Slim Compact Metrics Bar */}
        {connections.length > 0 ? (
          <div className="grid grid-cols-2 gap-2.5 border-t border-border pt-3 lg:grid-cols-4">
            <div className="rounded-lg bg-background px-3 py-2">
              <p className="truncate text-[11px] font-semibold text-text-secondary uppercase">
                {leftTarget.config.title}
              </p>
              <p className="mt-0.5 text-base font-bold text-text-primary tabular-nums">
                {formatNumber(leftFilteredCount !== null ? leftFilteredCount : leftTotal)}{' '}
                <span className="text-[11px] font-normal text-text-secondary">baris</span>
              </p>
            </div>

            <div className="rounded-lg bg-background px-3 py-2">
              <p className="truncate text-[11px] font-semibold text-text-secondary uppercase">
                {rightTarget.config.title}
              </p>
              <p className="mt-0.5 text-base font-bold text-text-primary tabular-nums">
                {formatNumber(rightFilteredCount !== null ? rightFilteredCount : rightTotal)}{' '}
                <span className="text-[11px] font-normal text-text-secondary">baris</span>
              </p>
            </div>

            <div className="rounded-lg bg-background px-3 py-2">
              <p className="truncate text-[11px] font-semibold text-text-secondary uppercase">
                Sinkronisasi Terakhir
              </p>
              <p className="mt-0.5 truncate text-xs font-semibold text-text-primary">
                {formatDateTime(activeConnection?.lastSyncedAt ?? null)}
              </p>
            </div>

            <div className="rounded-lg bg-background px-3 py-2">
              <p className="truncate text-[11px] font-semibold text-text-secondary uppercase">
                Urutan Default
              </p>
              <p className="mt-0.5 truncate text-xs font-semibold text-primary">
                Tanggal Terbaru di Atas ↓
              </p>
            </div>
          </div>
        ) : null}
      </section>

      {connections.length === 0 ? (
        <EmptyState
          icon={Link2}
          title="Belum ada Google Spreadsheet yang terhubung"
          description="Tempel URL Google Spreadsheet publik Anda untuk mulai memantau tiket eskalasi dan mutasi secara live dengan sinkronisasi otomatis setiap 15 detik."
          action={
            <Link
              to="/settings?tab=spreadsheet"
              className="inline-flex min-h-10.5 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Hubungkan Google Spreadsheet</span>
            </Link>
          }
        />
      ) : (
        <>
          {/* Dual / Single Live Monitoring Panels */}
          <div
            className={`grid grid-cols-1 gap-4 ${
              dashboardConfig.layoutMode === 'split' ? 'xl:grid-cols-2' : ''
            }`}
          >
            <MonitoringPanel
              panelIndex={0}
              target={leftTarget}
              resetSignal={resetCounter}
              onFilteredCountChange={setLeftFilteredCount}
            />

            {dashboardConfig.layoutMode === 'split' ? (
              <MonitoringPanel
                panelIndex={1}
                target={rightTarget}
                resetSignal={resetCounter}
                onFilteredCountChange={setRightFilteredCount}
              />
            ) : null}
          </div>

          {/* Collapsible Connections & Sync Activity Strip */}
          <section
            aria-label="Koneksi dan aktivitas sinkronisasi terbaru"
            className="rounded-xl border border-border bg-white shadow-xs"
          >
            <button
              type="button"
              onClick={() => setShowActivityDrawer((prev) => !prev)}
              aria-expanded={showActivityDrawer}
              className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-slate-50"
            >
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="text-xs font-semibold text-text-primary sm:text-sm">
                  Koneksi Terhubung ({connections.length}) &amp; Aktivitas Sinkronisasi Terbaru (
                  {syncLogs.length})
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-text-secondary">
                <span>{showActivityDrawer ? 'Sembunyikan' : 'Tampilkan'}</span>
                {showActivityDrawer ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>

            {showActivityDrawer ? (
              <div className="grid grid-cols-1 gap-6 border-t border-border p-4 xl:grid-cols-12">
                {/* Connected Spreadsheets Overview */}
                <div className="min-w-0 space-y-2 xl:col-span-5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                      Spreadsheet Terhubung
                    </h3>
                    <Link
                      to="/settings?tab=spreadsheet"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      <span>Kelola Koneksi</span>
                    </Link>
                  </div>

                  <div className="divide-y divide-slate-200 rounded-lg border border-border">
                    {connections.map((conn) => {
                      const isActive = conn.id === activeConnection?.id;
                      const tab =
                        conn.worksheets.find((w) => w.id === conn.activeWorksheetId) ??
                        conn.worksheets[0];

                      return (
                        <div
                          key={conn.id}
                          className={`p-3 ${isActive ? 'bg-primary/3' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-text-primary">
                                {conn.title}
                              </p>
                              <p className="mt-0.5 truncate text-[11px] text-text-secondary">
                                Tab: {tab?.title ?? 'Sheet 1'} • {formatNumber(conn.lastRecordCount)}{' '}
                                baris • {conn.syncIntervalSeconds}d
                              </p>
                            </div>
                            <StatusBadge status={conn.status} compact />
                          </div>

                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {!isActive ? (
                              <button
                                type="button"
                                onClick={() => selectConnection(conn.id)}
                                className="inline-flex h-7 items-center rounded border border-border bg-white px-2 text-[11px] font-medium text-text-primary hover:bg-slate-50"
                              >
                                Aktifkan
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => {
                                selectConnection(conn.id);
                                navigate('/viewer');
                              }}
                              className="inline-flex h-7 items-center gap-1 rounded bg-primary px-2 text-[11px] font-medium text-white hover:bg-blue-700"
                            >
                              <Table2 className="h-3 w-3" aria-hidden="true" />
                              <span>Data Viewer</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void syncConnectionNow(conn.id, 'manual')}
                              disabled={isSyncing}
                              className="inline-flex h-7 items-center gap-1 rounded border border-border bg-white px-2 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                            >
                              <RefreshCw className="h-3 w-3" aria-hidden="true" />
                              <span>Sync</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Recent Synchronization Activity */}
                <div className="min-w-0 space-y-2 xl:col-span-7">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                      Aktivitas Sinkronisasi Terbaru
                    </h3>
                    <Link
                      to="/viewer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <span>Buka Data Viewer</span>
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </Link>
                  </div>

                  {syncLogs.length === 0 ? (
                    <p className="rounded-lg border border-border py-6 text-center text-xs text-text-secondary">
                      Belum ada riwayat sinkronisasi.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 rounded-lg border border-border">
                      {syncLogs.slice(0, 6).map((log) => (
                        <div
                          key={log.id}
                          className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex h-2 w-2 rounded-full ${
                                  log.status === 'success' ? 'bg-success' : 'bg-danger'
                                }`}
                                aria-hidden="true"
                              />
                              <span className="truncate text-xs font-semibold text-text-primary">
                                {log.spreadsheetTitle}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                                {log.worksheetTitle}
                              </span>
                              <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-text-secondary">
                                {TRIGGER_LABELS[log.trigger]}
                              </span>
                            </div>
                            {log.errorMessage ? (
                              <p className="mt-0.5 text-[11px] text-danger">{log.errorMessage}</p>
                            ) : null}
                          </div>

                          <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-text-secondary tabular-nums">
                            <span>{formatNumber(log.recordsCount)} baris</span>
                            <span>{log.durationMs} ms</span>
                            <span>{formatDateTime(log.synchronizedAt)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}

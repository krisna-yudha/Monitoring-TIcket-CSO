import { useId, useState, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ExternalLink,
  Info,
  Link2,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Table2,
  Unplug,
} from 'lucide-react';
import { SyncErrorBanner } from '../components/spreadsheet/SyncErrorBanner';
import { WorksheetSelector } from '../components/spreadsheet/WorksheetSelector';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { StatusBadge } from '../components/ui/StatusBadge';
import { useSpreadsheet } from '../context/SpreadsheetContext';
import { SAMPLE_PUBLIC_SHEET_URL } from '../services/spreadsheet';
import { formatDateTime, formatNumber } from '../utils/formatters';

const INTERVAL_PRESETS = [10, 15, 30, 60] as const;

export function IntegrationPage() {
  const navigate = useNavigate();
  const {
    isBackendMode,
    connections,
    activeConnection,
    settings,
    isConnecting,
    isSyncing,
    nextSyncInSeconds,
    connectError,
    clearConnectError,
    connectSpreadsheet,
    selectConnection,
    syncConnectionNow,
    updateConnectionSyncConfig,
    disconnectSpreadsheet,
  } = useSpreadsheet();

  const urlInputId = useId();
  const intervalInputId = useId();
  const activeIntervalId = useId();

  const [urlInput, setUrlInput] = useState('');
  const [initialInterval, setInitialInterval] = useState<number>(
    settings.defaultSyncIntervalSeconds,
  );
  const [disconnectTargetId, setDisconnectTargetId] = useState<string | null>(null);

  const handleConnectSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    const ok = await connectSpreadsheet(urlInput, { syncIntervalSeconds: initialInterval });
    if (ok) {
      setUrlInput('');
    }
  };

  const handleUseSampleSheet = async () => {
    setUrlInput(SAMPLE_PUBLIC_SHEET_URL);
    await connectSpreadsheet(SAMPLE_PUBLIC_SHEET_URL, { syncIntervalSeconds: initialInterval });
  };

  const requestDisconnect = (connectionId: string) => {
    if (!settings.confirmBeforeDisconnect) {
      disconnectSpreadsheet(connectionId);
      return;
    }
    setDisconnectTargetId(connectionId);
  };

  const targetToDisconnect = connections.find((c) => c.id === disconnectTargetId) ?? null;

  return (
    <div className="space-y-6">
      {/* Connect New Google Spreadsheet Card */}
      <section
        aria-label="Hubungkan Google Spreadsheet"
        className="rounded-xl border border-border bg-white p-5 shadow-xs"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-text-primary">
              Hubungkan Google Spreadsheet via URL
            </h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Aplikasi akan mengekstrak Spreadsheet ID &amp; GID worksheet serta menarik data CSV secara langsung.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleUseSampleSheet()}
            disabled={isConnecting}
            className="inline-flex min-h-9 shrink-0 items-center gap-1.5 self-start rounded-lg border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Coba Public Google Sheet (Live)</span>
          </button>
        </div>

        <form onSubmit={handleConnectSubmit} className="mt-4 space-y-4">
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            <div className="lg:col-span-9">
              <label
                htmlFor={urlInputId}
                className="mb-1.5 block text-xs font-medium text-slate-600"
              >
                URL Google Spreadsheet Publik *
              </label>
              <div className="relative">
                <Link2
                  className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  id={urlInputId}
                  type="url"
                  required
                  value={urlInput}
                  onChange={(e) => {
                    setUrlInput(e.target.value);
                    if (connectError) clearConnectError();
                  }}
                  placeholder="https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit#gid=0"
                  className="min-h-10.5 w-full rounded-lg border border-border bg-white py-2 pr-3 pl-9 text-sm text-text-primary placeholder:text-slate-400 focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor={intervalInputId}
                className="mb-1.5 block text-xs font-medium text-slate-600"
              >
                Interval Auto-Sync (detik)
              </label>
              <div className="flex gap-2">
                <input
                  id={intervalInputId}
                  type="number"
                  min={5}
                  max={3600}
                  value={initialInterval}
                  onChange={(e) => setInitialInterval(Math.max(5, Number(e.target.value) || 15))}
                  className="min-h-10.5 w-24 rounded-lg border border-border bg-white px-3 py-2 text-sm font-medium text-text-primary tabular-nums focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                />
                <button
                  type="submit"
                  disabled={isConnecting}
                  className="inline-flex min-h-10.5 flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-primary"
                >
                  {isConnecting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                      <span>Menghubungkan…</span>
                    </>
                  ) : (
                    <span>Connect</span>
                  )}
                </button>
              </div>
            </div>
          </div>

          {connectError ? (
            <SyncErrorBanner
              error={connectError}
              isRetrying={isConnecting}
              onDismiss={clearConnectError}
            />
          ) : null}
        </form>

        {/* Format & CORS Quick Guide */}
        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-border pt-4 text-xs text-text-secondary md:grid-cols-2">
          <div className="flex items-start gap-2.5 rounded-lg bg-background p-3">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />
            <div>
              <p className="font-semibold text-text-primary">Format URL yang Didukung</p>
              <p className="mt-0.5 leading-relaxed">
                Tautan standar (<code className="text-[11px]">/spreadsheets/d/ID/edit#gid=0</code>),
                tautan CSV Export, tautan GViz (<code className="text-[11px]">/gviz/tq?tqx=out:csv</code>),
                serta tautan Publish to the web (<code className="text-[11px]">/d/e/ID/pubhtml</code>).
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-lg bg-background p-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div>
              <p className="font-semibold text-text-primary">Syarat Akses Tanpa Backend &amp; CORS</p>
              <p className="mt-0.5 leading-relaxed">
                Spreadsheet harus disetel ke{' '}
                <strong className="text-text-primary">Anyone with the link → Viewer</strong> atau{' '}
                <strong className="text-text-primary">Publish to the web</strong>. Spreadsheet privat
                mengalihkan ke login Google yang diblokir CORS oleh browser.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Active Connection Management */}
      {activeConnection ? (
        <section
          aria-label="Manajemen koneksi spreadsheet aktif"
          className="rounded-xl border border-border bg-white p-5 shadow-xs space-y-5"
        >
          <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-base font-semibold text-text-primary">
                  {activeConnection.title}
                </h2>
                <StatusBadge status={activeConnection.status} />
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-secondary">
                <span className="font-mono">ID: {activeConnection.spreadsheetId}</span>
                <span>•</span>
                <span>{formatNumber(activeConnection.lastRecordCount)} baris terakhir</span>
                <span>•</span>
                <span>Sinkronisasi: {formatDateTime(activeConnection.lastSyncedAt)}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={activeConnection.originalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-slate-50"
              >
                <span>Buka Sheet</span>
                <ExternalLink className="h-3.5 w-3.5 text-text-secondary" aria-hidden="true" />
              </a>

              <Link
                to="/viewer"
                className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Buka Data Viewer</span>
              </Link>
            </div>
          </div>

          {activeConnection.lastError ? (
            <SyncErrorBanner
              error={activeConnection.lastError}
              preservingCachedData={activeConnection.lastSyncedAt !== null}
              isRetrying={isSyncing}
              onRetry={() => void syncConnectionNow(activeConnection.id, 'manual')}
            />
          ) : null}

          {/* Worksheet Selector */}
          <WorksheetSelector connection={activeConnection} />

          {/* Synchronization Controls */}
          <div className="rounded-xl border border-border bg-background p-4 space-y-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-text-primary">
                  Pengaturan Auto-Synchronization
                </h3>
                <p className="text-xs text-text-secondary">
                  Default 15 detik. Polling dihentikan otomatis saat halaman tidak aktif atau koneksi diputus.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateConnectionSyncConfig(activeConnection.id, {
                      autoSyncEnabled: !activeConnection.autoSyncEnabled,
                    })
                  }
                  className={`inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    activeConnection.autoSyncEnabled
                      ? 'border-success/30 bg-emerald-50 text-green-700 hover:bg-emerald-100'
                      : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {activeConnection.autoSyncEnabled ? (
                    <>
                      <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        Auto-Sync Aktif
                        {nextSyncInSeconds !== null ? ` (${nextSyncInSeconds}d)` : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Aktifkan Auto-Sync</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void syncConnectionNow(activeConnection.id, 'manual')}
                  disabled={isSyncing}
                  className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-text-primary hover:bg-slate-50 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-primary ${isSyncing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>Refresh Sekarang</span>
                </button>

                <button
                  type="button"
                  onClick={() => requestDisconnect(activeConnection.id)}
                  className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-danger hover:bg-red-50"
                >
                  <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Disconnect</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <label htmlFor={activeIntervalId} className="text-xs font-medium text-slate-600">
                Interval:
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {INTERVAL_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() =>
                      updateConnectionSyncConfig(activeConnection.id, {
                        syncIntervalSeconds: sec,
                      })
                    }
                    className={`min-h-8 rounded-md border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                      activeConnection.syncIntervalSeconds === sec
                        ? 'border-primary bg-primary text-white'
                        : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {sec}d
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  id={activeIntervalId}
                  type="number"
                  min={5}
                  max={3600}
                  value={activeConnection.syncIntervalSeconds}
                  onChange={(e) =>
                    updateConnectionSyncConfig(activeConnection.id, {
                      syncIntervalSeconds: Math.max(5, Number(e.target.value) || 15),
                    })
                  }
                  className="min-h-8.5 w-20 rounded-md border border-border bg-white px-2.5 py-1 text-xs font-medium text-text-primary tabular-nums focus:border-primary focus:outline-hidden"
                />
                <span className="text-xs text-text-secondary">detik (min. 5d)</span>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* All Connected Spreadsheets Table */}
      {connections.length > 0 ? (
        <section
          aria-label="Semua koneksi spreadsheet"
          className="rounded-xl border border-border bg-white shadow-xs"
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold text-text-primary">
              Daftar Koneksi Tersimpan ({connections.length})
            </h2>
            <span className="inline-flex items-center gap-1 text-xs text-text-secondary">
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBackendMode ? 'Tersimpan di database MariaDB' : 'Disimpan lokal di browser'}</span>
            </span>
          </div>

          <div className="divide-y divide-border">
            {connections.map((conn) => {
              const isActive = conn.id === activeConnection?.id;
              return (
                <div
                  key={conn.id}
                  className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-text-primary">{conn.title}</p>
                      <StatusBadge status={conn.status} compact />
                      {isActive ? (
                        <span className="rounded bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                          Aktif
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-text-secondary">
                      {conn.worksheets.length} worksheet • {formatNumber(conn.lastRecordCount)} baris
                      • Interval {conn.syncIntervalSeconds}d
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isActive ? (
                      <button
                        type="button"
                        onClick={() => selectConnection(conn.id)}
                        className="min-h-8.5 rounded-lg border border-border bg-white px-3 py-1 text-xs font-medium text-text-primary hover:bg-slate-50"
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
                      className="min-h-8.5 rounded-lg border border-border bg-white px-3 py-1 text-xs font-medium text-primary hover:bg-slate-50"
                    >
                      Buka Data
                    </button>
                    <button
                      type="button"
                      onClick={() => requestDisconnect(conn.id)}
                      className="min-h-8.5 rounded-lg border border-red-200 bg-white px-3 py-1 text-xs font-medium text-danger hover:bg-red-50"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <ConfirmDialog
        open={Boolean(targetToDisconnect)}
        title="Putuskan koneksi spreadsheet?"
        description={
          targetToDisconnect
            ? `Koneksi "${targetToDisconnect.title}" dan data cache sementaranya akan dihapus dari aplikasi ini. Google Spreadsheet asli Anda tidak terpengaruh.`
            : ''
        }
        confirmLabel="Ya, Disconnect"
        tone="danger"
        onCancel={() => setDisconnectTargetId(null)}
        onConfirm={() => {
          if (targetToDisconnect) {
            disconnectSpreadsheet(targetToDisconnect.id);
          }
          setDisconnectTargetId(null);
        }}
      />
    </div>
  );
}

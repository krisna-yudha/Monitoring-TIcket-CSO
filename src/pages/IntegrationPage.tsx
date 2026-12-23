import { useId, useState, type ClipboardEvent, type SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  ExternalLink,
  Info,
  Layers,
  Link2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
  Unplug,
  X,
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
    dashboardConfig,
    settings,
    isConnecting,
    isSyncing,
    nextSyncInSeconds,
    connectError,
    clearConnectError,
    connectSpreadsheet,
    connectMultipleSpreadsheets,
    selectConnection,
    syncConnectionNow,
    updateConnectionSyncConfig,
    disconnectSpreadsheet,
  } = useSpreadsheet();

  const urlInputId = useId();
  const intervalInputId = useId();
  const activeIntervalId = useId();
  const assignPanelsId = useId();

  const [isMultiMode, setIsMultiMode] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [multiUrls, setMultiUrls] = useState<string[]>(['', '']);
  const [assignToDualPanels, setAssignToDualPanels] = useState(false);
  const [batchNotice, setBatchNotice] = useState<{
    succeededTitles: string[];
    failedErrors: Record<string, string>;
  } | null>(null);
  const [initialInterval, setInitialInterval] = useState<number>(
    settings.defaultSyncIntervalSeconds,
  );
  const [disconnectTargetId, setDisconnectTargetId] = useState<string | null>(null);

  const filledMultiCount = multiUrls.map((u) => u.trim()).filter(Boolean).length;

  const enableMultiMode = () => {
    setIsMultiMode(true);
    setMultiUrls((prev) => {
      const first = urlInput.trim() || prev[0] || '';
      const second = prev[1] || '';
      return [first, second, ...prev.slice(2)];
    });
    setAssignToDualPanels(
      connections.length === 0 ||
        (!dashboardConfig.panels[0].connectionId && !dashboardConfig.panels[1].connectionId),
    );
    setBatchNotice(null);
    if (connectError) clearConnectError();
  };

  const disableMultiMode = () => {
    setIsMultiMode(false);
    setUrlInput((prev) => multiUrls[0]?.trim() || prev);
    setBatchNotice(null);
    if (connectError) clearConnectError();
  };

  const handleMultiUrlChange = (index: number, value: string) => {
    setMultiUrls((prev) => prev.map((item, idx) => (idx === index ? value : item)));
    setBatchNotice(null);
    if (connectError) clearConnectError();
  };

  const handleUrlPaste = (e: ClipboardEvent<HTMLInputElement>, targetIndex?: number) => {
    const rawText = e.clipboardData?.getData('text') ?? '';
    const extracted = rawText
      .split(/[\r\n\s]+/)
      .map((part) => part.trim())
      .filter((part) => /^https?:\/\//i.test(part));

    if (extracted.length < 2) return;

    e.preventDefault();
    const capped = extracted.slice(0, 10);
    setIsMultiMode(true);
    setAssignToDualPanels(
      connections.length === 0 ||
        (!dashboardConfig.panels[0].connectionId && !dashboardConfig.panels[1].connectionId),
    );
    setBatchNotice(null);
    if (connectError) clearConnectError();

    if (typeof targetIndex === 'number') {
      setMultiUrls((prev) => {
        const next = [...prev];
        next.splice(targetIndex, 1, ...capped);
        const cleaned = next.slice(0, 10);
        return cleaned.length >= 2 ? cleaned : [...cleaned, ''];
      });
    } else {
      setMultiUrls(capped.length >= 2 ? capped : [...capped, '']);
    }
  };

  const handleConnectSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isMultiMode) {
      const ok = await connectSpreadsheet(urlInput, { syncIntervalSeconds: initialInterval });
      if (ok) {
        setUrlInput('');
      }
      return;
    }

    const res = await connectMultipleSpreadsheets(multiUrls, {
      syncIntervalSeconds: initialInterval,
      assignToDualPanels,
    });

    if (res.results.length === 0) return;

    if (res.failureCount === 0) {
      setMultiUrls(['', '']);
      setBatchNotice(null);
      return;
    }

    const succeededTitles = res.results
      .filter((item) => item.ok && item.connection)
      .map((item) => item.connection!.title);
    const failedUrls: string[] = [];
    const failedErrors: Record<string, string> = {};
    for (const item of res.results) {
      if (!item.ok) {
        failedUrls.push(item.url);
        if (item.error?.message) {
          failedErrors[item.url] = item.error.message;
        }
      }
    }

    setMultiUrls(failedUrls.length >= 2 ? failedUrls : [...failedUrls, '']);
    setBatchNotice({ succeededTitles, failedErrors });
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
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-text-primary">
              Hubungkan Google Spreadsheet via URL
            </h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Aplikasi akan mengekstrak Spreadsheet ID &amp; GID worksheet serta menarik data CSV secara langsung.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <div
              className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5"
              role="group"
              aria-label="Mode input URL spreadsheet"
            >
              <button
                type="button"
                onClick={disableMultiMode}
                aria-pressed={!isMultiMode}
                className={`inline-flex min-h-8 items-center rounded-md px-2.5 text-xs font-medium transition-colors ${
                  !isMultiMode
                    ? 'bg-white text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                1 Link
              </button>
              <button
                type="button"
                onClick={enableMultiMode}
                aria-pressed={isMultiMode}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
                  isMultiMode
                    ? 'bg-white text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Multiple Connect</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleUseSampleSheet()}
              disabled={isConnecting}
              className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-60"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Coba Public Google Sheet (Live)</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleConnectSubmit} className="mt-4 space-y-4">
          {!isMultiMode ? (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <div className="lg:col-span-9">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={urlInputId}
                    className="block text-xs font-medium text-slate-600"
                  >
                    URL Google Spreadsheet Publik *
                  </label>
                  <button
                    type="button"
                    onClick={enableMultiMode}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hubungkan 2 link sekaligus</span>
                  </button>
                </div>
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
                    onPaste={(e) => handleUrlPaste(e)}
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
          ) : (
            <div className="space-y-3 rounded-xl border border-primary/20 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-text-primary">
                    Multiple Connect ({filledMultiCount} dari {multiUrls.length} link diisi)
                  </p>
                  <p className="text-[11px] text-text-secondary">
                    Masukkan 2 link Google Spreadsheet sekaligus (atau tempel langsung beberapa link baris baru).
                  </p>
                </div>
                {multiUrls.length < 10 ? (
                  <button
                    type="button"
                    onClick={() => setMultiUrls((prev) => [...prev, ''])}
                    className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-primary hover:bg-slate-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Link</span>
                  </button>
                ) : null}
              </div>

              <div className="space-y-2.5">
                {multiUrls.map((urlValue, idx) => {
                  const rowError = urlValue.trim()
                    ? batchNotice?.failedErrors[urlValue.trim()]
                    : undefined;
                  return (
                    <div key={idx} className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-white text-xs font-semibold text-text-secondary tabular-nums">
                          #{idx + 1}
                        </span>
                        <div className="relative min-w-0 flex-1">
                          <Link2
                            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-text-secondary"
                            aria-hidden="true"
                          />
                          <input
                            type="url"
                            aria-label={`URL Google Spreadsheet #${idx + 1}`}
                            value={urlValue}
                            onChange={(e) => handleMultiUrlChange(idx, e.target.value)}
                            onPaste={(e) => handleUrlPaste(e, idx)}
                            placeholder={`Link Google Spreadsheet #${idx + 1} (https://docs.google.com/spreadsheets/d/.../edit#gid=0)`}
                            className={`min-h-10 w-full rounded-lg border bg-white py-2 pr-8 pl-9 text-sm text-text-primary placeholder:text-slate-400 focus:outline-hidden focus:ring-2 ${
                              rowError
                                ? 'border-red-300 focus:border-danger focus:ring-danger/20'
                                : 'border-border focus:border-primary focus:ring-primary/20'
                            }`}
                          />
                          {urlValue ? (
                            <button
                              type="button"
                              onClick={() => handleMultiUrlChange(idx, '')}
                              aria-label={`Kosongkan Link #${idx + 1}`}
                              className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-text-secondary hover:bg-slate-100 hover:text-text-primary"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                        {multiUrls.length > 2 ? (
                          <button
                            type="button"
                            onClick={() =>
                              setMultiUrls((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                            }
                            aria-label={`Hapus Link #${idx + 1}`}
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-white text-text-secondary hover:border-red-200 hover:bg-red-50 hover:text-danger"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                      {rowError ? (
                        <p className="pl-10 text-xs text-danger">{rowError}</p>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                <label
                  htmlFor={assignPanelsId}
                  className="inline-flex cursor-pointer items-center gap-2 text-xs text-text-primary"
                >
                  <input
                    id={assignPanelsId}
                    type="checkbox"
                    checked={assignToDualPanels}
                    onChange={(e) => setAssignToDualPanels(e.target.checked)}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  />
                  <span>Pasang Link #1 &amp; Link #2 langsung ke Panel Kiri / Kanan Dashboard</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor={intervalInputId} className="text-xs font-medium text-slate-600">
                    Interval:
                  </label>
                  <input
                    id={intervalInputId}
                    type="number"
                    min={5}
                    max={3600}
                    value={initialInterval}
                    onChange={(e) => setInitialInterval(Math.max(5, Number(e.target.value) || 15))}
                    className="min-h-10 w-20 rounded-lg border border-border bg-white px-2.5 py-2 text-sm font-medium text-text-primary tabular-nums focus:border-primary focus:outline-hidden focus:ring-2 focus:ring-primary/20"
                  />
                  <span className="text-xs text-text-secondary">detik</span>
                  <button
                    type="submit"
                    disabled={isConnecting || filledMultiCount === 0}
                    className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white shadow-xs transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {isConnecting ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                        <span>Menghubungkan…</span>
                      </>
                    ) : (
                      <span>
                        {filledMultiCount > 1
                          ? `Connect ${filledMultiCount} Link`
                          : 'Connect Semua Link'}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}

          {batchNotice && batchNotice.succeededTitles.length > 0 ? (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800"
            >
              <strong>{batchNotice.succeededTitles.length} link berhasil terhubung</strong> (
              {batchNotice.succeededTitles.join(', ')}). Perbaiki atau hapus link yang gagal di atas lalu kirim ulang.
            </div>
          ) : null}

          {connectError ? (
            <SyncErrorBanner
              error={connectError}
              isRetrying={isConnecting}
              onDismiss={() => {
                clearConnectError();
                setBatchNotice(null);
              }}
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

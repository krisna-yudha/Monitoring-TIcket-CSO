import { AlertCircle, AlertTriangle, RefreshCw, ShieldAlert, X } from 'lucide-react';
import type { SpreadsheetErrorDetails } from '../../types/spreadsheet';
import { formatDateTime } from '../../utils/formatters';

interface SyncErrorBannerProps {
  error: SpreadsheetErrorDetails;
  preservingCachedData?: boolean;
  isRetrying?: boolean;
  onRetry?: () => void;
  onDismiss?: () => void;
}

export function SyncErrorBanner({
  error,
  preservingCachedData = false,
  isRetrying = false,
  onRetry,
  onDismiss,
}: SyncErrorBannerProps) {
  const isWarningMode = preservingCachedData;

  return (
    <div
      role="alert"
      className={`rounded-xl border p-4 ${
        isWarningMode
          ? 'border-amber-200 bg-amber-50/90 text-text-primary'
          : 'border-red-200 bg-red-50/90 text-text-primary'
      }`}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {isWarningMode ? (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden="true" />
          ) : (
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden="true" />
          )}

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm font-semibold text-text-primary">{error.message}</p>
              <span className="rounded-md bg-white/80 px-2 py-0.5 font-mono text-[11px] font-medium text-text-secondary ring-1 ring-slate-200">
                {error.code}
                {error.httpStatus ? ` • HTTP ${error.httpStatus}` : ''}
              </span>
            </div>

            <p className="text-xs leading-relaxed text-slate-600">{error.details}</p>

            {isWarningMode ? (
              <p className="text-xs font-medium text-amber-700">
                Data sinkronisasi terakhir yang berhasil tetap dipertahankan dan ditampilkan di bawah.
              </p>
            ) : null}

            {error.corsSuspected ? (
              <div className="mt-2 rounded-lg border border-slate-200/80 bg-white/85 p-3 text-xs text-slate-600">
                <div className="flex items-center gap-1.5 font-semibold text-text-primary">
                  <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
                  <span>Diagnosis Keterbatasan Akses / CORS Browser</span>
                </div>
                <ul className="mt-1.5 list-disc space-y-1 pl-4">
                  <li>
                    Pastikan akses Google Sheets disetel ke{' '}
                    <span className="font-medium text-text-primary">Anyone with the link → Viewer</span>{' '}
                    atau gunakan <span className="font-medium text-text-primary">File → Share → Publish to the web</span>.
                  </li>
                  <li>
                    Spreadsheet privat memicu redirect ke halaman login Google yang tidak menyertakan header{' '}
                    <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">Access-Control-Allow-Origin</code>,
                    sehingga browser memblokir fetch langsung tanpa backend.
                  </li>
                  <li>
                    Periksa ekstensi pemblokir tracker/iklan atau firewall jaringan yang mungkin memutus akses ke{' '}
                    <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">docs.google.com</code>.
                  </li>
                </ul>
              </div>
            ) : null}

            <p className="text-[11px] text-text-secondary">
              Waktu error: {formatDateTime(error.timestamp)}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 self-end sm:self-start">
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              disabled={isRetrying}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-medium text-text-primary shadow-xs transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRetrying ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Coba Lagi</span>
            </button>
          ) : null}
          {onDismiss ? (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Tutup pesan error"
              className="rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-white/70 hover:text-text-primary focus-visible:outline-2 focus-visible:outline-primary"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

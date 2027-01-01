import { PhoneCall, PhoneOff, X } from 'lucide-react';
import type { CxMyIconVoipSurveyRecord } from '../../types/spreadsheet';
import {
  CX_CALL_OUTCOME_LABELS,
  CX_CALL_STATUS_META,
} from '../../utils/cxLabels';
import { formatCallbackInputDisplay } from '../../utils/cxCallbackSchedule';
import { extractMyIconVoipSummaryItems } from '../../utils/cxMyIconVoipForm';

function formatDateTime(iso: string | null | undefined): string {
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

export function CxMyIconVoipDetailModal({
  open,
  survey,
  onClose,
}: {
  open: boolean;
  survey: CxMyIconVoipSurveyRecord | null;
  onClose: () => void;
}) {
  if (!open || !survey) return null;

  const items = extractMyIconVoipSummaryItems(survey);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-[2px] sm:p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mv-detail-title"
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border bg-slate-50 px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-blue-700">
                {survey.idPermohonan}
              </span>
              <span className="rounded border border-border bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-text-secondary">
                ID Pel: {survey.idPelanggan}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  CX_CALL_STATUS_META[survey.callStatus].badgeClass
                }`}
              >
                {CX_CALL_STATUS_META[survey.callStatus].label}
              </span>
            </div>
            <h2
              id="mv-detail-title"
              className="mt-1.5 truncate text-base font-bold text-text-primary"
            >
              Detail Survei MyICON+ &amp; VoIP — {survey.customerName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail survei"
            className="rounded-lg p-1.5 text-text-secondary hover:bg-slate-200/70 hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-slate-50/70 p-3.5 sm:grid-cols-2">
            <div>
              <span className="text-[11px] text-text-secondary">Nama Pelanggan</span>
              <p className="font-semibold text-text-primary">{survey.customerName}</p>
            </div>
            <div>
              <span className="text-[11px] text-text-secondary">No Telepon</span>
              <p className="font-mono font-medium text-text-primary">{survey.customerPhone}</p>
            </div>
            <div>
              <span className="text-[11px] text-text-secondary">SBU</span>
              <p className="font-medium text-text-primary">{survey.sbu}</p>
            </div>
            <div>
              <span className="text-[11px] text-text-secondary">Agen CX</span>
              <p className="font-medium text-text-primary">{survey.agentName || '-'}</p>
            </div>
            <div>
              <span className="text-[11px] text-text-secondary">Status Sambungan</span>
              <p className="mt-0.5 inline-flex items-center gap-1 font-medium text-text-primary">
                {survey.callOutcome === 'tersambung' ? (
                  <PhoneCall className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <PhoneOff className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                )}
                <span>
                  {survey.callOutcome
                    ? (CX_CALL_OUTCOME_LABELS[survey.callOutcome] ?? survey.callOutcome)
                    : '-'}
                </span>
              </p>
            </div>
            <div>
              <span className="text-[11px] text-text-secondary">Waktu Disimpan</span>
              <p className="font-medium text-text-primary">
                {formatDateTime(survey.formUpdatedAt || survey.formSubmittedAt)}
              </p>
            </div>
            {survey.callbackAt ? (
              <div className="sm:col-span-2">
                <span className="text-[11px] text-text-secondary">Jadwal Callback</span>
                <p className="font-medium text-amber-700">
                  {formatCallbackInputDisplay(survey.callbackAt)}
                </p>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2 rounded-xl border border-border bg-white p-3.5 sm:grid-cols-2">
            {items.map((item) => (
              <div
                key={item.label}
                className={
                  item.label.includes('Tindak Lanjut') ||
                  item.label.includes('Keterangan') ||
                  item.label.includes('Saran') ||
                  item.label.includes('Detail')
                    ? 'sm:col-span-2'
                    : ''
                }
              >
                <span className="text-[11px] text-text-secondary">{item.label}</span>
                <p className="font-medium wrap-break-word text-text-primary">{item.value}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="flex justify-end border-t border-border bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9.5 items-center rounded-lg border border-border bg-white px-4 text-xs font-medium text-text-primary hover:bg-slate-50"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

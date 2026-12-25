import { useEffect, useState } from 'react';
import { Check, Copy, Phone, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import type { CxTicketRecord, SpreadsheetColumn } from '../../types/spreadsheet';
import {
  CX_CALL_OUTCOME_LABELS,
  CX_CALL_STATUS_META,
  CX_CONFORMITY_META,
  CX_SERVICE_TYPE_LABELS,
  classifyCxTicketSource,
  extractTicketBasicInfo,
  formatSafeCustomerName,
  isMaskedPhoneValue,
} from '../../utils/cxLabels';
import { formatDateTime } from '../../utils/formatters';
import { extractAktivasiSummaryItems } from '../../utils/cxAktivasiForm';
import { extractGangguanSummaryItems } from '../../utils/cxGangguanForm';

interface CxTicketDetailModalProps {
  open: boolean;
  ticket: CxTicketRecord | null;
  columns: SpreadsheetColumn[];
  showSubmittedSummary?: boolean;
  onClose: () => void;
}

export function CxTicketDetailModal({
  open,
  ticket,
  columns,
  showSubmittedSummary = false,
  onClose,
}: CxTicketDetailModalProps) {
  const { showToast } = useToast();
  const [copiedPhone, setCopiedPhone] = useState(false);

  useEffect(() => {
    setCopiedPhone(false);
  }, [ticket?.id]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !ticket) return null;

  const fallbackCols: SpreadsheetColumn[] =
    columns.length > 0
      ? columns
      : Object.keys(ticket.cells).map((key, idx) => ({
          key,
          label: key,
          rawLabel: key,
          index: idx,
          isUnnamed: false,
        }));

  const sourceInfo = classifyCxTicketSource(ticket);
  const basicInfo = extractTicketBasicInfo(ticket, fallbackCols);
  const safeCustomerName = formatSafeCustomerName(ticket);
  const hasCallablePhone = Boolean(
    ticket.customerPhone && !isMaskedPhoneValue(ticket.customerPhone),
  );

  const handleCopyPhone = async () => {
    if (!ticket.customerPhone || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(ticket.customerPhone);
      setCopiedPhone(true);
      showToast({ title: 'Nomor disalin', description: ticket.customerPhone, tone: 'info' });
      setTimeout(() => setCopiedPhone(false), 1200);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      data-testid="cx-ticket-detail-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cx-ticket-detail-title"
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border bg-slate-50 px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-blue-700">
                {sourceInfo.identifier}
              </span>
              <span className="rounded border border-border bg-white px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                {sourceInfo.idLabel}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  CX_CALL_STATUS_META[ticket.callStatus].badgeClass
                }`}
              >
                {CX_CALL_STATUS_META[ticket.callStatus].label}
              </span>
            </div>
            <h2
              id="cx-ticket-detail-title"
              className="mt-1 truncate text-base font-bold text-text-primary"
            >
              Detail Tiket — {safeCustomerName || sourceInfo.identifier}
            </h2>
            {ticket.assignedToName ? (
              <p className="text-xs text-text-secondary">Agent: {ticket.assignedToName}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail tiket"
            className="rounded-lg p-1.5 text-text-secondary hover:bg-slate-200 hover:text-text-primary"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {hasCallablePhone ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                  Nomor Customer
                </p>
                <p className="truncate font-mono text-sm font-bold text-text-primary">
                  {ticket.customerPhone}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <a
                  href={`tel:${ticket.customerPhone}`}
                  className="inline-flex h-8 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-white hover:bg-blue-700"
                >
                  <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Call</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopyPhone()}
                  aria-label="Salin nomor telepon"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border bg-white px-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  {copiedPhone ? (
                    <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          ) : null}

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {basicInfo.title}
            </h3>
            <div className="divide-y divide-border rounded-lg border border-border bg-background/50">
              {basicInfo.items.map((item) => (
                <div key={item.label} className="px-3 py-2">
                  <p className="text-[11px] font-medium text-text-secondary">{item.label}</p>
                  <p className="mt-0.5 text-xs font-medium wrap-break-word text-text-primary">
                    {item.value}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {showSubmittedSummary && ticket.formSubmittedAt ? (
            <div className="space-y-2 rounded-lg border border-border bg-slate-50/70 p-3.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
                Hasil Pengisian Konfirmasi
              </h3>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[11px] text-text-secondary">Layanan</span>
                  <p className="font-semibold text-text-primary">
                    {ticket.serviceType ? CX_SERVICE_TYPE_LABELS[ticket.serviceType] : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-text-secondary">Panggilan</span>
                  <p className="font-semibold text-text-primary">
                    {ticket.callOutcome ? CX_CALL_OUTCOME_LABELS[ticket.callOutcome] : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-text-secondary">Kesesuaian</span>
                  <p className="font-semibold text-text-primary">
                    {ticket.conformityStatus
                      ? CX_CONFORMITY_META[ticket.conformityStatus].label
                      : '—'}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-text-secondary">Waktu Submit</span>
                  <p className="font-semibold text-text-primary">
                    {formatDateTime(ticket.formUpdatedAt || ticket.formSubmittedAt)}
                  </p>
                </div>
              </div>
              {ticket.discrepancyReason ? (
                <div className="text-xs">
                  <span className="text-[11px] text-text-secondary">Temuan Ketidaksesuaian</span>
                  <p className="font-medium text-danger">{ticket.discrepancyReason}</p>
                </div>
              ) : null}
              {ticket.agentNotes ? (
                <div className="text-xs">
                  <span className="text-[11px] text-text-secondary">Catatan</span>
                  <p className="text-text-primary">{ticket.agentNotes}</p>
                </div>
              ) : null}
              {ticket.formAnswers ? (
                <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border pt-2 text-xs">
                  {(ticket.serviceType === 'new_activation' ||
                  ticket.formAnswers.formVersion === 'aktivasi_v1'
                    ? extractAktivasiSummaryItems(ticket.formAnswers)
                    : extractGangguanSummaryItems(ticket.formAnswers)
                  ).map((item) => (
                    <div
                      key={item.label}
                      className={
                        item.label.includes('Tindak Lanjut') ||
                        item.label.includes('Keterangan') ||
                        item.label.includes('Evaluasi') ||
                        item.label.includes('Saran') ||
                        item.label.includes('Detail')
                          ? 'col-span-2'
                          : ''
                      }
                    >
                      <span className="text-[11px] text-text-secondary">{item.label}</span>
                      <p className="font-medium wrap-break-word text-text-primary">{item.value}</p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Footer */}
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

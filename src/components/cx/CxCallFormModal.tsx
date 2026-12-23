import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { Check, Copy, Phone, Save, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxCallOutcome,
  CxCallStatus,
  CxConformityStatus,
  CxServiceType,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import {
  CX_CALL_OUTCOME_LABELS,
  CX_CALL_STATUS_META,
  CX_CONFORMITY_META,
  CX_SERVICE_TYPE_LABELS,
  detectDefaultServiceType,
} from '../../utils/cxLabels';

interface CxCallFormModalProps {
  open: boolean;
  ticket: CxTicketRecord | null;
  columns: SpreadsheetColumn[];
  canEdit: boolean;
  onClose: () => void;
  onSaved: (updated: CxTicketRecord) => void;
}

export function CxCallFormModal({
  open,
  ticket,
  columns,
  canEdit,
  onClose,
  onSaved,
}: CxCallFormModalProps) {
  const { showToast } = useToast();

  const serviceTypeId = useId();
  const callOutcomeId = useId();
  const conformityId = useId();
  const callStatusId = useId();
  const reasonId = useId();
  const callbackId = useId();
  const notesId = useId();

  const [serviceType, setServiceType] = useState<CxServiceType>('keluhan');
  const [callOutcome, setCallOutcome] = useState<CxCallOutcome>('tersambung');
  const [conformityStatus, setConformityStatus] = useState<CxConformityStatus>('sesuai');
  const [callStatus, setCallStatus] = useState<CxCallStatus>('completed');
  const [discrepancyReason, setDiscrepancyReason] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const [agentNotes, setAgentNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);

  useEffect(() => {
    if (!ticket) return;
    setServiceType(
      ticket.serviceType ??
        detectDefaultServiceType(ticket.sourceCategory, ticket.cells.col_0),
    );
    const initialOutcome = ticket.callOutcome ?? 'tersambung';
    setCallOutcome(initialOutcome);
    const initialConformity =
      ticket.conformityStatus ??
      (initialOutcome === 'tersambung' ? 'sesuai' : 'belum_terkonfirmasi');
    setConformityStatus(initialConformity);
    setCallStatus(
      ticket.formSubmittedAt
        ? ticket.callStatus
        : initialOutcome === 'tersambung'
          ? 'completed'
          : 'callback',
    );
    setDiscrepancyReason(ticket.discrepancyReason ?? '');
    setCallbackAt(ticket.callbackAt ?? '');
    setAgentNotes(ticket.agentNotes ?? '');
  }, [ticket]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !ticket) return null;

  const handleOutcomeChange = (nextOutcome: CxCallOutcome) => {
    setCallOutcome(nextOutcome);
    if (nextOutcome === 'tersambung') {
      if (conformityStatus === 'belum_terkonfirmasi') {
        setConformityStatus('sesuai');
      }
      setCallStatus('completed');
    } else {
      setConformityStatus('belum_terkonfirmasi');
      setCallStatus('callback');
    }
  };

  const handleConformityChange = (nextConformity: CxConformityStatus) => {
    setConformityStatus(nextConformity);
    if (nextConformity === 'belum_terkonfirmasi') {
      setCallStatus('callback');
    } else if (callOutcome === 'tersambung') {
      setCallStatus('completed');
    }
  };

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

  const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    try {
      const res = await apiClient.cxSubmitTicketForm(ticket.id, {
        serviceType,
        callOutcome,
        conformityStatus,
        callStatus,
        discrepancyReason: conformityStatus === 'tidak_sesuai' ? discrepancyReason : null,
        agentNotes,
        callbackAt: callStatus === 'callback' ? callbackAt || null : null,
      });
      showToast({
        title: ticket.formSubmittedAt ? 'Form call diperbarui' : 'Form call tersimpan',
        description: `${ticket.ticketNo || `Baris #${ticket.rowNumber}`} • ${CX_CALL_STATUS_META[res.ticket.callStatus].label}`,
        tone: 'success',
      });
      onSaved(res.ticket);
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan pengisian form call.';
      showToast({ title: 'Gagal menyimpan', description: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-3 sm:p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cx-call-form-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border bg-slate-50 px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-semibold text-blue-700">
                {ticket.ticketNo || `Baris #${ticket.rowNumber}`}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  CX_CALL_STATUS_META[ticket.callStatus].badgeClass
                }`}
              >
                {CX_CALL_STATUS_META[ticket.callStatus].label}
              </span>
              {ticket.sourceCategory ? (
                <span className="rounded border border-border bg-white px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                  {ticket.sourceCategory}
                </span>
              ) : null}
            </div>
            <h2
              id="cx-call-form-title"
              className="mt-1 truncate text-base font-bold text-text-primary"
            >
              {ticket.customerName || 'Detail Tiket & Form Call Customer'}
            </h2>
            <p className="text-xs text-text-secondary">
              Batch: {ticket.batchName ?? ticket.batchId}
              {ticket.assignedToName ? ` • Agent: ${ticket.assignedToName}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal form"
            className="rounded-lg p-1.5 text-text-secondary hover:bg-slate-200 hover:text-text-primary"
          >
            <X className="h-4.5 w-4.5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 divide-y divide-border overflow-y-auto lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left: Customer & Dynamic Excel Data */}
          <div className="space-y-4 p-5 lg:col-span-5">
            {ticket.customerPhone ? (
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
                Data Lengkap Dari Excel
              </h3>
              <div className="divide-y divide-border rounded-lg border border-border bg-background/50">
                {fallbackCols.map((col) => (
                  <div key={col.key} className="px-3 py-2">
                    <p className="text-[11px] font-medium text-text-secondary">{col.label}</p>
                    <p className="mt-0.5 text-xs font-medium wrap-break-word text-text-primary">
                      {ticket.cells[col.key] || <span className="text-slate-300">—</span>}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: CX Call Verification Form */}
          <form onSubmit={handleSubmit} className="flex flex-col justify-between p-5 lg:col-span-7">
            <div className="space-y-4">
              {!canEdit ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Mode baca saja: hanya Agent CX pemilik tiket ini atau Admin yang dapat mengubah form.
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={serviceTypeId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Jenis Layanan *
                  </label>
                  <select
                    id={serviceTypeId}
                    disabled={!canEdit}
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as CxServiceType)}
                    className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  >
                    {Object.entries(CX_SERVICE_TYPE_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={callOutcomeId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Status Panggilan *
                  </label>
                  <select
                    id={callOutcomeId}
                    disabled={!canEdit}
                    value={callOutcome}
                    onChange={(e) => handleOutcomeChange(e.target.value as CxCallOutcome)}
                    className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  >
                    {Object.entries(CX_CALL_OUTCOME_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={conformityId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Hasil Kesesuaian *
                  </label>
                  <select
                    id={conformityId}
                    disabled={!canEdit}
                    value={conformityStatus}
                    onChange={(e) => handleConformityChange(e.target.value as CxConformityStatus)}
                    className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  >
                    {Object.entries(CX_CONFORMITY_META).map(([val, meta]) => (
                      <option key={val} value={val}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={callStatusId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Status Antrean Bucket
                  </label>
                  <select
                    id={callStatusId}
                    disabled={!canEdit}
                    value={callStatus}
                    onChange={(e) => setCallStatus(e.target.value as CxCallStatus)}
                    className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  >
                    <option value="pending">Belum Dihubungi</option>
                    <option value="callback">Callback / Perlu Dihubungi Lagi</option>
                    <option value="completed">Selesai</option>
                  </select>
                </div>
              </div>

              {conformityStatus === 'tidak_sesuai' ? (
                <div>
                  <label
                    htmlFor={reasonId}
                    className="mb-1 block text-xs font-medium text-danger"
                  >
                    Alasan / Temuan Ketidaksesuaian *
                  </label>
                  <textarea
                    id={reasonId}
                    required
                    disabled={!canEdit}
                    rows={2}
                    value={discrepancyReason}
                    onChange={(e) => setDiscrepancyReason(e.target.value)}
                    placeholder="Jelaskan bagian keluhan atau new activation yang belum sesuai..."
                    className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm text-text-primary focus:border-danger focus:outline-hidden disabled:bg-slate-100"
                  />
                </div>
              ) : null}

              {callStatus === 'callback' || callOutcome === 'minta_callback' ? (
                <div>
                  <label
                    htmlFor={callbackId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Jadwal Callback (Opsional)
                  </label>
                  <input
                    id={callbackId}
                    type="datetime-local"
                    disabled={!canEdit}
                    value={callbackAt}
                    onChange={(e) => setCallbackAt(e.target.value)}
                    className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  />
                </div>
              ) : null}

              <div>
                <label htmlFor={notesId} className="mb-1 block text-xs font-medium text-slate-600">
                  Catatan Agent CX
                </label>
                <textarea
                  id={notesId}
                  disabled={!canEdit}
                  rows={3}
                  value={agentNotes}
                  onChange={(e) => setAgentNotes(e.target.value)}
                  placeholder="Ringkasan hasil call dengan customer..."
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-10 items-center rounded-lg border border-border bg-white px-4 py-2 text-sm font-medium text-text-primary hover:bg-slate-50"
              >
                Tutup
              </button>
              {canEdit ? (
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <Save className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {saving
                      ? 'Menyimpan…'
                      : ticket.formSubmittedAt
                        ? 'Simpan Perubahan'
                        : 'Simpan Hasil Call'}
                  </span>
                </button>
              ) : null}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

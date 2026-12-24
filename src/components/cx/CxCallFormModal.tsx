import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { PhoneCall, PhoneOff, Save, X } from 'lucide-react';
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
import { CxGangguanWizardForm } from './CxGangguanWizardForm';
import {
  CX_CALL_OUTCOME_LABELS,
  CX_CALL_STATUS_META,
  CX_SERVICE_TYPE_LABELS,
  classifyCxTicketSource,
  detectDefaultServiceType,
  formatSafeCustomerName,
} from '../../utils/cxLabels';

export type CallConnectionBranch = 'connected' | 'disconnected';

interface CxCallFormModalProps {
  open: boolean;
  ticket: CxTicketRecord | null;
  columns?: SpreadsheetColumn[];
  initialConnectionBranch?: CallConnectionBranch;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (updated: CxTicketRecord) => void;
}

const DISCONNECTED_OUTCOMES: Exclude<CxCallOutcome, 'tersambung'>[] = [
  'tidak_diangkat',
  'sibuk',
  'nomor_salah',
  'minta_callback',
];

type CallFormVariantKey =
  | 'connected:keluhan'
  | 'disconnected:keluhan'
  | 'connected:new_activation'
  | 'disconnected:new_activation';

const CALL_FORM_VARIANT_CONFIG: Record<
  CallFormVariantKey,
  {
    formTitle: string;
    conformityLabel: string;
    discrepancyPlaceholder: string;
    notesLabel: string;
    notesPlaceholder: string;
  }
> = {
  'connected:keluhan': {
    formTitle: 'Form Call Terhubung — Gangguan',
    conformityLabel: 'Hasil Kesesuaian Penanganan Gangguan *',
    discrepancyPlaceholder: 'Jelaskan kendala gangguan yang masih dikeluhkan customer...',
    notesLabel: 'Catatan Konfirmasi Gangguan',
    notesPlaceholder: 'Ringkasan hasil call penanganan gangguan dengan customer...',
  },
  'disconnected:keluhan': {
    formTitle: 'Form Tidak Terhubung — Gangguan',
    conformityLabel: '',
    discrepancyPlaceholder: '',
    notesLabel: 'Catatan Tindak Lanjut Gangguan *',
    notesPlaceholder: 'Catat tindak lanjut gangguan (kirim WA / cek pelapor / jadwal call ulang)...',
  },
  'connected:new_activation': {
    formTitle: 'Form Call Terhubung — Aktivasi',
    conformityLabel: 'Hasil Kesesuaian Layanan Aktivasi *',
    discrepancyPlaceholder: 'Jelaskan ketidaksesuaian instalasi / kecepatan / layanan aktivasi...',
    notesLabel: 'Catatan Konfirmasi Aktivasi',
    notesPlaceholder: 'Ringkasan hasil call aktivasi baru dengan customer...',
  },
  'disconnected:new_activation': {
    formTitle: 'Form Tidak Terhubung — Aktivasi',
    conformityLabel: '',
    discrepancyPlaceholder: '',
    notesLabel: 'Catatan Tindak Lanjut Aktivasi *',
    notesPlaceholder: 'Catat tindak lanjut aktivasi (cek iCRM / koordinasi mitra / jadwal call ulang)...',
  },
};

export function CxCallFormModal({
  open,
  ticket,
  columns = [],
  initialConnectionBranch,
  canEdit,
  onClose,
  onSaved,
}: CxCallFormModalProps) {
  const { showToast } = useToast();

  const serviceTypeId = useId();
  const disconnectedOutcomeId = useId();
  const conformityId = useId();
  const callStatusId = useId();
  const reasonId = useId();
  const callbackId = useId();
  const notesId = useId();

  const [connectionBranch, setConnectionBranch] =
    useState<CallConnectionBranch>('connected');
  const [serviceType, setServiceType] = useState<CxServiceType>('keluhan');
  const [callOutcome, setCallOutcome] = useState<CxCallOutcome>('tersambung');
  const [conformityStatus, setConformityStatus] = useState<CxConformityStatus>('sesuai');
  const [callStatus, setCallStatus] = useState<CxCallStatus>('completed');
  const [discrepancyReason, setDiscrepancyReason] = useState('');
  const [callbackAt, setCallbackAt] = useState('');
  const [agentNotes, setAgentNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!ticket) return;
    setServiceType(
      ticket.serviceType ??
        detectDefaultServiceType(ticket.sourceCategory, ticket.cells.col_0),
    );

    const derivedBranch: CallConnectionBranch =
      initialConnectionBranch ??
      (ticket.callOutcome && ticket.callOutcome !== 'tersambung'
        ? 'disconnected'
        : 'connected');

    setConnectionBranch(derivedBranch);

    if (derivedBranch === 'connected') {
      setCallOutcome('tersambung');
      const nextConformity =
        ticket.conformityStatus && ticket.conformityStatus !== 'belum_terkonfirmasi'
          ? ticket.conformityStatus
          : 'sesuai';
      setConformityStatus(nextConformity);
      setCallStatus(
        ticket.formSubmittedAt && ticket.callOutcome === 'tersambung'
          ? ticket.callStatus
          : 'completed',
      );
    } else {
      const nextOutcome: CxCallOutcome =
        ticket.callOutcome && ticket.callOutcome !== 'tersambung'
          ? ticket.callOutcome
          : 'tidak_diangkat';
      setCallOutcome(nextOutcome);
      setConformityStatus('belum_terkonfirmasi');
      setCallStatus(
        ticket.formSubmittedAt && ticket.callOutcome !== 'tersambung'
          ? ticket.callStatus
          : 'callback',
      );
    }

    setDiscrepancyReason(ticket.discrepancyReason ?? '');
    setCallbackAt(ticket.callbackAt ?? '');
    setAgentNotes(ticket.agentNotes ?? '');
  }, [ticket, initialConnectionBranch]);

  if (!open || !ticket) return null;

  const sourceInfo = classifyCxTicketSource(ticket);

  const handleBranchSwitch = (nextBranch: CallConnectionBranch) => {
    if (!canEdit) return;
    setConnectionBranch(nextBranch);
    if (nextBranch === 'connected') {
      setCallOutcome('tersambung');
      if (conformityStatus === 'belum_terkonfirmasi') {
        setConformityStatus('sesuai');
      }
      setCallStatus('completed');
    } else {
      setCallOutcome((prev) => (prev === 'tersambung' ? 'tidak_diangkat' : prev));
      setConformityStatus('belum_terkonfirmasi');
      setCallStatus('callback');
    }
  };

  const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    const effectiveOutcome: CxCallOutcome =
      connectionBranch === 'connected'
        ? 'tersambung'
        : callOutcome === 'tersambung'
          ? 'tidak_diangkat'
          : callOutcome;
    const effectiveConformity: CxConformityStatus =
      connectionBranch === 'disconnected' ? 'belum_terkonfirmasi' : conformityStatus;

    try {
      const res = await apiClient.cxSubmitTicketForm(ticket.id, {
        serviceType,
        callOutcome: effectiveOutcome,
        conformityStatus: effectiveConformity,
        callStatus,
        discrepancyReason:
          effectiveConformity === 'tidak_sesuai' ? discrepancyReason : null,
        agentNotes,
        callbackAt: callStatus === 'callback' ? callbackAt || null : null,
      });
      showToast({
        title: ticket.formSubmittedAt
          ? 'Form konfirmasi diperbarui'
          : 'Form konfirmasi tersimpan',
        description: `${sourceInfo.identifier} • ${CX_CALL_STATUS_META[res.ticket.callStatus].label}`,
        tone: 'success',
      });
      onSaved(res.ticket);
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan form konfirmasi.';
      showToast({ title: 'Gagal menyimpan', description: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const safeCustomerName = formatSafeCustomerName(ticket);
  const variantKey: CallFormVariantKey = `${connectionBranch}:${serviceType}`;
  const variantMeta = CALL_FORM_VARIANT_CONFIG[variantKey];

  return (
    <div
      data-testid="cx-call-form-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 sm:p-4 backdrop-blur-[2px]"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cx-call-form-title"
        className={`flex max-h-[92vh] w-full flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xl ${
          serviceType === 'keluhan' ? 'max-w-2xl' : 'max-w-xl'
        }`}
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
              id="cx-call-form-title"
              className="mt-1 truncate text-base font-bold text-text-primary"
            >
              Form Konfirmasi CX — {safeCustomerName || sourceInfo.identifier}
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

        {/* Focused Confirmation Form Body (separated from Ticket Detail) */}
        {serviceType === 'keluhan' ? (
          <div className="flex flex-1 flex-col overflow-hidden">
            {!initialConnectionBranch ? (
              <div className="space-y-3 border-b border-border bg-slate-50/70 px-5 py-3">
                <div>
                  <p className="mb-1.5 text-xs font-semibold text-slate-600">
                    Status Sambungan Panggilan *
                  </p>
                  <div
                    role="group"
                    aria-label="Status sambungan panggilan"
                    className="grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      disabled={!canEdit}
                      aria-pressed={connectionBranch === 'connected'}
                      onClick={() => handleBranchSwitch('connected')}
                      className={`flex min-h-9.5 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                        connectionBranch === 'connected'
                          ? 'border-primary bg-primary text-white shadow-xs'
                          : 'border-border bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Call Terhubung</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canEdit}
                      aria-pressed={connectionBranch === 'disconnected'}
                      onClick={() => handleBranchSwitch('disconnected')}
                      className={`flex min-h-9.5 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                        connectionBranch === 'disconnected'
                          ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                          : 'border-border bg-white text-slate-700 hover:bg-amber-50'
                      }`}
                    >
                      <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Tidak Terhubung</span>
                    </button>
                  </div>
                </div>
                <div>
                  <label
                    htmlFor={serviceTypeId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Kategori Layanan *
                  </label>
                  <select
                    id={serviceTypeId}
                    disabled={!canEdit}
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as CxServiceType)}
                    className="min-h-9.5 w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  >
                    {Object.entries(CX_SERVICE_TYPE_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : null}

            <CxGangguanWizardForm
              ticket={ticket}
              columns={columns}
              connectionBranch={connectionBranch}
              allowBranchSwitch={Boolean(initialConnectionBranch)}
              onBranchSwitch={handleBranchSwitch}
              canEdit={canEdit}
              onClose={onClose}
              onSaved={onSaved}
            />
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col justify-between overflow-y-auto p-5">
            <div className="space-y-4">
              {!canEdit ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  Mode baca saja: hanya Agent CX pemilik tiket ini atau Admin yang dapat mengubah form.
                </div>
              ) : null}

              {/* Show branch & category controls ONLY when modal was opened without pre-chosen call branch (e.g. from Results) */}
              {!initialConnectionBranch ? (
                <div className="space-y-3">
                  <div>
                    <p className="mb-1.5 text-xs font-semibold text-slate-600">
                      Status Sambungan Panggilan *
                    </p>
                    <div
                      role="group"
                      aria-label="Status sambungan panggilan"
                      className="grid grid-cols-2 gap-2"
                    >
                      <button
                        type="button"
                        disabled={!canEdit}
                        aria-pressed={connectionBranch === 'connected'}
                        onClick={() => handleBranchSwitch('connected')}
                        className={`flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          connectionBranch === 'connected'
                            ? 'border-primary bg-primary text-white shadow-xs'
                            : 'border-border bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Call Terhubung</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canEdit}
                        aria-pressed={connectionBranch === 'disconnected'}
                        onClick={() => handleBranchSwitch('disconnected')}
                        className={`flex min-h-10 items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          connectionBranch === 'disconnected'
                            ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                            : 'border-border bg-white text-slate-700 hover:bg-amber-50'
                        }`}
                      >
                        <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Tidak Terhubung</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor={serviceTypeId}
                      className="mb-1 block text-xs font-medium text-slate-600"
                    >
                      Kategori Layanan *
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
                </div>
              ) : null}

              {connectionBranch === 'connected' ? (
                /* BRANCH A: CALL TERHUBUNG (Dedicated per Gangguan / Aktivasi) */
                <div className="space-y-4 rounded-xl border border-primary/20 bg-primary/3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-primary/15 pb-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary">
                      <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{variantMeta.formTitle}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-text-secondary ring-1 ring-border">
                        Form sementara (GForm belum disetup)
                      </span>
                      {canEdit && initialConnectionBranch ? (
                        <button
                          type="button"
                          onClick={() => handleBranchSwitch('disconnected')}
                          className="text-[11px] font-medium text-text-secondary underline-offset-2 hover:text-amber-700 hover:underline"
                        >
                          Ubah ke Tidak Terhubung
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor={conformityId}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        {variantMeta.conformityLabel}
                      </label>
                      <select
                        id={conformityId}
                        disabled={!canEdit}
                        value={conformityStatus}
                        onChange={(e) =>
                          setConformityStatus(e.target.value as CxConformityStatus)
                        }
                        className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                      >
                        <option value="sesuai">Sesuai</option>
                        <option value="tidak_sesuai">Tidak Sesuai</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={callStatusId}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Status Antrean Bucket *
                      </label>
                      <select
                        id={callStatusId}
                        disabled={!canEdit}
                        value={callStatus}
                        onChange={(e) => setCallStatus(e.target.value as CxCallStatus)}
                        className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                      >
                        <option value="completed">Selesai</option>
                        <option value="callback">Callback / Perlu Konfirmasi Ulang</option>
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
                        placeholder={variantMeta.discrepancyPlaceholder}
                        className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 text-sm text-text-primary focus:border-danger focus:outline-hidden disabled:bg-slate-100"
                      />
                    </div>
                  ) : null}

                  {callStatus === 'callback' ? (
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
                </div>
              ) : (
                /* BRANCH B: TIDAK TERHUBUNG (Dedicated per Gangguan / Aktivasi) */
                <div className="space-y-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-900">
                      <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{variantMeta.formTitle}</span>
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200">
                        Form sementara (GForm belum disetup)
                      </span>
                      {canEdit && initialConnectionBranch ? (
                        <button
                          type="button"
                          onClick={() => handleBranchSwitch('connected')}
                          className="text-[11px] font-medium text-amber-900/80 underline-offset-2 hover:text-primary hover:underline"
                        >
                          Ubah ke Call Terhubung
                        </button>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor={disconnectedOutcomeId}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Penyebab Tidak Terhubung *
                      </label>
                      <select
                        id={disconnectedOutcomeId}
                        disabled={!canEdit}
                        value={callOutcome}
                        onChange={(e) => setCallOutcome(e.target.value as CxCallOutcome)}
                        className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                      >
                        {DISCONNECTED_OUTCOMES.map((val) => (
                          <option key={val} value={val}>
                            {CX_CALL_OUTCOME_LABELS[val]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor={callStatusId}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Tindak Lanjut Bucket *
                      </label>
                      <select
                        id={callStatusId}
                        disabled={!canEdit}
                        value={callStatus}
                        onChange={(e) => setCallStatus(e.target.value as CxCallStatus)}
                        className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                      >
                        <option value="callback">Callback / Hubungi Ulang</option>
                        <option value="completed">Selesai (Sudah Ditindaklanjuti)</option>
                      </select>
                    </div>
                  </div>

                  {callStatus === 'callback' ? (
                    <div>
                      <label
                        htmlFor={callbackId}
                        className="mb-1 block text-xs font-medium text-slate-600"
                      >
                        Jadwal Follow-Up (Opsional)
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
                </div>
              )}

              <div>
                <label htmlFor={notesId} className="mb-1 block text-xs font-medium text-slate-600">
                  {variantMeta.notesLabel}
                </label>
                <textarea
                  id={notesId}
                  required={connectionBranch === 'disconnected'}
                  disabled={!canEdit}
                  rows={3}
                  value={agentNotes}
                  onChange={(e) => setAgentNotes(e.target.value)}
                  placeholder={variantMeta.notesPlaceholder}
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
                        : 'Simpan Form Konfirmasi'}
                  </span>
                </button>
              ) : null}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

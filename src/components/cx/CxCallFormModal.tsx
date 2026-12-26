import { useEffect, useId, useState } from 'react';
import { PhoneCall, PhoneOff } from 'lucide-react';
import type {
  CxServiceType,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import { CxAktivasiWizardForm } from './CxAktivasiWizardForm';
import { CxGangguanWizardForm } from './CxGangguanWizardForm';
import {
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

export function CxCallFormModal({
  open,
  ticket,
  columns = [],
  initialConnectionBranch,
  canEdit,
  onClose,
  onSaved,
}: CxCallFormModalProps) {
  const serviceTypeId = useId();

  const [connectionBranch, setConnectionBranch] =
    useState<CallConnectionBranch>('connected');
  const [serviceType, setServiceType] = useState<CxServiceType>('keluhan');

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
  }, [ticket, initialConnectionBranch]);

  if (!open || !ticket) return null;

  const sourceInfo = classifyCxTicketSource(ticket);
  const safeCustomerName = formatSafeCustomerName(ticket);

  const handleBranchSwitch = (nextBranch: CallConnectionBranch) => {
    if (!canEdit) return;
    setConnectionBranch(nextBranch);
  };

  return (
    <div
      data-testid="cx-call-form-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-[2px] sm:p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cx-call-form-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xl"
      >
        {/* Header */}
        <div className="border-b border-border bg-slate-50 px-5 py-3">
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
            className="mt-1.5 truncate text-base font-bold text-text-primary"
          >
            Form Konfirmasi CX — {safeCustomerName || sourceInfo.identifier}
          </h2>
        </div>

        <div className="flex flex-1 flex-col overflow-hidden">
          {!initialConnectionBranch ? (
            <div className="grid grid-cols-1 gap-2.5 border-b border-border bg-slate-50/70 px-5 py-2.5 sm:grid-cols-12 sm:items-end">
              <div className="sm:col-span-7">
                <p className="mb-1 text-[11px] font-semibold text-slate-600">
                  Status Sambungan Panggilan *
                </p>
                <div
                  role="group"
                  aria-label="Status sambungan panggilan"
                  className="grid grid-cols-2 gap-1.5"
                >
                  <button
                    type="button"
                    disabled={!canEdit}
                    aria-pressed={connectionBranch === 'connected'}
                    onClick={() => handleBranchSwitch('connected')}
                    className={`flex min-h-8.5 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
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
                    className={`flex min-h-8.5 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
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
              <div className="sm:col-span-5">
                <label
                  htmlFor={serviceTypeId}
                  className="mb-1 block text-[11px] font-medium text-slate-600"
                >
                  Kategori Layanan *
                </label>
                <select
                  id={serviceTypeId}
                  disabled={!canEdit}
                  value={serviceType}
                  onChange={(e) => setServiceType(e.target.value as CxServiceType)}
                  className="h-8.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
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

          {serviceType === 'new_activation' ? (
            <CxAktivasiWizardForm
              key={`${ticket.id}:new_activation:${connectionBranch}`}
              ticket={ticket}
              columns={columns}
              connectionBranch={connectionBranch}
              allowBranchSwitch={Boolean(initialConnectionBranch)}
              onBranchSwitch={handleBranchSwitch}
              canEdit={canEdit}
              onClose={onClose}
              onSaved={onSaved}
            />
          ) : (
            <CxGangguanWizardForm
              key={`${ticket.id}:keluhan:${connectionBranch}`}
              ticket={ticket}
              columns={columns}
              connectionBranch={connectionBranch}
              allowBranchSwitch={Boolean(initialConnectionBranch)}
              onBranchSwitch={handleBranchSwitch}
              canEdit={canEdit}
              onClose={onClose}
              onSaved={onSaved}
            />
          )}
        </div>
      </div>
    </div>
  );
}

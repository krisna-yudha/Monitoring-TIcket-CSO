import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { ArrowRightLeft, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type { CxAgentStatus, CxTicketRecord } from '../../types/spreadsheet';
import { formatSafeCustomerName } from '../../utils/cxLabels';

interface CxReassignModalProps {
  open: boolean;
  ticket: CxTicketRecord | null;
  agents: CxAgentStatus[];
  onClose: () => void;
  onReassigned: (updated: CxTicketRecord) => void;
}

export function CxReassignModal({
  open,
  ticket,
  agents,
  onClose,
  onReassigned,
}: CxReassignModalProps) {
  const { showToast } = useToast();
  const selectId = useId();
  const [targetAgentId, setTargetAgentId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!ticket) return;
    const firstAlternative = agents.find((a) => a.id !== ticket.assignedToUserId);
    setTargetAgentId(firstAlternative?.id ?? agents[0]?.id ?? '');
  }, [ticket, agents]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !ticket) return null;

  const isUnassigned = ticket.distributionStatus !== 'assigned';
  const safeCustomerName = formatSafeCustomerName(ticket);

  const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!targetAgentId) return;
    setSubmitting(true);
    try {
      const res = await apiClient.cxReassignTicket(ticket.id, targetAgentId);
      showToast({
        title: isUnassigned ? 'Tiket berhasil di-assign' : 'Tiket berhasil di-reassign',
        description: `${res.ticket.ticketNo || `Baris #${res.ticket.rowNumber}`} → ${res.ticket.assignedToName ?? 'Agent CX'}`,
        tone: 'success',
      });
      onReassigned(res.ticket);
      onClose();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memindahkan tiket.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="cx-reassign-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cx-reassign-title"
        className="w-full max-w-md overflow-hidden rounded-xl border border-border bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 id="cx-reassign-title" className="text-sm font-bold text-text-primary">
              {isUnassigned ? 'Assign Tiket ke Agent CX' : 'Manual Reassign Tiket'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog reassign"
            className="rounded-lg p-1 text-text-secondary hover:bg-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="rounded-lg border border-border bg-background p-3 text-xs">
            <p className="font-semibold text-text-primary">
              {ticket.ticketNo || `Baris #${ticket.rowNumber}`}
              {safeCustomerName ? ` — ${safeCustomerName}` : ''}
            </p>
            <p className="mt-0.5 text-text-secondary">
              Agent saat ini: <strong className="text-text-primary">{ticket.assignedToName || 'Pool (Belum ditugaskan)'}</strong>
            </p>
          </div>

          <div>
            <label htmlFor={selectId} className="mb-1.5 block text-xs font-medium text-slate-600">
              {isUnassigned ? 'Tugaskan ke Agent CX *' : 'Pindahkan ke Agent CX *'}
            </label>
            <select
              id={selectId}
              required
              value={targetAgentId}
              onChange={(e) => setTargetAgentId(e.target.value)}
              className="min-h-10 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-primary focus:border-primary focus:outline-hidden"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.isOnDuty ? 'Ready Akun' : 'Belum Ready'} • {a.totalAssignedCount} tiket)
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-9.5 items-center rounded-lg border border-border bg-white px-3.5 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || !targetAgentId}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Menyimpan…'
                  : isUnassigned
                    ? 'Simpan Assign'
                    : 'Simpan Reassign'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

import { useEffect, useId, useMemo, useState, type SubmitEvent } from 'react';
import { ArrowRightLeft, Layers, Shuffle, UserCheck, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type { CxAgentStatus, CxReassignMode, CxTicketRecord } from '../../types/spreadsheet';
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
  const [mode, setMode] = useState<CxReassignMode>('random_on_duty');
  const [targetAgentId, setTargetAgentId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const sortedAgents = useMemo(
    () =>
      [...agents].sort((a, b) => {
        if (a.isOnDuty !== b.isOnDuty) return a.isOnDuty ? -1 : 1;
        return a.name.localeCompare(b.name, 'id');
      }),
    [agents],
  );

  const eligibleOnDutyAgents = useMemo(() => {
    if (!ticket) return [];
    return sortedAgents.filter(
      (a) => a.isOnDuty && (!ticket.assignedToUserId || a.id !== ticket.assignedToUserId),
    );
  }, [sortedAgents, ticket]);

  useEffect(() => {
    if (!ticket) return;
    setMode('random_on_duty');
    const firstAlternative = sortedAgents.find((a) => a.id !== ticket.assignedToUserId);
    setTargetAgentId(firstAlternative?.id ?? sortedAgents[0]?.id ?? '');
  }, [ticket, sortedAgents]);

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
  const canSubmit =
    !submitting &&
    (mode === 'random_on_duty'
      ? eligibleOnDutyAgents.length > 0
      : mode === 'unassigned'
        ? !isUnassigned
        : Boolean(targetAgentId));

  const handleSubmit = async (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    try {
      const payload =
        mode === 'manual' ? { mode, toAgentId: targetAgentId } : { mode };
      const res = await apiClient.cxReassignTicket(ticket.id, payload);
      const ticketLabel = res.ticket.ticketNo || `Baris #${res.ticket.rowNumber}`;

      if (mode === 'unassigned') {
        showToast({
          title: 'Tiket masuk ke Queue (Pool)',
          description: `${ticketLabel} → Siap dibagi acak ke Agent On-Duty`,
          tone: 'success',
        });
      } else if (mode === 'random_on_duty') {
        showToast({
          title: 'Tiket diacak ke Agent On-Duty',
          description: `${ticketLabel} → ${res.ticket.assignedToName ?? 'Agent CX'}`,
          tone: 'success',
        });
      } else {
        showToast({
          title: isUnassigned ? 'Tiket berhasil di-assign' : 'Tiket berhasil di-reassign',
          description: `${ticketLabel} → ${res.ticket.assignedToName ?? 'Agent CX'}`,
          tone: 'success',
        });
      }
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
              {isUnassigned ? 'Assign / Acak Tiket CX' : 'Reassign Tiket CX'}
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
              Agent saat ini:{' '}
              <strong className="text-text-primary">
                {ticket.assignedToName || 'Queue / Pool (Belum ditugaskan)'}
              </strong>
            </p>
          </div>

          <div role="radiogroup" aria-label="Metode Reassign" className="grid grid-cols-3 gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={mode === 'random_on_duty'}
              onClick={() => setMode('random_on_duty')}
              className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-center text-[11px] font-semibold transition-colors ${
                mode === 'random_on_duty'
                  ? 'border-primary bg-primary/10 text-blue-700'
                  : 'border-border bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Acak On-Duty</span>
            </button>

            {!isUnassigned ? (
              <button
                type="button"
                role="radio"
                aria-checked={mode === 'unassigned'}
                onClick={() => setMode('unassigned')}
                className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-center text-[11px] font-semibold transition-colors ${
                  mode === 'unassigned'
                    ? 'border-primary bg-primary/10 text-blue-700'
                    : 'border-border bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ke Queue</span>
              </button>
            ) : null}

            <button
              type="button"
              role="radio"
              aria-checked={mode === 'manual'}
              onClick={() => setMode('manual')}
              className={`flex flex-col items-center justify-center gap-1 rounded-lg border px-2 py-2 text-center text-[11px] font-semibold transition-colors ${
                mode === 'manual'
                  ? 'border-primary bg-primary/10 text-blue-700'
                  : 'border-border bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Pilih Agent</span>
            </button>
          </div>

          {mode === 'random_on_duty' ? (
            eligibleOnDutyAgents.length > 0 ? (
              <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                <p className="font-medium text-emerald-900">
                  Diacak otomatis ke salah satu dari{' '}
                  <strong>{eligibleOnDutyAgents.length} Agent On-Duty</strong>:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {eligibleOnDutyAgents.map((a) => (
                    <span
                      key={a.id}
                      className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[11px] font-medium text-emerald-800"
                    >
                      {a.name} • {a.totalAssignedCount} tiket
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                {sortedAgents.some((a) => a.isOnDuty)
                  ? 'Hanya agent pemilik saat ini yang sedang Ready Akun / On-Duty. Gunakan mode Ke Queue atau Pilih Agent.'
                  : 'Belum ada Agent CX yang berstatus Ready Akun / On-Duty.'}
              </div>
            )
          ) : null}

          {mode === 'unassigned' ? (
            <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs text-sky-900">
              Tiket dikembalikan ke <strong>Queue (Pool)</strong> agar ikut pembagian acak ke
              Agent On-Duty di menu <strong>Distribution</strong>.
            </div>
          ) : null}

          {mode === 'manual' ? (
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
                {sortedAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.isOnDuty ? 'Ready Akun' : 'Belum Ready'} • {a.totalAssignedCount} tiket)
                  </option>
                ))}
              </select>
            </div>
          ) : null}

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
              disabled={!canSubmit}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {mode === 'random_on_duty' ? (
                <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
              ) : mode === 'unassigned' ? (
                <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {submitting
                  ? 'Menyimpan…'
                  : mode === 'random_on_duty'
                    ? 'Acak ke Agent On-Duty'
                    : mode === 'unassigned'
                      ? 'Masukkan ke Queue'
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

import { useEffect, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import type { SpreadsheetColumn, SpreadsheetRow } from '../../types/spreadsheet';

interface TicketDetailModalProps {
  open: boolean;
  panelTitle: string;
  columns: SpreadsheetColumn[];
  row: SpreadsheetRow | null;
  onClose: () => void;
}

export function TicketDetailModal({
  open,
  panelTitle,
  columns,
  row,
  onClose,
}: TicketDetailModalProps) {
  const { showToast } = useToast();
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !row) return null;

  const handleCopy = async (key: string, val: string) => {
    if (!val.trim() || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      showToast({ title: 'Disalin ke clipboard', description: val, tone: 'info' });
      setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1200);
    } catch {
      // Ignore clipboard errors.
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-detail-title"
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border bg-amber-50/80 px-5 py-3.5">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
              {panelTitle} • Baris #{row.__rowNumber}
            </p>
            <h2 id="ticket-detail-title" className="text-sm font-bold text-text-primary">
              Detail Lengkap Tiket
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup detail tiket"
            className="rounded-lg p-1.5 text-text-secondary transition-colors hover:bg-amber-100 hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="divide-y divide-border overflow-y-auto px-5 py-2">
          {columns.map((col) => {
            const val = row.cells[col.key] ?? '';
            const isCopied = copiedKey === col.key;
            return (
              <div key={col.key} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-text-secondary">
                    {col.label}
                  </p>
                  <p className="mt-1 text-sm wrap-break-word text-text-primary">
                    {val || <span className="text-slate-300">—</span>}
                  </p>
                </div>
                {val ? (
                  <button
                    type="button"
                    onClick={() => void handleCopy(col.key, val)}
                    aria-label={`Salin ${col.label}`}
                    className="mt-1 inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-border bg-white px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-text-primary"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                        <span>Tersalin</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Salin</span>
                      </>
                    )}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end border-t border-border bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9 items-center rounded-lg border border-border bg-white px-4 py-1.5 text-xs font-semibold text-text-primary hover:bg-slate-100"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}

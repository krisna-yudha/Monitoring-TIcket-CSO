import type { ConnectionStatus } from '../../types/spreadsheet';

const STATUS_META: Record<
  ConnectionStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  connected: {
    label: 'Terhubung',
    badgeClass: 'bg-success/10 text-green-700 border-success/20',
    dotClass: 'bg-success',
  },
  syncing: {
    label: 'Menyinkronkan',
    badgeClass: 'bg-primary/10 text-blue-700 border-primary/20',
    dotClass: 'bg-primary animate-pulse',
  },
  connecting: {
    label: 'Menghubungkan',
    badgeClass: 'bg-primary/10 text-blue-700 border-primary/20',
    dotClass: 'bg-primary animate-pulse',
  },
  error: {
    label: 'Error Sinkronisasi',
    badgeClass: 'bg-danger/10 text-red-700 border-danger/20',
    dotClass: 'bg-danger',
  },
  idle: {
    label: 'Siaga',
    badgeClass: 'bg-slate-100 text-slate-600 border-border',
    dotClass: 'bg-text-secondary',
  },
  disconnected: {
    label: 'Terputus',
    badgeClass: 'bg-slate-100 text-text-secondary border-border',
    dotClass: 'bg-slate-400',
  },
};

export function StatusBadge({
  status,
  compact = false,
}: {
  status: ConnectionStatus;
  compact?: boolean;
}) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${meta.badgeClass}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
      {compact && status === 'error' ? 'Error' : meta.label}
    </span>
  );
}

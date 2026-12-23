import type {
  CxCallOutcome,
  CxCallStatus,
  CxConformityStatus,
  CxEliminationOperator,
  CxServiceType,
} from '../types/spreadsheet';

export const CX_CALL_STATUS_META: Record<
  CxCallStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Belum Dihubungi',
    badgeClass: 'bg-slate-100 text-slate-700',
  },
  callback: {
    label: 'Callback',
    badgeClass: 'bg-amber-100 text-amber-800',
  },
  completed: {
    label: 'Selesai',
    badgeClass: 'bg-emerald-100 text-emerald-800',
  },
};

export const CX_SERVICE_TYPE_LABELS: Record<CxServiceType, string> = {
  keluhan: 'Keluhan',
  new_activation: 'New Activation',
};

export const CX_CALL_OUTCOME_LABELS: Record<CxCallOutcome, string> = {
  tersambung: 'Tersambung',
  tidak_diangkat: 'Tidak Diangkat',
  sibuk: 'Sibuk',
  nomor_salah: 'Nomor Salah / Tidak Aktif',
  minta_callback: 'Minta Callback',
};

export const CX_CONFORMITY_META: Record<
  CxConformityStatus,
  { label: string; badgeClass: string }
> = {
  sesuai: {
    label: 'Sesuai',
    badgeClass: 'bg-emerald-100 text-emerald-800',
  },
  tidak_sesuai: {
    label: 'Tidak Sesuai',
    badgeClass: 'bg-red-100 text-danger',
  },
  belum_terkonfirmasi: {
    label: 'Belum Terkonfirmasi',
    badgeClass: 'bg-slate-100 text-slate-700',
  },
};

export const CX_ELIMINATION_OPERATORS: Array<{
  value: CxEliminationOperator;
  label: string;
  needsValues: boolean;
}> = [
  { value: 'in_list', label: 'Termasuk salah satu dari', needsValues: true },
  { value: 'not_in_list', label: 'Tidak termasuk dalam', needsValues: true },
  { value: 'equals', label: 'Sama persis dengan', needsValues: true },
  { value: 'not_equals', label: 'Tidak sama dengan', needsValues: true },
  { value: 'contains', label: 'Mengandung teks', needsValues: true },
  { value: 'not_contains', label: 'Tidak mengandung teks', needsValues: true },
  { value: 'is_empty', label: 'Kosong', needsValues: false },
  { value: 'is_not_empty', label: 'Tidak kosong', needsValues: false },
];

export function detectDefaultServiceType(
  category?: string | null,
  sourceLabel?: string | null,
): CxServiceType {
  const sourceLower = (sourceLabel ?? '').toLowerCase();
  if (/\b(installation|activation|aktivasi)\b/i.test(sourceLower)) {
    return 'new_activation';
  }
  if (/\b(ticketing|keluhan|gangguan)\b/i.test(sourceLower)) {
    return 'keluhan';
  }
  if (!category) return 'keluhan';
  const lower = category.toLowerCase();
  if (
    /\b(new\s*activation|aktivasi|activation|psb|pasang\s*baru|instalasi)\b/i.test(lower)
  ) {
    return 'new_activation';
  }
  return 'keluhan';
}

export function isCxMenuPath(pathname: string): boolean {
  return (
    pathname === '/agent' ||
    pathname.startsWith('/agent/') ||
    pathname === '/cx-monitoring' ||
    pathname.startsWith('/cx-monitoring/')
  );
}

export function downloadBlobFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

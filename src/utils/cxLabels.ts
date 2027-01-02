import type {
  CxBatchRecord,
  CxCallOutcome,
  CxCallStatus,
  CxConformityStatus,
  CxEliminationOperator,
  CxServiceType,
  CxTicketRecord,
  SpreadsheetColumn,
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
  disconnected: {
    label: 'Tidak Terhubung',
    badgeClass: 'bg-rose-100 text-rose-800',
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

export function getCxNsOptionBadgeMeta(option: string): {
  label: string;
  shortLabel: string;
  badgeClass: string;
} {
  const normalized = option.trim();
  if (/outbound\s*call/i.test(normalized)) {
    return {
      label: normalized,
      shortLabel: 'Perlu NS • Outbound call',
      badgeClass: 'border-amber-200 bg-amber-100 text-amber-800',
    };
  }
  if (/wa\s*-?\s*tindak\s*lanjut/i.test(normalized)) {
    return {
      label: normalized,
      shortLabel: 'Perlu NS • WA MyICON+',
      badgeClass: 'border-blue-200 bg-blue-100 text-blue-800',
    };
  }
  if (/tidak\s+perlu/i.test(normalized)) {
    return {
      label: normalized,
      shortLabel: 'Tidak perlu NS',
      badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    };
  }
  return {
    label: normalized,
    shortLabel: normalized,
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
  };
}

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
  if (/\b(ticketing|tiket|keluhan|gangguan)\b/i.test(sourceLower)) {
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

export function classifyCxTicketSource(ticket: CxTicketRecord): {
  kind: CxServiceType;
  idLabel: 'ID Permohonan (Aktivasi)' | 'Nomor Tiket (Gangguan)';
  identifier: string;
} {
  const detected =
    ticket.serviceType ?? detectDefaultServiceType(ticket.sourceCategory, ticket.cells.col_0);
  const identifier =
    ticket.ticketNo ||
    ticket.cells.col_1 ||
    Object.values(ticket.cells).find(Boolean) ||
    `Baris #${ticket.rowNumber}`;
  if (detected === 'new_activation') {
    return {
      kind: 'new_activation',
      idLabel: 'ID Permohonan (Aktivasi)',
      identifier,
    };
  }
  return {
    kind: 'keluhan',
    idLabel: 'Nomor Tiket (Gangguan)',
    identifier,
  };
}

export function isEncryptedIcrmValue(value?: string | null): boolean {
  const trimmed = (value ?? '').trim();
  return /^0x[0-9a-f]{16,}/i.test(trimmed);
}

export function isMaskedPhoneValue(value?: string | null): boolean {
  const trimmed = (value ?? '').trim();
  return /\*{2,}/.test(trimmed);
}

export function formatSafeCustomerName(ticket: CxTicketRecord): string {
  const name = (ticket.customerName ?? '').trim();
  if (!name || name === '-' || isEncryptedIcrmValue(name)) {
    return '';
  }
  return name;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Checks whether `isoTimestamp` was created on a previous WIB (Asia/Jakarta, UTC+7) calendar day
 * relative to `now`. Matches the server retention rule where expired non-distributed/eliminated
 * tickets are purged at 00:00 WIB while distributed agent tickets stay preserved.
 */
export function isExpiredJakartaCalendarDay(
  isoTimestamp?: string | null,
  now: Date = new Date(),
): boolean {
  if (!isoTimestamp) return false;
  const createdMs = Date.parse(isoTimestamp);
  if (Number.isNaN(createdMs)) return false;
  const wibNow = new Date(now.getTime() + WIB_OFFSET_MS);
  const wibCutoffUtcMs =
    Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth(), wibNow.getUTCDate()) -
    WIB_OFFSET_MS;
  return createdMs < wibCutoffUtcMs;
}

export function formatCxUploadDateLabel(isoTimestamp?: string | null): string {
  if (!isoTimestamp) return 'Tanggal tidak diketahui';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);
}

export function formatCxUploadTimeLabel(isoTimestamp?: string | null): string {
  if (!isoTimestamp) return '';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hh}:${mm}`;
}

/**
 * Builds clean upload-date filter labels for CX batches (WIB).
 * Includes HH:mm only when more than one batch was uploaded on the same calendar day.
 */
export function buildCxBatchLabelMap(batches: CxBatchRecord[]): Map<string, string> {
  const dateCounts = new Map<string, number>();
  for (const b of batches) {
    const dateLabel = formatCxUploadDateLabel(b.createdAt);
    dateCounts.set(dateLabel, (dateCounts.get(dateLabel) ?? 0) + 1);
  }
  const result = new Map<string, string>();
  for (const b of batches) {
    const dateLabel = formatCxUploadDateLabel(b.createdAt);
    if ((dateCounts.get(dateLabel) ?? 0) > 1) {
      const timeLabel = formatCxUploadTimeLabel(b.createdAt);
      result.set(b.id, timeLabel ? `${dateLabel} • ${timeLabel}` : dateLabel);
    } else {
      result.set(b.id, dateLabel);
    }
  }
  return result;
}

export interface CxBasicInfoItem {
  label: string;
  value: string;
}

export interface CxTicketBasicInfo {
  kind: CxServiceType;
  title: string;
  items: CxBasicInfoItem[];
}

function createCellPicker(ticket: CxTicketRecord, columns: SpreadsheetColumn[]) {
  const norm = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');
  const colByNorm = new Map<string, string>();
  for (const col of columns) {
    const n = norm(col.label);
    if (n && !colByNorm.has(n)) colByNorm.set(n, col.key);
  }

  const pick = (candidates: string[]): string => {
    for (const cand of candidates) {
      const key = colByNorm.get(cand);
      if (!key) continue;
      const raw = (ticket.cells[key] ?? '').trim();
      if (!raw || raw === '-' || isEncryptedIcrmValue(raw)) continue;
      return raw;
    }
    return '';
  };

  const joinUnique = (parts: string[], sep = ' • '): string => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of parts) {
      const trimmed = p.trim();
      if (!trimmed || trimmed === '-') continue;
      const lower = trimmed.toLowerCase();
      if (seen.has(lower)) continue;
      seen.add(lower);
      out.push(trimmed);
    }
    return out.join(sep);
  };

  return { pick, joinUnique };
}

export interface CxBucketTicketSnippet {
  summaryLine: string;
  areaLabel: string;
  dateLabel: string;
}

export function extractBucketTicketSnippet(
  ticket: CxTicketRecord,
  columns: SpreadsheetColumn[],
): CxBucketTicketSnippet {
  const { pick, joinUnique } = createCellPicker(ticket, columns);
  const sourceInfo = classifyCxTicketSource(ticket);

  if (sourceInfo.kind === 'new_activation') {
    const summaryLine = joinUnique([
      pick(['namaproduk', 'produk']),
      pick(['statuspermohonan', 'statussumber']),
      pick(['statuspa', 'kondisistatuspa']),
    ]);
    const areaLabel = joinUnique([
      pick(['namakp', 'kp']),
      pick(['kabupaten', 'kotakabupaten']),
      pick(['namasbu', 'sbu']),
    ]);
    const dateLabel =
      pick(['tanggaldisposisipersonil', 'tanggalaktivasi', 'tanggalpermohonan', 'tanggal']) ||
      ticket.sourceDate ||
      '';
    return { summaryLine, areaLabel, dateLabel };
  }

  const summaryLine = joinUnique([
    pick(['namakondisi', 'kondisistatuspa']),
    pick(['produk', 'namaproduk']),
    pick(['status', 'statussumber']),
  ]);
  const areaLabel = joinUnique([
    pick(['namakp', 'kp']),
    pick(['kabupatenpelanggan', 'kotakabupaten']),
    pick(['namasbu', 'sbu']),
  ]);
  const dateLabel = pick(['waktulapor', 'tanggal']) || ticket.sourceDate || '';
  return { summaryLine, areaLabel, dateLabel };
}

export function extractTicketBasicInfo(
  ticket: CxTicketRecord,
  columns: SpreadsheetColumn[],
): CxTicketBasicInfo {
  const { pick, joinUnique } = createCellPicker(ticket, columns);

  const sourceInfo = classifyCxTicketSource(ticket);
  const safeName = formatSafeCustomerName(ticket);
  const items: CxBasicInfoItem[] = [];
  const push = (label: string, value: string) => {
    const trimmed = value.trim();
    if (trimmed) items.push({ label, value: trimmed });
  };

  if (sourceInfo.kind === 'new_activation') {
    push('ID Permohonan', pick(['idpermohonan', 'notiketpermohonan', 'notiket']) || sourceInfo.identifier);
    push('ID Permohonan Produk', pick(['idpermohonanproduk', 'idpelangganproduk']));
    if (safeName) push('Nama Customer', safeName);
    push(
      'Tipe & Status',
      joinUnique([
        pick(['tipemutasi', 'kategori']),
        pick(['statuspermohonan', 'statussumber']),
        pick(['statuspa', 'kondisistatuspa']),
      ]),
    );
    const price = pick(['rpproduk']);
    push(
      'Produk',
      joinUnique([pick(['namaproduk', 'produk']), price ? `Rp ${price}` : '']),
    );
    push(
      'Wilayah',
      joinUnique([
        pick(['namasbu', 'sbu']),
        pick(['namakp', 'kp']),
        pick(['kabupaten', 'kotakabupaten']),
        pick(['kecamatan']),
      ]),
    );
    push(
      'Tanggal',
      joinUnique(
        [
          pick(['tanggaldisposisipersonil'])
            ? `Disposisi: ${pick(['tanggaldisposisipersonil'])}`
            : '',
          pick(['tanggalpermohonan']) ? `Mohon: ${pick(['tanggalpermohonan'])}` : '',
          pick(['tanggalaktivasi', 'tanggal'])
            ? `Aktivasi: ${pick(['tanggalaktivasi', 'tanggal'])}`
            : '',
        ],
        ' | ',
      ),
    );
    push(
      'Mitra & Petugas',
      joinUnique([
        pick(['sumberpermohonan', 'sumberchannel']),
        pick(['namamitra', 'mitra']),
        pick(['namapetugaslapangan', 'petugaslapangan']),
        pick(['namaagen', 'idpetugasmobilenama']),
      ]),
    );
    const maskedPhone = ticket.customerPhone && isMaskedPhoneValue(ticket.customerPhone)
      ? ticket.customerPhone
      : (() => {
          const p = pick(['teleponhp', 'telepon', 'notelepon']);
          return p && isMaskedPhoneValue(p) ? p : '';
        })();
    if (maskedPhone) {
      push('Kontak iCRM', `${maskedPhone} (tersamarkan)`);
    }
    return {
      kind: 'new_activation',
      title: 'Basic Info Aktivasi',
      items,
    };
  }

  push('Nomor Tiket', pick(['idtiket', 'notiket', 'notiketpermohonan']) || sourceInfo.identifier);
  push('ID Pelanggan', pick(['idpelanggan', 'idpelangganproduk']));
  push('Nama Pelanggan', pick(['namapelanggan', 'namacustomer']) || safeName);
  push(
    'Kondisi & Penyebab',
    joinUnique([
      pick(['namakondisi', 'kondisistatuspa']),
      pick(['penyebab']),
      pick(['penyebabdetail']),
    ]),
  );
  push('Isi Laporan', pick(['isilaporan', 'keteranganisilaporan']));
  push(
    'Produk & Status',
    joinUnique([
      pick(['produk', 'namaproduk']),
      pick(['status', 'statussumber']),
      pick(['tipetiket']),
    ]),
  );
  push(
    'Wilayah',
    joinUnique([
      pick(['namasbu', 'sbu']),
      pick(['namakp', 'kp']),
      pick(['kabupatenpelanggan', 'kotakabupaten']),
      pick(['kecamatanpelanggan']),
    ]),
  );
  push(
    'Waktu Lapor',
    joinUnique(
      [pick(['waktulapor', 'tanggal']), pick(['waktulaporanselesai'])],
      ' → ',
    ),
  );
  push(
    'Sumber & Mitra',
    joinUnique([pick(['namasumber', 'sumberchannel']), pick(['namamitra', 'mitra'])]),
  );

  return {
    kind: 'keluhan',
    title: 'Basic Info Gangguan',
    items,
  };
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

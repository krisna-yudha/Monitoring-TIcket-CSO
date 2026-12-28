import type {
  CxCallOutcome,
  CxCallStatus,
  CxConformityStatus,
  CxGangguanFormAnswers,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../types/spreadsheet';
import { formatSafeCustomerName, isMaskedPhoneValue } from './cxLabels';
import { normalizeCallbackForPayload } from './cxCallbackSchedule';

export type GangguanSectionId =
  | 'sec_1'
  | 'sec_2'
  | 'sec_3'
  | 'sec_4'
  | 'sec_5'
  | 'sec_6'
  | 'sec_7'
  | 'sec_8'
  | 'sec_9'
  | 'sec_10'
  | 'sec_11'
  | 'sec_11_petugas'
  | 'sec_12'
  | 'sec_13'
  | 'sec_14'
  | 'sec_15'
  | 'sec_16'
  | 'sec_17'
  | 'sec_18'
  | 'sec_19'
  | 'sec_20'
  | 'sec_21'
  | 'sec_22'
  | 'sec_23'
  | 'sec_24'
  | 'sec_25'
  | 'sec_26'
  | 'sec_27';

export const GANGGUAN_SECTION_TITLES: Record<GangguanSectionId, string> = {
  sec_1: 'Data Responden Gangguan',
  sec_2: 'Berhasil dihubungi atau tidak',
  sec_3: 'Greeting',
  sec_4: 'Nama Responder Benar',
  sec_5: 'Nama Responder Salah',
  sec_6: 'Tidak mengetahui proses penanganan gangguan ICONNET',
  sec_7: 'No telepon bisa dihubungi',
  sec_8: 'Kesediaan mengikuti survei',
  sec_9: 'Tidak bersedia mengikuti survei',
  sec_10: 'Waktu dihubungi',
  sec_11: 'Bersedia mengikuti survei',
  sec_11_petugas: 'Pertanyaan Gangguan',
  sec_12: 'Pilihan Kontak',
  sec_13: 'Kanal CC yang dipilih',
  sec_14: 'Pertanyaan Terkait Contact Center',
  sec_15: 'Data ICRM',
  sec_16: 'Sudah Menghubungkan Akun MyICON+',
  sec_17: 'Puas terhadap MyICON+',
  sec_18: 'Kendala MyICON+',
  sec_19: 'Detail kendala',
  sec_20: 'Saran terhadap MyICON+',
  sec_21: 'Download MyICON+',
  sec_22: 'Penggunaan MyICON+',
  sec_23: 'Panduan menggunakan aplikasi MyICON+',
  sec_24: 'STATUS HUBUNGKAN AKUN MYICON+',
  sec_25: 'CSAT dan NPS',
  sec_26: 'STATUS',
  sec_27: 'KETERANGAN',
};

export const GANGGUAN_SBU_OPTIONS = [
  'Jakarta dan Banten',
  'Jawa Barat',
  'Jawa Tengah',
  'Jawa Timur',
  'Bali dan Nusa Tenggara',
  'Indonesia Bagian Timur',
  'Sumatera Utara',
  'Sumatera Tengah',
  'Sumatera Selatan',
  'Kalimantan',
] as const;

export const GANGGUAN_KANAL_CC_OPTIONS = [
  'Telepon',
  'Whatsapp',
  'Website Chat',
  'Instagram',
  'Email',
  'PLN Mobile',
  'MyICON+',
] as const;

export const GANGGUAN_NS_FOLLOWUP_OPTIONS = [
  'Perlu tindak lanjut NS (Outbound call)',
  'Perlu tindak lanjut NS (WA- Tindak lanjut MyICON+)',
  'Tidak perlu tindak lanjut NS',
] as const;

export function getGreetingTimePeriod(date: Date = new Date()): 'pagi' | 'siang' | 'sore' {
  const hour = date.getHours();
  if (hour < 11) return 'pagi';
  if (hour < 15) return 'siang';
  return 'sore';
}

export function mapRawSbuToGformSbu(rawSbu?: string | null): string {
  const val = (rawSbu ?? '').trim().toLowerCase();
  if (!val) return '';
  if (val.includes('jakarta') || val.includes('banten')) return 'Jakarta dan Banten';
  if (val.includes('barat')) return 'Jawa Barat';
  if (val.includes('jawa tengah') || val.includes('jawa bagian tengah')) return 'Jawa Tengah';
  if (val.includes('jawa timur') || val.includes('jawa bagian timur')) return 'Jawa Timur';
  if (val.includes('bali') || val.includes('nusa')) return 'Bali dan Nusa Tenggara';
  if (
    val.includes('indonesia bagian timur') ||
    val.includes('timur') ||
    val.includes('sulawesi') ||
    val.includes('papua') ||
    val.includes('maluku')
  ) {
    return 'Indonesia Bagian Timur';
  }
  if (val.includes('sumatera utara') || val.includes('sumatera bagian utara') || val.includes('sumbagut')) {
    return 'Sumatera Utara';
  }
  if (val.includes('sumatera tengah') || val.includes('sumatera bagian tengah') || val.includes('sumbagteng')) {
    return 'Sumatera Tengah';
  }
  if (val.includes('sumatera selatan') || val.includes('sumatera bagian selatan') || val.includes('sumbagsel')) {
    return 'Sumatera Selatan';
  }
  if (val.includes('kalimantan')) return 'Kalimantan';
  return '';
}

function pickCellByNormalizedNames(
  ticket: CxTicketRecord,
  columns: SpreadsheetColumn[],
  candidates: string[],
): string {
  const norm = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');
  const map = new Map<string, string>();
  for (const col of columns) {
    const keyNorm = norm(col.label);
    if (keyNorm && !map.has(keyNorm)) {
      map.set(keyNorm, col.key);
    }
  }
  for (const cand of candidates) {
    const key = map.get(cand);
    if (!key) continue;
    const raw = (ticket.cells[key] ?? '').trim();
    if (raw && raw !== '-' && !/^0x[0-9a-f]{16,}/i.test(raw)) {
      return raw;
    }
  }
  return '';
}

export function buildInitialGangguanAnswers(
  ticket: CxTicketRecord,
  columns: SpreadsheetColumn[],
  agentName: string,
  branch: 'connected' | 'disconnected',
): CxGangguanFormAnswers {
  const existing = ticket.formAnswers;
  const safeName = formatSafeCustomerName(ticket);
  const rawPhone =
    ticket.customerPhone && !isMaskedPhoneValue(ticket.customerPhone)
      ? ticket.customerPhone
      : '';
  const idPelangganFromCell =
    pickCellByNormalizedNames(ticket, columns, ['idpelanggan', 'idpelangganproduk']) ||
    (ticket.cells.col_2 ?? '').trim();
  const sbuFromCell =
    pickCellByNormalizedNames(ticket, columns, ['namasbu', 'sbu']) ||
    (ticket.cells.col_8 ?? '').trim();
  const mappedSbu = mapRawSbuToGformSbu(sbuFromCell);

  const defaultAnswers: CxGangguanFormAnswers = {
    formVersion: 'gangguan_v1',
    namaOnlineCso: existing?.namaOnlineCso || ticket.assignedToName || agentName || '',
    namaPelanggan: existing?.namaPelanggan || safeName || '',
    noTelepon: existing?.noTelepon || rawPhone || '',
    idPelanggan: existing?.idPelanggan || idPelangganFromCell || '',
    idTiket: existing?.idTiket || ticket.ticketNo || (ticket.cells.col_1 ?? '') || '',
    sbu: existing?.sbu || mappedSbu || '',
    berhasilTerhubung: branch === 'connected' ? 'Ya' : 'Tidak',
  };

  if (!existing) {
    return defaultAnswers;
  }

  return {
    ...existing,
    ...defaultAnswers,
    berhasilTerhubung: branch === 'connected' ? 'Ya' : 'Tidak',
  };
}

export function getNextGangguanSectionId(
  sectionId: GangguanSectionId,
  answers: CxGangguanFormAnswers,
): GangguanSectionId | null {
  switch (sectionId) {
    case 'sec_1':
      return 'sec_2';
    case 'sec_2':
      if (answers.berhasilTerhubung === 'Ya') return 'sec_3';
      if (answers.berhasilTerhubung === 'Tidak') return 'sec_26';
      return null;
    case 'sec_3':
      if (answers.greetingStatus === 'Benar') return 'sec_4';
      if (answers.greetingStatus === 'Salah') return 'sec_5';
      return null;
    case 'sec_4':
      if (answers.kondisiInternet === 'Normal') return 'sec_8';
      if (
        answers.kondisiInternet === 'Normal tapi kendala' ||
        answers.kondisiInternet === 'Belum normal'
      ) {
        return 'sec_26';
      }
      return null;
    case 'sec_5':
      if (answers.mengetahuiProses === 'Ya, mengetahui') return 'sec_8';
      if (answers.mengetahuiProses === 'Tidak mengetahui') return 'sec_6';
      return null;
    case 'sec_6':
      if (answers.bersediaKontakLain === 'Ya') return 'sec_7';
      if (answers.bersediaKontakLain === 'Tidak') return 'sec_26';
      return null;
    case 'sec_7':
      return 'sec_26';
    case 'sec_8':
      if (answers.bersediaSurvei === 'Bersedia') return 'sec_11';
      if (answers.bersediaSurvei === 'Tidak bersedia') return 'sec_9';
      return null;
    case 'sec_9':
      if (answers.bersediaDihubungiLain === 'Ya') return 'sec_10';
      if (answers.bersediaDihubungiLain === 'Tidak') return 'sec_26';
      return null;
    case 'sec_10':
      return 'sec_26';
    case 'sec_11':
      if (answers.adaPetugasDatang === 'Ada petugas yang datang') return 'sec_11_petugas';
      if (answers.adaPetugasDatang === 'Tidak ada petugas yang datang') return 'sec_12';
      return null;
    case 'sec_11_petugas':
      return 'sec_12';
    case 'sec_12':
      if (answers.pilihanKontak === 'Contact Center') return 'sec_13';
      if (
        answers.pilihanKontak === 'Sales ICONNET' ||
        answers.pilihanKontak === 'Petugas Gangguan'
      ) {
        return 'sec_15';
      }
      return null;
    case 'sec_13':
      return answers.kanalCc ? 'sec_14' : null;
    case 'sec_14':
      return answers.ccMudahTerhubung && answers.ccCepatRespon && answers.ccMemberiSolusi
        ? 'sec_15'
        : null;
    case 'sec_15':
      if (answers.icrmSudahHubungkanMyIcon === 'Sudah') return 'sec_16';
      if (answers.icrmSudahHubungkanMyIcon === 'Belum') return 'sec_21';
      return null;
    case 'sec_16':
      if (answers.puasMyIcon === 'Ya') return 'sec_17';
      if (answers.puasMyIcon === 'Tidak' || answers.puasMyIcon === 'Tidak terjawab') return 'sec_18';
      return null;
    case 'sec_17':
      return 'sec_18';
    case 'sec_18':
      if (answers.kendalaMyIcon === 'Ya') return 'sec_19';
      if (answers.kendalaMyIcon === 'Tidak' || answers.kendalaMyIcon === 'Tidak terjawab') {
        return 'sec_20';
      }
      return null;
    case 'sec_19':
      return 'sec_20';
    case 'sec_20':
      return 'sec_25';
    case 'sec_21':
      return answers.downloadMyIcon ? 'sec_22' : null;
    case 'sec_22':
      if (answers.penggunaanMyIcon === 'Tidak terjawab') return 'sec_25';
      if (
        answers.penggunaanMyIcon === 'Sudah' ||
        answers.penggunaanMyIcon === 'Belum' ||
        answers.penggunaanMyIcon === 'Tidak tahu'
      ) {
        return 'sec_23';
      }
      return null;
    case 'sec_23':
      return 'sec_25';
    case 'sec_24':
      return answers.statusHubungkanAkun ? 'sec_26' : null;
    case 'sec_25':
      return 'sec_24';
    case 'sec_26':
      return answers.statusKelengkapan ? 'sec_27' : null;
    case 'sec_27':
      return null;
  }
}

export function getStartGangguanSectionId(branch: 'connected' | 'disconnected'): GangguanSectionId {
  return branch === 'connected' ? 'sec_3' : 'sec_26';
}

export function buildGangguanPath(
  branch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
): GangguanSectionId[] {
  const start = getStartGangguanSectionId(branch);
  const path: GangguanSectionId[] = [start];
  const seen = new Set<GangguanSectionId>(path);
  const cutOffAt =
    branch === 'connected' ? (answers.cutOffFromSection as GangguanSectionId | undefined) : undefined;
  let cur: GangguanSectionId | null = start;
  while (cur) {
    if (cutOffAt && cur === cutOffAt && cur !== 'sec_26' && cur !== 'sec_27') {
      break;
    }
    const next = getNextGangguanSectionId(cur, answers);
    if (!next || seen.has(next)) break;
    path.push(next);
    seen.add(next);
    cur = next;
  }
  if (cutOffAt && !seen.has('sec_26')) {
    path.push('sec_26');
    seen.add('sec_26');
    const afterStatus = getNextGangguanSectionId('sec_26', answers);
    if (afterStatus && !seen.has(afterStatus)) {
      path.push(afterStatus);
      seen.add(afterStatus);
    }
  }
  return path;
}

export function validateGangguanSection(
  sectionId: GangguanSectionId,
  answers: CxGangguanFormAnswers,
): string | null {
  switch (sectionId) {
    case 'sec_1':
      if (!answers.namaOnlineCso?.trim()) return 'Nama Online CSO wajib diisi.';
      if (!answers.namaPelanggan?.trim()) return 'Nama Pelanggan wajib diisi.';
      if (!answers.idTiket?.trim()) return 'ID Tiket wajib diisi.';
      if (!answers.sbu?.trim()) return 'SBU wajib dipilih.';
      return null;
    case 'sec_2':
      return answers.berhasilTerhubung ? null : 'Pilih status keterhubungan panggilan.';
    case 'sec_3':
      return answers.greetingStatus ? null : 'Pilih hasil konfirmasi identitas responden (Benar / Salah).';
    case 'sec_4':
      return answers.kondisiInternet ? null : 'Pilih status kondisi internet pelanggan saat ini.';
    case 'sec_5':
      if (!answers.namaResponderLain?.trim()) return 'Masukkan nama responden yang menerima telepon.';
      if (!answers.mengetahuiProses) return 'Pilih apakah responden mengetahui proses penanganan.';
      return null;
    case 'sec_6':
      return answers.bersediaKontakLain ? null : 'Pilih kesediaan memberikan nomor telepon pengganti.';
    case 'sec_7':
      return answers.kontakAlternatif?.trim()
        ? null
        : 'Masukkan nama dan nomor telepon yang bisa dihubungi.';
    case 'sec_8':
      return answers.bersediaSurvei ? null : 'Pilih kesediaan responden mengikuti survei.';
    case 'sec_9':
      return answers.bersediaDihubungiLain ? null : 'Pilih apakah bersedia dihubungi di jam lain.';
    case 'sec_10':
      return answers.waktuDihubungi?.trim()
        ? null
        : 'Masukkan tanggal dan jam yang diinginkan responden.';
    case 'sec_11':
      return answers.adaPetugasDatang ? null : 'Pilih informasi kedatangan petugas gangguan.';
    case 'sec_11_petugas':
      if (
        !answers.petugasMenghubungiSebelumDatang ||
        !answers.petugasSesuaiJadwal ||
        !answers.petugasCepatDatang ||
        !answers.lamaPetugasDatang ||
        !answers.petugasPakaiSeragamApd ||
        !answers.petugasRamahSopan ||
        !answers.petugasSelesaikanKendala ||
        !answers.petugasMintaBiayaTip
      ) {
        return 'Seluruh pertanyaan terkait kunjungan petugas gangguan (8 pertanyaan) wajib dijawab.';
      }
      return null;
    case 'sec_12':
      return answers.pilihanKontak ? null : 'Pilih pihak yang dihubungi pelanggan.';
    case 'sec_13':
      return answers.kanalCc ? null : 'Pilih media Contact Center yang digunakan.';
    case 'sec_14':
      if (!answers.ccMudahTerhubung || !answers.ccCepatRespon || !answers.ccMemberiSolusi) {
        return 'Ketiga pertanyaan terkait Contact Center wajib dijawab.';
      }
      return null;
    case 'sec_15':
      return answers.icrmSudahHubungkanMyIcon
        ? null
        : 'Pilih status hubungan akun MyICON+ pada ICRM.';
    case 'sec_16':
      return answers.puasMyIcon ? null : 'Pilih kepuasan pelanggan terhadap MyICON+.';
    case 'sec_17':
      return answers.fiturBermanfaatMyIcon?.trim()
        ? null
        : 'Masukkan fitur MyICON+ yang dirasa bermanfaat.';
    case 'sec_18':
      return answers.kendalaMyIcon ? null : 'Pilih apakah pelanggan mengalami kendala MyICON+.';
    case 'sec_19':
      return answers.detailKendalaMyIcon?.trim()
        ? null
        : 'Informasikan kendala yang pernah dialami pada MyICON+.';
    case 'sec_20':
      return null; // Opsional
    case 'sec_21':
      return answers.downloadMyIcon ? null : 'Pilih status unduhan aplikasi MyICON+.';
    case 'sec_22':
      return answers.penggunaanMyIcon ? null : 'Pilih status penggunaan aplikasi MyICON+.';
    case 'sec_23':
      return null;
    case 'sec_24':
      return answers.statusHubungkanAkun ? null : 'Pilih status keberhasilan hubungkan akun.';
    case 'sec_25':
      if (!answers.csatScore || answers.csatScore < 1 || answers.csatScore > 4) {
        return 'Skala CSAT (1-4) wajib dipilih.';
      }
      if (!answers.npsScore || answers.npsScore < 1 || answers.npsScore > 10) {
        return 'Skala NPS (1-10) wajib dipilih.';
      }
      if (!answers.saranIconnet?.trim()) {
        return 'Saran untuk meningkatkan layanan ICONNET wajib diisi.';
      }
      return null;
    case 'sec_26':
      return answers.statusKelengkapan ? null : 'Pilih status kelengkapan survei.';
    case 'sec_27':
      if (!answers.keteranganTambahan?.trim()) return 'Masukkan keterangan tambahan.';
      if (!answers.tindakLanjutNs || answers.tindakLanjutNs.length === 0) {
        return 'Pilih minimal satu opsi tindak lanjut Negative Solver.';
      }
      return null;
  }
}

const SECTION_FIELDS: Record<GangguanSectionId, Array<keyof CxGangguanFormAnswers>> = {
  sec_1: ['namaOnlineCso', 'namaPelanggan', 'noTelepon', 'idPelanggan', 'idTiket', 'sbu'],
  sec_2: ['berhasilTerhubung'],
  sec_3: ['greetingStatus'],
  sec_4: ['kondisiInternet'],
  sec_5: ['namaResponderLain', 'mengetahuiProses'],
  sec_6: ['bersediaKontakLain'],
  sec_7: ['kontakAlternatif'],
  sec_8: ['bersediaSurvei'],
  sec_9: ['bersediaDihubungiLain'],
  sec_10: ['waktuDihubungi'],
  sec_11: ['adaPetugasDatang'],
  sec_11_petugas: [
    'petugasMenghubungiSebelumDatang',
    'petugasSesuaiJadwal',
    'petugasCepatDatang',
    'lamaPetugasDatang',
    'petugasPakaiSeragamApd',
    'petugasRamahSopan',
    'petugasSelesaikanKendala',
    'petugasMintaBiayaTip',
  ],
  sec_12: ['pilihanKontak'],
  sec_13: ['kanalCc'],
  sec_14: ['ccMudahTerhubung', 'ccCepatRespon', 'ccMemberiSolusi'],
  sec_15: ['icrmSudahHubungkanMyIcon'],
  sec_16: ['puasMyIcon'],
  sec_17: ['fiturBermanfaatMyIcon'],
  sec_18: ['kendalaMyIcon'],
  sec_19: ['detailKendalaMyIcon'],
  sec_20: ['saranMyIcon'],
  sec_21: ['downloadMyIcon'],
  sec_22: ['penggunaanMyIcon'],
  sec_23: [],
  sec_24: ['statusHubungkanAkun'],
  sec_25: ['csatScore', 'npsScore', 'saranIconnet'],
  sec_26: ['statusKelengkapan'],
  sec_27: ['keteranganTambahan', 'tindakLanjutNs'],
};

export function sanitizeGangguanAnswersForSubmit(
  branch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
): CxGangguanFormAnswers {
  const path = buildGangguanPath(branch, answers);
  const keepSections = new Set<GangguanSectionId>(['sec_1', 'sec_2', ...path]);
  const out: CxGangguanFormAnswers = {
    formVersion: 'gangguan_v1',
  };

  for (const sec of keepSections) {
    for (const field of SECTION_FIELDS[sec]) {
      const value = answers[field];
      if (value !== undefined) {
        (out as Record<string, unknown>)[field] = value;
      }
    }
  }
  if (branch === 'connected' && answers.cutOffFromSection) {
    out.cutOffFromSection = answers.cutOffFromSection;
  }
  return out;
}

export function deriveDefaultBucketStatusFromGangguan(
  branch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
): CxCallStatus {
  if (branch === 'disconnected') return 'disconnected';
  if (answers.cutOffFromSection) return 'callback';
  if (answers.bersediaDihubungiLain === 'Ya' || answers.bersediaKontakLain === 'Ya') {
    return 'callback';
  }
  return 'completed';
}

export function deriveGangguanSubmissionPayload(
  branch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
  options: {
    disconnectedOutcome: Exclude<CxCallOutcome, 'tersambung'>;
    callStatus: CxCallStatus;
    callbackAt: string;
  },
): {
  serviceType: 'keluhan';
  callOutcome: CxCallOutcome;
  conformityStatus: CxConformityStatus;
  callStatus: CxCallStatus;
  discrepancyReason: string | null;
  agentNotes: string | null;
  callbackAt: string | null;
  formAnswers: CxGangguanFormAnswers;
} {
  const cleanedAnswers = sanitizeGangguanAnswersForSubmit(branch, {
    ...answers,
    berhasilTerhubung: branch === 'connected' ? 'Ya' : 'Tidak',
  });

  const callOutcome: CxCallOutcome =
    branch === 'connected' ? 'tersambung' : options.disconnectedOutcome;

  let conformityStatus: CxConformityStatus = 'belum_terkonfirmasi';
  let discrepancyReason: string | null = null;

  if (branch === 'connected') {
    if (
      cleanedAnswers.kondisiInternet === 'Normal tapi kendala' ||
      cleanedAnswers.kondisiInternet === 'Belum normal'
    ) {
      conformityStatus = 'tidak_sesuai';
      discrepancyReason =
        cleanedAnswers.keteranganTambahan?.trim() ||
        `Kondisi internet: ${cleanedAnswers.kondisiInternet}`;
    } else if (cleanedAnswers.kondisiInternet === 'Normal') {
      conformityStatus = 'sesuai';
    }
  }

  return {
    serviceType: 'keluhan',
    callOutcome,
    conformityStatus,
    callStatus: options.callStatus,
    discrepancyReason,
    agentNotes: cleanedAnswers.keteranganTambahan?.trim() || null,
    callbackAt: options.callStatus === 'callback' ? normalizeCallbackForPayload(options.callbackAt) : null,
    formAnswers: cleanedAnswers,
  };
}

export function extractGangguanSummaryItems(
  answers: CxGangguanFormAnswers,
): Array<{ label: string; value: string }> {
  const items: Array<{ label: string; value: string }> = [];
  const push = (label: string, val?: string | number | null) => {
    if (val === undefined || val === null) return;
    const str = String(val).trim();
    if (str) items.push({ label, value: str });
  };

  push('SBU', answers.sbu);
  push('Berhasil Terhubung', answers.berhasilTerhubung);
  push('Greeting Identitas', answers.greetingStatus);
  push('Kondisi Internet', answers.kondisiInternet);
  push('Responder Pengganti', answers.namaResponderLain);
  push('Mengetahui Proses', answers.mengetahuiProses);
  push('Kesediaan Kontak Pengganti', answers.bersediaKontakLain);
  push('Kontak Alternatif', answers.kontakAlternatif);
  push('Kesediaan Survei', answers.bersediaSurvei);
  push('Bersedia Jam Lain', answers.bersediaDihubungiLain);
  push('Waktu Dihubungi Kembali', answers.waktuDihubungi);
  push('Petugas Gangguan', answers.adaPetugasDatang);
  push('Petugas Menghubungi Sebelum Datang', answers.petugasMenghubungiSebelumDatang);
  push('Waktu Kedatangan Sesuai Jadwal', answers.petugasSesuaiJadwal);
  push('Petugas Cepat Datang Setelah Lapor', answers.petugasCepatDatang);
  push('Lama Petugas Datang Setelah Lapor', answers.lamaPetugasDatang);
  push('Petugas Pakai Seragam & APD', answers.petugasPakaiSeragamApd);
  push('Petugas Ramah & Sopan', answers.petugasRamahSopan);
  push('Petugas Menyelesaikan Kendala', answers.petugasSelesaikanKendala);
  push('Petugas Minta/Terima Biaya/Tip', answers.petugasMintaBiayaTip);
  push('Pilihan Kontak', answers.pilihanKontak);
  push('Kanal Contact Center', answers.kanalCc);
  if (answers.ccMudahTerhubung || answers.ccCepatRespon || answers.ccMemberiSolusi) {
    push(
      'Evaluasi Contact Center',
      [
        answers.ccMudahTerhubung ? `Mudah: ${answers.ccMudahTerhubung}` : '',
        answers.ccCepatRespon ? `Cepat: ${answers.ccCepatRespon}` : '',
        answers.ccMemberiSolusi ? `Solusi: ${answers.ccMemberiSolusi}` : '',
      ]
        .filter(Boolean)
        .join(' • '),
    );
  }
  push('Data ICRM Akun MyICON+', answers.icrmSudahHubungkanMyIcon);
  push('Puas MyICON+', answers.puasMyIcon);
  push('Fitur Bermanfaat MyICON+', answers.fiturBermanfaatMyIcon);
  push('Kendala MyICON+', answers.kendalaMyIcon);
  push('Detail Kendala MyICON+', answers.detailKendalaMyIcon);
  push('Saran MyICON+', answers.saranMyIcon);
  push('Download MyICON+', answers.downloadMyIcon);
  push('Penggunaan MyICON+', answers.penggunaanMyIcon);
  push('Status Hubungkan Akun MyICON+', answers.statusHubungkanAkun);
  if (answers.csatScore !== undefined || answers.npsScore !== undefined) {
    push('CSAT / NPS', `CSAT ${answers.csatScore ?? '—'} / NPS ${answers.npsScore ?? '—'}`);
  }
  push('Saran Layanan ICONNET', answers.saranIconnet);
  push('Status Survei Terputus', answers.cutOffFromSection ? 'Cut Off (Callback)' : undefined);
  push('Status Kelengkapan Survei', answers.statusKelengkapan);
  push('Keterangan Tambahan', answers.keteranganTambahan);
  if (answers.tindakLanjutNs?.length) {
    push('Tindak Lanjut Negative Solver', answers.tindakLanjutNs.join('; '));
  }

  return items;
}

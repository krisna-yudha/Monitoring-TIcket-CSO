import type {
  CxCallOutcome,
  CxCallStatus,
  CxConformityStatus,
  CxGangguanFormAnswers,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../types/spreadsheet';
import {
  GANGGUAN_NS_FOLLOWUP_OPTIONS,
  GANGGUAN_SBU_OPTIONS,
  getGreetingTimePeriod,
  mapRawSbuToGformSbu,
} from './cxGangguanForm';
import { isEncryptedIcrmValue } from './cxLabels';

export {
  GANGGUAN_NS_FOLLOWUP_OPTIONS as AKTIVASI_NS_FOLLOWUP_OPTIONS,
  GANGGUAN_SBU_OPTIONS as AKTIVASI_SBU_OPTIONS,
  getGreetingTimePeriod,
  mapRawSbuToGformSbu,
};

export type AktivasiSectionId =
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
  | 'sec_12'
  | 'sec_13'
  | 'sec_14'
  | 'sec_14b1'
  | 'sec_14c'
  | 'sec_14d'
  | 'sec_14e'
  | 'sec_14b2'
  | 'sec_15'
  | 'sec_16'
  | 'sec_17'
  | 'sec_18';

export const AKTIVASI_MEDIA_PENDAFTARAN_OPTIONS = [
  'PLN Mobile',
  'Sales ICONNET',
  'Contact Center',
  'MyICON+',
  'Tidak Terjawab',
] as const;

export const AKTIVASI_REALISASI_OPTIONS = [
  '1 - 3 hari',
  '4 - 6 hari',
  '7 - 9 hari',
  '>= 10 hari',
] as const;

export const AKTIVASI_SECTION_TITLES: Record<AktivasiSectionId, string> = {
  sec_1: 'Bagian 1: Data Responden Aktivasi',
  sec_2: 'Bagian 2: Berhasil Dihubungi atau Tidak',
  sec_3: 'Bagian 3: Greeting',
  sec_4: 'Bagian 4: Nama Responder Salah',
  sec_5: 'Bagian 5: Tidak Mengetahui Proses Pemasangan',
  sec_6: 'Bagian 6: No Telepon Bisa Dihubungi',
  sec_7: 'Bagian 7: Kesediaan Mengikuti Survei',
  sec_8: 'Bagian 8: Tidak Bersedia Mengikuti Survei',
  sec_9: 'Bagian 9: Waktu Lain Menghubungi',
  sec_10: 'Bagian 10: Kondisi Layanan ICONNET',
  sec_11: 'Bagian 11: Terdapat Kendala',
  sec_12: 'Bagian 12: Pertanyaan Pendaftaran dan Aktivasi',
  sec_13: 'Bagian 13: Download MyICON+',
  sec_14: 'Bagian 14: Penggunaan MyICON+',
  sec_14b1: 'Bagian 14b-1: Panduan Mengunduh & Menghubungkan MyICON+',
  sec_14c: 'Bagian 14c: Hubungkan Akun MyICON+',
  sec_14d: 'Bagian 14d: Informasi Akun Belum Terhubung',
  sec_14e: 'Bagian 14e: Informasi Akan Ditindaklanjuti NS',
  sec_14b2: 'Bagian 14b-2: Panduan Menggunakan Aplikasi MyICON+',
  sec_15: 'Bagian 15: CSAT dan NPS',
  sec_16: 'Bagian 16: Status Hubungkan Akun MyICON+',
  sec_17: 'Bagian 17: Status Survei',
  sec_18: 'Bagian 18: Keterangan & Tindak Lanjut NS',
};

function createCellReader(ticket: CxTicketRecord, columns: SpreadsheetColumn[]) {
  const normKeyMap = new Map<string, string>();
  for (const col of columns) {
    const norm = col.label.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (norm && !normKeyMap.has(norm)) {
      normKeyMap.set(norm, col.key);
    }
  }
  const pick = (candidates: string[]): string => {
    for (const name of candidates) {
      const key = normKeyMap.get(name);
      if (!key) continue;
      const val = (ticket.cells[key] ?? '').trim();
      if (val && val !== '-' && !isEncryptedIcrmValue(val)) {
        return val;
      }
    }
    return '';
  };
  return { pick };
}

export function buildInitialAktivasiAnswers(
  ticket: CxTicketRecord,
  columns: SpreadsheetColumn[],
  agentName: string,
  connectionBranch: 'connected' | 'disconnected',
): CxGangguanFormAnswers {
  const existing = ticket.formAnswers?.formVersion === 'aktivasi_v1' ? ticket.formAnswers : null;
  const { pick } = createCellReader(ticket, columns);

  const rawCustomerName =
    existing?.namaPelanggan ||
    (ticket.customerName && ticket.customerName !== '-' && !isEncryptedIcrmValue(ticket.customerName)
      ? ticket.customerName
      : '') ||
    pick(['namapelanggan', 'namacustomer', 'customername', 'nama']);

  const rawPhone =
    existing?.noTelepon ||
    (ticket.customerPhone && ticket.customerPhone !== '-' && !isEncryptedIcrmValue(ticket.customerPhone)
      ? ticket.customerPhone
      : '') ||
    pick(['teleponhp', 'notelepon', 'nohp', 'nomorhp', 'telepon', 'telp']);

  const rawIdPelanggan =
    existing?.idPelanggan ||
    pick(['idpelanggan', 'idpelangganproduk', 'idpln', 'idpermohonanproduk']);

  const rawIdPermohonan =
    existing?.idPermohonan ||
    pick(['idpermohonan', 'notiketpermohonan', 'notiket', 'idtiket']) ||
    ticket.ticketNo ||
    '';

  const rawSbu = existing?.sbu || pick(['namasbu', 'sbu', 'regional', 'wilayah']);
  const matchedSbu = rawSbu
    ? (GANGGUAN_SBU_OPTIONS.includes(rawSbu as (typeof GANGGUAN_SBU_OPTIONS)[number])
        ? rawSbu
        : mapRawSbuToGformSbu(rawSbu))
    : '';

  const base: CxGangguanFormAnswers = {
    ...(existing ?? {}),
    formVersion: 'aktivasi_v1',
    namaOnlineCso: existing?.namaOnlineCso || ticket.assignedToName || agentName,
    namaPelanggan: rawCustomerName,
    noTelepon: rawPhone,
    idPelanggan: rawIdPelanggan,
    idPermohonan: rawIdPermohonan,
    sbu: matchedSbu || undefined,
    berhasilTerhubung: connectionBranch === 'disconnected' ? 'Tidak' : 'Ya',
  };

  if (connectionBranch === 'disconnected') {
    base.statusKelengkapan = 'Tidak lengkap';
  }

  return base;
}

export function getStartAktivasiSectionId(
  connectionBranch: 'connected' | 'disconnected',
): AktivasiSectionId {
  return connectionBranch === 'disconnected' ? 'sec_18' : 'sec_3';
}

export function getNextAktivasiSectionId(
  current: AktivasiSectionId,
  answers: CxGangguanFormAnswers,
): AktivasiSectionId | null {
  switch (current) {
    case 'sec_1':
      return answers.berhasilTerhubung === 'Tidak' ? 'sec_17' : 'sec_2';
    case 'sec_2':
      return answers.berhasilTerhubung === 'Ya' ? 'sec_3' : 'sec_17';
    case 'sec_3':
      return answers.greetingStatus === 'Salah' ? 'sec_4' : 'sec_7';
    case 'sec_4':
      return answers.mengetahuiProses === 'Tidak mengetahui' ? 'sec_5' : 'sec_7';
    case 'sec_5':
      return answers.bersediaKontakLain === 'Ya' ? 'sec_6' : 'sec_17';
    case 'sec_6':
      return 'sec_17';
    case 'sec_7':
      return answers.bersediaSurvei === 'Tidak bersedia' ? 'sec_8' : 'sec_10';
    case 'sec_8':
      return answers.bersediaDihubungiLain === 'Ya' ? 'sec_9' : 'sec_17';
    case 'sec_9':
      return 'sec_17';
    case 'sec_10':
      if (answers.layananBisaDigunakan === 'Bisa') return 'sec_12';
      if (answers.layananBisaDigunakan === 'Bisa namun kendala') return 'sec_11';
      return 'sec_17';
    case 'sec_11':
      return answers.lanjutSurveiKendala === 'Lanjut survei' ? 'sec_12' : 'sec_17';
    case 'sec_12':
      return 'sec_13';
    case 'sec_13':
      if (answers.downloadMyIcon === 'Sudah') return 'sec_14';
      if (answers.downloadMyIcon === 'Belum' || answers.downloadMyIcon === 'Tidak tahu') {
        return 'sec_14b1';
      }
      return 'sec_15';
    case 'sec_14':
      if (answers.penggunaanMyIcon === 'Sudah') return 'sec_14c';
      if (answers.penggunaanMyIcon === 'Belum' || answers.penggunaanMyIcon === 'Tidak tahu') {
        return 'sec_14b2';
      }
      return 'sec_15';
    case 'sec_14b1':
      return 'sec_15';
    case 'sec_14c':
      if (answers.hubungkanAkunMyIcon === 'Sudah') return 'sec_14d';
      if (
        answers.hubungkanAkunMyIcon === 'Belum' ||
        answers.hubungkanAkunMyIcon === 'Tidak tahu'
      ) {
        return 'sec_14b2';
      }
      return 'sec_15';
    case 'sec_14d':
      if (answers.namaAkunSesuaiDidaftarkan === 'Ya') return 'sec_14e';
      if (answers.namaAkunSesuaiDidaftarkan === 'Tidak') return 'sec_14b2';
      return 'sec_15';
    case 'sec_14e':
    case 'sec_14b2':
      return 'sec_15';
    case 'sec_15':
      return 'sec_16';
    case 'sec_16':
      return 'sec_17';
    case 'sec_17':
      return 'sec_18';
    case 'sec_18':
      return null;
  }
}

export function buildAktivasiPath(
  connectionBranch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
): AktivasiSectionId[] {
  if (connectionBranch === 'disconnected') {
    return ['sec_18'];
  }
  const path: AktivasiSectionId[] = [];
  let cursor: AktivasiSectionId | null = 'sec_3';
  const visited = new Set<AktivasiSectionId>();
  while (cursor && !visited.has(cursor)) {
    path.push(cursor);
    visited.add(cursor);
    cursor = getNextAktivasiSectionId(cursor, answers);
  }
  return path;
}

export function validateAktivasiSection(
  section: AktivasiSectionId,
  answers: CxGangguanFormAnswers,
): string | null {
  switch (section) {
    case 'sec_1': {
      if (!answers.namaOnlineCso?.trim()) return 'Nama Online CSO wajib diisi.';
      if (!answers.namaPelanggan?.trim()) return 'Nama Pelanggan wajib diisi.';
      if (!answers.idPermohonan?.trim()) return 'ID Permohonan wajib diisi.';
      if (!answers.sbu?.trim()) return 'Wilayah SBU wajib dipilih.';
      return null;
    }
    case 'sec_2':
      return answers.berhasilTerhubung ? null : 'Pilih apakah panggilan berhasil terhubung.';
    case 'sec_3':
      return answers.greetingStatus ? null : 'Pilih hasil konfirmasi Greeting (Benar / Salah).';
    case 'sec_4':
      if (!answers.namaResponderLain?.trim()) {
        return 'Isi nama orang yang berbicara saat ini.';
      }
      if (!answers.mengetahuiProses) {
        return 'Pilih apakah lawan bicara mengetahui proses pemasangan ICONNET.';
      }
      return null;
    case 'sec_5':
      return answers.bersediaKontakLain
        ? null
        : 'Pilih apakah pelanggan bersedia memberikan nomor kontak lain.';
    case 'sec_6':
      return answers.kontakAlternatif?.trim()
        ? null
        : 'Isi Nama dan No telepon yang bisa dihubungi.';
    case 'sec_7':
      return answers.bersediaSurvei
        ? null
        : 'Pilih kesediaan pelanggan untuk mengikuti survei.';
    case 'sec_8':
      return answers.bersediaDihubungiLain
        ? null
        : 'Pilih apakah pelanggan bersedia dihubungi di jam lain.';
    case 'sec_9':
      return answers.waktuDihubungi?.trim()
        ? null
        : 'Isi waktu (tanggal dan jam) yang diinginkan untuk dihubungi kembali.';
    case 'sec_10':
      return answers.layananBisaDigunakan
        ? null
        : 'Pilih apakah layanan ICONNET sudah bisa digunakan.';
    case 'sec_11':
      return answers.lanjutSurveiKendala
        ? null
        : 'Pilih apakah pelanggan ingin melanjutkan survei terkait kendala.';
    case 'sec_12': {
      if (!answers.mudahMendaftar) return 'Jawab pertanyaan kemudahan mendaftar layanan.';
      if (!answers.mediaPendaftaran) return 'Pilih media pendaftaran yang digunakan pelanggan.';
      if (!answers.petugasCepatSurveiInstalasi) {
        return 'Jawab pertanyaan kecepatan petugas melakukan survei dan instalasi.';
      }
      if (!answers.petugasMintaBiayaTip) {
        return 'Jawab pertanyaan mengenai permintaan tambahan biaya / tip.';
      }
      if (!answers.penjelasanKetentuanBerlangganan) {
        return 'Jawab pertanyaan mengenai penjelasan ketentuan berlangganan.';
      }
      if (!answers.realisasiPemasangan) {
        return 'Pilih lama realisasi pemasangan internet sejak pembayaran.';
      }
      if (!answers.pemasanganPerangkatRapi) {
        return 'Jawab pertanyaan mengenai kerapian pemasangan perangkat.';
      }
      if (!answers.petugasRamahSopan) {
        return 'Jawab pertanyaan mengenai keramahan dan kesopanan petugas.';
      }
      if (!answers.petugasPakaiSeragamApd) {
        return 'Jawab pertanyaan mengenai seragam dan atribut perlindungan diri petugas.';
      }
      if (!answers.kecepatanSesuaiPaket) {
        return 'Jawab pertanyaan kesesuaian kecepatan internet dengan paket.';
      }
      if (!answers.pernahHubungiCc) {
        return 'Jawab apakah pelanggan pernah menghubungi Contact Center ICONNET.';
      }
      return null;
    }
    case 'sec_13':
      return answers.downloadMyIcon
        ? null
        : 'Pilih apakah pelanggan sudah mengunduh aplikasi MyICON+.';
    case 'sec_14':
      return answers.penggunaanMyIcon
        ? null
        : 'Pilih apakah pelanggan sudah pernah menggunakan aplikasi MyICON+.';
    case 'sec_14c':
      return answers.hubungkanAkunMyIcon
        ? null
        : 'Pilih apakah pelanggan sudah menghubungkan akun pada MyICON+.';
    case 'sec_14d':
      return answers.namaAkunSesuaiDidaftarkan
        ? null
        : 'Pilih kesesuaian nama pelanggan pada akun terhubung.';
    case 'sec_14b1':
    case 'sec_14e':
    case 'sec_14b2':
      return null;
    case 'sec_15':
      if (!answers.csatScore || answers.csatScore < 1 || answers.csatScore > 4) {
        return 'Pilih skor kepuasan keseluruhan (CSAT 1–4).';
      }
      if (!answers.npsScore || answers.npsScore < 1 || answers.npsScore > 10) {
        return 'Pilih skor rekomendasi (NPS 1–10).';
      }
      if (!answers.saranIconnet?.trim()) {
        return 'Isi saran untuk meningkatkan layanan ICONNET (atau ketik "Tidak ada").';
      }
      return null;
    case 'sec_16':
      return answers.statusHubungkanAkun
        ? null
        : 'Pilih status hubungkan akun MyICON+.';
    case 'sec_17':
      return answers.statusKelengkapan ? null : 'Pilih status kelengkapan survei.';
    case 'sec_18':
      if (!answers.keteranganTambahan?.trim()) {
        return 'Masukkan keterangan tambahan.';
      }
      if (!answers.tindakLanjutNs?.length) {
        return 'Pilih minimal satu tindak lanjut Negative Solver.';
      }
      return null;
  }
}

export function sanitizeAktivasiAnswersForSubmit(
  connectionBranch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
): CxGangguanFormAnswers {
  const cleaned: CxGangguanFormAnswers = {
    formVersion: 'aktivasi_v1',
    namaOnlineCso: answers.namaOnlineCso?.trim(),
    namaPelanggan: answers.namaPelanggan?.trim(),
    noTelepon: answers.noTelepon?.trim(),
    idPelanggan: answers.idPelanggan?.trim(),
    idPermohonan: answers.idPermohonan?.trim(),
    sbu: answers.sbu?.trim(),
    berhasilTerhubung: connectionBranch === 'disconnected' ? 'Tidak' : 'Ya',
    statusKelengkapan:
      connectionBranch === 'disconnected' ? 'Tidak lengkap' : answers.statusKelengkapan,
    keteranganTambahan: answers.keteranganTambahan?.trim(),
    tindakLanjutNs: answers.tindakLanjutNs?.length ? [...answers.tindakLanjutNs] : undefined,
  };

  if (connectionBranch === 'disconnected') {
    return cleaned;
  }

  const path = new Set(buildAktivasiPath(connectionBranch, answers));
  if (path.has('sec_3')) cleaned.greetingStatus = answers.greetingStatus;
  if (path.has('sec_4')) {
    cleaned.namaResponderLain = answers.namaResponderLain?.trim();
    cleaned.mengetahuiProses = answers.mengetahuiProses;
  }
  if (path.has('sec_5')) cleaned.bersediaKontakLain = answers.bersediaKontakLain;
  if (path.has('sec_6')) cleaned.kontakAlternatif = answers.kontakAlternatif?.trim();
  if (path.has('sec_7')) cleaned.bersediaSurvei = answers.bersediaSurvei;
  if (path.has('sec_8')) cleaned.bersediaDihubungiLain = answers.bersediaDihubungiLain;
  if (path.has('sec_9')) cleaned.waktuDihubungi = answers.waktuDihubungi?.trim();
  if (path.has('sec_10')) cleaned.layananBisaDigunakan = answers.layananBisaDigunakan;
  if (path.has('sec_11')) cleaned.lanjutSurveiKendala = answers.lanjutSurveiKendala;
  if (path.has('sec_12')) {
    cleaned.mudahMendaftar = answers.mudahMendaftar;
    cleaned.mediaPendaftaran = answers.mediaPendaftaran;
    cleaned.petugasCepatSurveiInstalasi = answers.petugasCepatSurveiInstalasi;
    cleaned.petugasMintaBiayaTip = answers.petugasMintaBiayaTip;
    cleaned.penjelasanKetentuanBerlangganan = answers.penjelasanKetentuanBerlangganan;
    cleaned.realisasiPemasangan = answers.realisasiPemasangan;
    cleaned.pemasanganPerangkatRapi = answers.pemasanganPerangkatRapi;
    cleaned.petugasRamahSopan = answers.petugasRamahSopan;
    cleaned.petugasPakaiSeragamApd = answers.petugasPakaiSeragamApd;
    cleaned.kecepatanSesuaiPaket = answers.kecepatanSesuaiPaket;
    cleaned.pernahHubungiCc = answers.pernahHubungiCc;
  }
  if (path.has('sec_13')) cleaned.downloadMyIcon = answers.downloadMyIcon;
  if (path.has('sec_14')) cleaned.penggunaanMyIcon = answers.penggunaanMyIcon;
  if (path.has('sec_14c')) cleaned.hubungkanAkunMyIcon = answers.hubungkanAkunMyIcon;
  if (path.has('sec_14d')) cleaned.namaAkunSesuaiDidaftarkan = answers.namaAkunSesuaiDidaftarkan;
  if (path.has('sec_15')) {
    cleaned.csatScore = answers.csatScore;
    cleaned.npsScore = answers.npsScore;
    cleaned.saranIconnet = answers.saranIconnet?.trim();
  }
  if (path.has('sec_16')) cleaned.statusHubungkanAkun = answers.statusHubungkanAkun;

  return cleaned;
}

export function deriveDefaultBucketStatusFromAktivasi(
  connectionBranch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
): CxCallStatus {
  if (connectionBranch === 'disconnected') return 'disconnected';
  if (answers.bersediaDihubungiLain === 'Ya' || answers.bersediaKontakLain === 'Ya') {
    return 'callback';
  }
  return 'completed';
}

export function deriveAktivasiSubmissionPayload(
  connectionBranch: 'connected' | 'disconnected',
  answers: CxGangguanFormAnswers,
  options: {
    disconnectedOutcome: Exclude<CxCallOutcome, 'tersambung'>;
    callStatus: CxCallStatus;
    callbackAt?: string;
  },
): {
  serviceType: 'new_activation';
  callOutcome: CxCallOutcome;
  conformityStatus: CxConformityStatus;
  callStatus: CxCallStatus;
  discrepancyReason: string | null;
  agentNotes: string;
  callbackAt: string | null;
  formAnswers: CxGangguanFormAnswers;
} {
  const sanitized = sanitizeAktivasiAnswersForSubmit(connectionBranch, answers);

  let conformityStatus: CxConformityStatus = 'belum_terkonfirmasi';
  const findings: string[] = [];

  if (connectionBranch === 'connected') {
    if (
      sanitized.layananBisaDigunakan === 'Tidak bisa' ||
      sanitized.layananBisaDigunakan === 'Bisa namun kendala'
    ) {
      conformityStatus = 'tidak_sesuai';
      findings.push(
        sanitized.layananBisaDigunakan === 'Tidak bisa'
          ? 'Layanan ICONNET belum bisa digunakan'
          : 'Layanan dapat digunakan namun terdapat kendala',
      );
    }
    if (sanitized.kecepatanSesuaiPaket === 'Tidak') {
      conformityStatus = 'tidak_sesuai';
      findings.push('Kecepatan internet tidak sesuai paket yang dipilih');
    }
    if (sanitized.petugasMintaBiayaTip === 'Ya') {
      conformityStatus = 'tidak_sesuai';
      findings.push('Petugas meminta/menerima tambahan biaya atau tip');
    }
    if (sanitized.csatScore !== undefined && sanitized.csatScore <= 2) {
      conformityStatus = 'tidak_sesuai';
      findings.push(`Skor kepuasan CSAT rendah (${sanitized.csatScore}/4)`);
    }

    if (
      conformityStatus !== 'tidak_sesuai' &&
      sanitized.mengetahuiProses !== 'Tidak mengetahui' &&
      sanitized.bersediaSurvei !== 'Tidak bersedia' &&
      sanitized.layananBisaDigunakan === 'Bisa'
    ) {
      conformityStatus = 'sesuai';
    }
  }

  const discrepancyReason =
    conformityStatus === 'tidak_sesuai'
      ? [findings.join('; '), sanitized.keteranganTambahan].filter(Boolean).join(' — ') ||
        'Layanan / aktivasi belum sesuai'
      : null;

  const agentNotesParts = [
    sanitized.keteranganTambahan,
    sanitized.saranIconnet ? `Saran: ${sanitized.saranIconnet}` : '',
    sanitized.tindakLanjutNs?.length ? `NS: ${sanitized.tindakLanjutNs.join(', ')}` : '',
  ].filter(Boolean);

  return {
    serviceType: 'new_activation',
    callOutcome: connectionBranch === 'connected' ? 'tersambung' : options.disconnectedOutcome,
    conformityStatus,
    callStatus: options.callStatus,
    discrepancyReason,
    agentNotes: agentNotesParts.join(' • '),
    callbackAt: options.callStatus === 'callback' ? options.callbackAt || null : null,
    formAnswers: sanitized,
  };
}

export function extractAktivasiSummaryItems(
  answers?: CxGangguanFormAnswers | null,
): Array<{ label: string; value: string }> {
  if (!answers) return [];
  const items: Array<{ label: string; value: string }> = [];
  const add = (label: string, val?: string | number | string[]) => {
    if (val === undefined || val === null) return;
    if (Array.isArray(val)) {
      if (val.length > 0) items.push({ label, value: val.join('; ') });
      return;
    }
    const text = typeof val === 'number' ? String(val) : val.trim();
    if (text) items.push({ label, value: text });
  };

  add('Nama Online CSO', answers.namaOnlineCso);
  add('SBU', answers.sbu);
  add('ID Pelanggan', answers.idPelanggan);
  add('ID Permohonan', answers.idPermohonan);
  add('Berhasil Terhubung', answers.berhasilTerhubung);
  add('Greeting', answers.greetingStatus);
  add('Responder Lain', answers.namaResponderLain);
  add('Mengetahui Proses', answers.mengetahuiProses);
  add('Bersedia Kontak Lain', answers.bersediaKontakLain);
  add('Kontak Bisa Dihubungi', answers.kontakAlternatif);
  add('Bersedia Survei', answers.bersediaSurvei);
  add('Bersedia Dihubungi Jam Lain', answers.bersediaDihubungiLain);
  add('Jadwal Hubungi Ulang', answers.waktuDihubungi);
  add('Layanan Bisa Digunakan', answers.layananBisaDigunakan);
  add('Lanjut Survei Kendala', answers.lanjutSurveiKendala);
  add('Mudah Mendaftar', answers.mudahMendaftar);
  add('Media Pendaftaran', answers.mediaPendaftaran);
  add('Petugas Cepat Survei & Instalasi', answers.petugasCepatSurveiInstalasi);
  add('Petugas Minta Biaya / Tip', answers.petugasMintaBiayaTip);
  add('Penjelasan Ketentuan Berlangganan', answers.penjelasanKetentuanBerlangganan);
  add('Realisasi Pemasangan', answers.realisasiPemasangan);
  add('Pemasangan Perangkat Rapi', answers.pemasanganPerangkatRapi);
  add('Petugas Ramah & Sopan', answers.petugasRamahSopan);
  add('Seragam & Atribut APD', answers.petugasPakaiSeragamApd);
  add('Kecepatan Sesuai Paket', answers.kecepatanSesuaiPaket);
  add('Pernah Hubungi Contact Center', answers.pernahHubungiCc);
  add('Download MyICON+', answers.downloadMyIcon);
  add('Penggunaan MyICON+', answers.penggunaanMyIcon);
  add('Hubungkan Akun MyICON+', answers.hubungkanAkunMyIcon);
  add('Nama Akun Sesuai Pendaftaran', answers.namaAkunSesuaiDidaftarkan);
  if (answers.csatScore !== undefined) add('Skor CSAT (1-4)', `${answers.csatScore}/4`);
  if (answers.npsScore !== undefined) add('Skor NPS (1-10)', `${answers.npsScore}/10`);
  add('Saran Layanan ICONNET', answers.saranIconnet);
  add('Status Hubungkan Akun MyICON+', answers.statusHubungkanAkun);
  add('Status Survei', answers.statusKelengkapan);
  add('Keterangan Tambahan', answers.keteranganTambahan);
  add('Tindak Lanjut NS', answers.tindakLanjutNs);

  return items;
}

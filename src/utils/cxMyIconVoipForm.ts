import type {
  CxCallOutcome,
  CxCallStatus,
  CxMyIconVoipFormAnswers,
  CxMyIconVoipSurveyRecord,
} from '../types/spreadsheet';
import { formatCallbackInputDisplay, normalizeCallbackForPayload } from './cxCallbackSchedule';
import { GANGGUAN_SBU_OPTIONS, getGreetingTimePeriod } from './cxGangguanForm';

export const MYICON_VOIP_SBU_OPTIONS = GANGGUAN_SBU_OPTIONS;
export { getGreetingTimePeriod };

export type MyIconVoipSectionId =
  | 'sec_1'
  | 'sec_3'
  | 'sec_4'
  | 'sec_5'
  | 'sec_6'
  | 'sec_7'
  | 'sec_7b'
  | 'sec_8'
  | 'sec_9'
  | 'sec_10'
  | 'sec_11'
  | 'sec_12'
  | 'sec_12a'
  | 'sec_12b'
  | 'sec_13'
  | 'sec_13b'
  | 'sec_14'
  | 'sec_15';

export const MYICON_VOIP_SECTION_TITLES: Record<MyIconVoipSectionId, string> = {
  sec_1: 'Data Responden',
  sec_3: 'Greeting',
  sec_4: 'Kesediaan mengikuti survei',
  sec_5: 'Tidak bersedia mengikuti survei',
  sec_6: 'Waktu dihubungi',
  sec_7: 'Kepuasan Aplikasi MyICON+',
  sec_7b: 'Kendala Aplikasi MyICON+',
  sec_8: 'Puas terhadap MyICON+',
  sec_9: 'Pernah Menggunakan VoIP MyICON+',
  sec_10: 'VoIP / Call Center',
  sec_11: 'Hemat Biaya VoIP',
  sec_12: 'Kendala VoIP',
  sec_12a: 'Detail kendala',
  sec_12b: 'Saran VoIP',
  sec_13: 'Saran terhadap MyICON+',
  sec_13b: 'Closing',
  sec_14: 'STATUS',
  sec_15: 'KETERANGAN',
};

export const MYICON_VOIP_FEATURES = [
  'Call Center (VoIP)',
  'Live Chat',
  'Buat Laporan',
  'Upgrade',
  'Tanya Jawab / FAQ',
  'Notifikasi',
  'Info Tagihan',
  'Info Produk',
  'Refund',
  'Deposit',
  'Yang lain:',
] as const;

export const MYICON_VOIP_FREKUENSI_OPTIONS = [
  'Setiap Hari',
  'Sering (>= 3 kali/minggu)',
  'Jarang (< 3 kali/minggu)',
  'Call terputus',
] as const;

export const MYICON_VOIP_ADVANCE_SOLVER_OPTIONS = [
  'Perlu tindak lanjut Advance Solver (Outbound call)',
  'Perlu tindak lanjut Advance Solver (WA- Tindak lanjut MyICON+)',
  'Tidak perlu tindak lanjut Advance Solver',
] as const;

export const MYICON_VOIP_ADVANCE_SOLVER_NONE = 'Tidak perlu tindak lanjut Advance Solver';

export const MYICON_VOIP_DISCONNECTED_OUTCOMES: Array<Exclude<CxCallOutcome, 'tersambung'>> = [
  'tidak_diangkat',
  'sibuk',
  'nomor_salah',
  'minta_callback',
];

export function hasMidCallDisconnectInMyIconSection(
  sectionId: MyIconVoipSectionId,
  answers: CxMyIconVoipFormAnswers,
): boolean {
  switch (sectionId) {
    case 'sec_4':
      return answers.bersediaSurvei === 'Call terputus';
    case 'sec_5':
      return answers.bersediaDihubungiLain === 'Call terputus';
    case 'sec_7':
      return answers.kepuasanMyIcon === 'Call terputus';
    case 'sec_7b':
      return answers.kendalaMyIconTidakPuas === 'Call terputus';
    case 'sec_8':
      return answers.jenisSmartphone === 'Call terputus';
    case 'sec_9':
      return answers.pernahGunakanVoip === 'Call terputus';
    case 'sec_10':
      return (
        answers.frekuensiVoip === 'Call terputus' ||
        answers.puasKualitasSuaraVoip === 'Call terputus'
      );
    case 'sec_11':
      return answers.voipHematBiaya === 'Call terputus';
    case 'sec_12':
      return answers.kendalaVoip === 'Call terputus';
    default:
      return false;
  }
}

export function isAnyMyIconCallDisconnectedMidway(answers: CxMyIconVoipFormAnswers): boolean {
  if (answers.cutOffFromSection) return true;
  const checkIds: MyIconVoipSectionId[] = [
    'sec_4',
    'sec_5',
    'sec_7',
    'sec_7b',
    'sec_8',
    'sec_9',
    'sec_10',
    'sec_11',
    'sec_12',
  ];
  return checkIds.some((id) => hasMidCallDisconnectInMyIconSection(id, answers));
}

export function getStartMyIconVoipSectionId(
  branch: 'connected' | 'disconnected',
): MyIconVoipSectionId {
  return branch === 'connected' ? 'sec_3' : 'sec_14';
}

export function getNextMyIconVoipSectionId(
  sectionId: MyIconVoipSectionId,
  answers: CxMyIconVoipFormAnswers,
): MyIconVoipSectionId | null {
  if (hasMidCallDisconnectInMyIconSection(sectionId, answers)) {
    return 'sec_14';
  }
  switch (sectionId) {
    case 'sec_1':
      return 'sec_3';
    case 'sec_3':
      if (answers.greetingStatus === 'Benar') return 'sec_4';
      if (answers.greetingStatus === 'Salah') return 'sec_14';
      return null;
    case 'sec_4':
      if (answers.bersediaSurvei === 'Bersedia') return 'sec_7';
      if (answers.bersediaSurvei === 'Tidak bersedia') return 'sec_5';
      return null;
    case 'sec_5':
      if (answers.bersediaDihubungiLain === 'Ya') return 'sec_6';
      if (answers.bersediaDihubungiLain === 'Tidak') return 'sec_14';
      return null;
    case 'sec_6':
      return 'sec_14';
    case 'sec_7':
      if (answers.kepuasanMyIcon === 'Puas') return 'sec_8';
      if (answers.kepuasanMyIcon === 'Tidak puas') return 'sec_7b';
      return null;
    case 'sec_7b':
      if (answers.kendalaMyIconTidakPuas === 'Ya') return 'sec_12a';
      if (answers.kendalaMyIconTidakPuas === 'Tidak') return 'sec_13';
      return null;
    case 'sec_8':
      if (
        answers.jenisSmartphone &&
        answers.jenisSmartphone !== 'Call terputus' &&
        answers.fiturBermanfaatMyIcon
      ) {
        return 'sec_9';
      }
      return null;
    case 'sec_9':
      if (answers.pernahGunakanVoip === 'Ya') return 'sec_10';
      if (answers.pernahGunakanVoip === 'Tidak') return 'sec_13';
      return null;
    case 'sec_10':
      if (
        answers.frekuensiVoip &&
        answers.frekuensiVoip !== 'Call terputus' &&
        answers.puasKualitasSuaraVoip &&
        answers.puasKualitasSuaraVoip !== 'Call terputus'
      ) {
        return 'sec_11';
      }
      return null;
    case 'sec_11':
      if (answers.voipHematBiaya === 'Ya' || answers.voipHematBiaya === 'Tidak') {
        return 'sec_12';
      }
      return null;
    case 'sec_12':
      if (answers.kendalaVoip === 'Ya') return 'sec_12a';
      if (answers.kendalaVoip === 'Tidak') return 'sec_12b';
      return null;
    case 'sec_12a':
      return 'sec_13';
    case 'sec_12b':
      return 'sec_13b';
    case 'sec_13':
      return 'sec_13b';
    case 'sec_13b':
      return 'sec_14';
    case 'sec_14':
      return 'sec_15';
    case 'sec_15':
      return null;
  }
}

export function buildMyIconVoipPath(
  connectionBranch: 'connected' | 'disconnected',
  answers: CxMyIconVoipFormAnswers,
): MyIconVoipSectionId[] {
  if (connectionBranch === 'disconnected') {
    return ['sec_14', 'sec_15'];
  }
  const start = getStartMyIconVoipSectionId(connectionBranch);
  const path: MyIconVoipSectionId[] = [start];
  const seen = new Set<MyIconVoipSectionId>(path);
  const cutOffAt = answers.cutOffFromSection as MyIconVoipSectionId | undefined;
  let cur: MyIconVoipSectionId | null = start;

  while (cur) {
    if (cutOffAt && cur === cutOffAt && cur !== 'sec_14' && cur !== 'sec_15') {
      break;
    }
    const next = getNextMyIconVoipSectionId(cur, answers);
    if (!next || seen.has(next)) break;
    path.push(next);
    seen.add(next);
    cur = next;
  }

  if (cutOffAt && !seen.has('sec_14')) {
    path.push('sec_14');
    seen.add('sec_14');
    const afterStatus = getNextMyIconVoipSectionId('sec_14', answers);
    if (afterStatus && !seen.has(afterStatus)) {
      path.push(afterStatus);
      seen.add(afterStatus);
    }
  }
  return path;
}

export function validateMyIconVoipSection(
  sectionId: MyIconVoipSectionId,
  answers: CxMyIconVoipFormAnswers,
): string | null {
  switch (sectionId) {
    case 'sec_1':
      if (!answers.namaOnlineCso?.trim()) return 'Nama Online CSO wajib diisi.';
      if (!answers.namaPelanggan?.trim()) return 'Nama Pelanggan wajib diisi.';
      if (!answers.noTelepon?.trim()) return 'No telepon wajib diisi.';
      if (!answers.idPelanggan?.trim()) return 'ID Pelanggan wajib diisi.';
      if (!answers.idPermohonan?.trim()) return 'ID Permohonan wajib diisi.';
      if (!answers.sbu?.trim()) return 'SBU wajib dipilih.';
      return null;
    case 'sec_3':
      return answers.greetingStatus
        ? null
        : 'Pilih hasil konfirmasi Greeting (Benar / Salah).';
    case 'sec_4':
      return answers.bersediaSurvei
        ? null
        : 'Pilih kesediaan pelanggan untuk mengikuti survei.';
    case 'sec_5':
      return answers.bersediaDihubungiLain
        ? null
        : 'Pilih apakah pelanggan dapat dihubungi di jam lain.';
    case 'sec_6':
      return answers.waktuDihubungi?.trim()
        ? null
        : 'Masukkan tanggal dan jam yang diinginkan responden.';
    case 'sec_7':
      return answers.kepuasanMyIcon
        ? null
        : 'Pilih tingkat kepuasan pelanggan terhadap aplikasi MyICON+.';
    case 'sec_7b':
      return answers.kendalaMyIconTidakPuas
        ? null
        : 'Pilih apakah pelanggan mengalami kendala pada aplikasi MyICON+.';
    case 'sec_8':
      if (!answers.jenisSmartphone) {
        return 'Pilih jenis smartphone yang digunakan mengakses MyICON+.';
      }
      if (answers.jenisSmartphone === 'Call terputus') {
        return null;
      }
      if (!answers.fiturBermanfaatMyIcon) {
        return 'Pilih fitur MyICON+ yang paling bermanfaat bagi pelanggan.';
      }
      if (
        answers.fiturBermanfaatMyIcon === 'Yang lain:' &&
        !answers.fiturBermanfaatMyIconLainnya?.trim()
      ) {
        return 'Tuliskan detail fitur bermanfaat lainnya.';
      }
      return null;
    case 'sec_9':
      return answers.pernahGunakanVoip
        ? null
        : 'Pilih apakah pelanggan pernah menggunakan fitur telepon digital / VoIP MyICON+.';
    case 'sec_10':
      if (!answers.frekuensiVoip) {
        return 'Pilih seberapa sering pelanggan menggunakan fitur telepon digital / VoIP MyICON+.';
      }
      if (answers.frekuensiVoip === 'Call terputus') return null;
      if (!answers.puasKualitasSuaraVoip) {
        return 'Pilih kepuasan terhadap kualitas suara VoIP MyICON+.';
      }
      return null;
    case 'sec_11':
      return answers.voipHematBiaya
        ? null
        : 'Pilih apakah fitur VoIP MyICON+ dirasa lebih hemat biaya.';
    case 'sec_12':
      return answers.kendalaVoip
        ? null
        : 'Pilih apakah pelanggan pernah mengalami kendala pada fitur VoIP MyICON+.';
    case 'sec_12a':
      return answers.detailKendala?.trim()
        ? null
        : 'Mohon informasikan kendala yang pernah dialami pelanggan.';
    case 'sec_12b':
      return answers.saranVoip?.trim()
        ? null
        : 'Masukkan saran untuk fitur VoIP MyICON+ (atau ketik "Tidak ada").';
    case 'sec_13':
      return answers.saranMyIcon?.trim()
        ? null
        : 'Masukkan saran untuk aplikasi MyICON+ (atau ketik "Tidak ada").';
    case 'sec_13b':
      return null;
    case 'sec_14':
      return answers.statusKelengkapan ? null : 'Pilih status kelengkapan survei.';
    case 'sec_15':
      if (!answers.keteranganTambahan?.trim()) {
        return 'Masukkan keterangan tambahan.';
      }
      if (!answers.tindakLanjutAdvanceSolver || answers.tindakLanjutAdvanceSolver.length === 0) {
        return 'Pilih minimal satu opsi tindak lanjut Advance Solver.';
      }
      return null;
  }
}

export function deriveDefaultBucketStatusFromMyIconVoip(
  branch: 'connected' | 'disconnected',
  answers: CxMyIconVoipFormAnswers,
): CxCallStatus {
  if (branch === 'disconnected') return 'disconnected';
  if (isAnyMyIconCallDisconnectedMidway(answers)) return 'callback';
  if (answers.bersediaDihubungiLain === 'Ya') return 'callback';
  return 'completed';
}

const SECTION_FIELDS: Record<MyIconVoipSectionId, Array<keyof CxMyIconVoipFormAnswers>> = {
  sec_1: [
    'namaOnlineCso',
    'namaPelanggan',
    'noTelepon',
    'idPelanggan',
    'idPermohonan',
    'sbu',
  ],
  sec_3: ['greetingStatus'],
  sec_4: ['bersediaSurvei'],
  sec_5: ['bersediaDihubungiLain'],
  sec_6: ['waktuDihubungi'],
  sec_7: ['kepuasanMyIcon'],
  sec_7b: ['kendalaMyIconTidakPuas'],
  sec_8: ['jenisSmartphone', 'fiturBermanfaatMyIcon', 'fiturBermanfaatMyIconLainnya'],
  sec_9: ['pernahGunakanVoip'],
  sec_10: ['frekuensiVoip', 'puasKualitasSuaraVoip'],
  sec_11: ['voipHematBiaya'],
  sec_12: ['kendalaVoip'],
  sec_12a: ['detailKendala'],
  sec_12b: ['saranVoip'],
  sec_13: ['saranMyIcon'],
  sec_13b: [],
  sec_14: ['statusKelengkapan'],
  sec_15: ['keteranganTambahan', 'tindakLanjutAdvanceSolver'],
};

export function sanitizeMyIconVoipAnswersForSubmit(
  branch: 'connected' | 'disconnected',
  answers: CxMyIconVoipFormAnswers,
): CxMyIconVoipFormAnswers {
  const path = buildMyIconVoipPath(branch, answers);
  const keepSections = new Set<MyIconVoipSectionId>(['sec_1', ...path]);
  const out: CxMyIconVoipFormAnswers = {
    formVersion: 'myicon_voip_v1',
    berhasilTerhubung: branch === 'connected' ? 'Ya' : 'Tidak',
  };

  for (const sec of keepSections) {
    for (const field of SECTION_FIELDS[sec]) {
      const value = answers[field];
      if (value === undefined) continue;
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed) {
          (out as Record<string, unknown>)[field] = trimmed;
        }
      } else {
        (out as Record<string, unknown>)[field] = value;
      }
    }
  }
  if (out.fiturBermanfaatMyIcon !== 'Yang lain:') {
    delete out.fiturBermanfaatMyIconLainnya;
  }
  if (branch === 'connected' && answers.cutOffFromSection) {
    out.cutOffFromSection = answers.cutOffFromSection;
  }
  return out;
}

export function deriveMyIconVoipSubmissionPayload(
  branch: 'connected' | 'disconnected',
  answers: CxMyIconVoipFormAnswers,
  options: {
    disconnectedOutcome: Exclude<CxCallOutcome, 'tersambung'>;
    callStatus: CxCallStatus;
    callbackAt: string;
  },
): {
  customerName: string;
  customerPhone: string;
  idPelanggan: string;
  idPermohonan: string;
  sbu: string;
  callOutcome: CxCallOutcome;
  callStatus: CxCallStatus;
  agentNotes: string | null;
  callbackAt: string | null;
  formAnswers: CxMyIconVoipFormAnswers;
} {
  const cleaned = sanitizeMyIconVoipAnswersForSubmit(branch, answers);
  const callOutcome: CxCallOutcome =
    branch === 'connected' ? 'tersambung' : options.disconnectedOutcome;

  return {
    customerName: cleaned.namaPelanggan ?? '',
    customerPhone: cleaned.noTelepon ?? '',
    idPelanggan: cleaned.idPelanggan ?? '',
    idPermohonan: cleaned.idPermohonan ?? '',
    sbu: cleaned.sbu ?? '',
    callOutcome,
    callStatus: options.callStatus,
    agentNotes: cleaned.keteranganTambahan?.trim() || null,
    callbackAt:
      options.callStatus === 'callback'
        ? normalizeCallbackForPayload(options.callbackAt || cleaned.waktuDihubungi || '')
        : null,
    formAnswers: cleaned,
  };
}

export function buildInitialMyIconVoipAnswers(
  survey: CxMyIconVoipSurveyRecord | null,
  agentName: string,
  branch: 'connected' | 'disconnected',
): CxMyIconVoipFormAnswers {
  if (!survey) {
    return {
      formVersion: 'myicon_voip_v1',
      namaOnlineCso: agentName,
      berhasilTerhubung: branch === 'connected' ? 'Ya' : 'Tidak',
    };
  }
  return {
    ...survey.formAnswers,
    formVersion: 'myicon_voip_v1',
    namaOnlineCso: survey.formAnswers?.namaOnlineCso || survey.agentName || agentName || '',
    namaPelanggan: survey.formAnswers?.namaPelanggan || survey.customerName || '',
    noTelepon: survey.formAnswers?.noTelepon || survey.customerPhone || '',
    idPelanggan: survey.formAnswers?.idPelanggan || survey.idPelanggan || '',
    idPermohonan: survey.formAnswers?.idPermohonan || survey.idPermohonan || '',
    sbu: survey.formAnswers?.sbu || survey.sbu || '',
    berhasilTerhubung: branch === 'connected' ? 'Ya' : 'Tidak',
  };
}

export function extractMyIconVoipSummaryItems(
  survey: CxMyIconVoipSurveyRecord,
): Array<{ label: string; value: string }> {
  const a = survey.formAnswers ?? {};
  const items: Array<{ label: string; value: string }> = [];
  const push = (label: string, value?: string | null) => {
    const clean = value?.trim();
    if (clean) items.push({ label, value: clean });
  };

  push('SBU', a.sbu || survey.sbu);
  push('Berhasil Terhubung', a.berhasilTerhubung);
  push('Greeting', a.greetingStatus);
  push('Kesediaan Survei', a.bersediaSurvei);
  push('Hubungi Jam Lain', a.bersediaDihubungiLain);
  push('Waktu Dihubungi', a.waktuDihubungi);
  push('Kepuasan MyICON+', a.kepuasanMyIcon);
  push('Kendala MyICON+', a.kendalaMyIconTidakPuas);
  push('Smartphone', a.jenisSmartphone);
  push(
    'Fitur Bermanfaat MyICON+',
    a.fiturBermanfaatMyIcon === 'Yang lain:' && a.fiturBermanfaatMyIconLainnya
      ? `Yang lain: ${a.fiturBermanfaatMyIconLainnya}`
      : a.fiturBermanfaatMyIcon,
  );
  push('Pernah Gunakan VoIP', a.pernahGunakanVoip);
  push('Frekuensi VoIP', a.frekuensiVoip);
  push('Puas Kualitas Suara VoIP', a.puasKualitasSuaraVoip);
  push('VoIP Lebih Hemat Biaya', a.voipHematBiaya);
  push('Pernah Kendala VoIP', a.kendalaVoip);
  push('Detail Kendala', a.detailKendala);
  push('Saran VoIP', a.saranVoip);
  push('Saran Terhadap MyICON+', a.saranMyIcon);
  push('Kelengkapan Survei', a.statusKelengkapan || survey.statusKelengkapan);
  push('Keterangan Tambahan', a.keteranganTambahan || survey.agentNotes);
  if (a.tindakLanjutAdvanceSolver && a.tindakLanjutAdvanceSolver.length > 0) {
    push('Tindak Lanjut Advance Solver', a.tindakLanjutAdvanceSolver.join('; '));
  }
  if (survey.callbackAt) {
    push('Jadwal Callback', formatCallbackInputDisplay(survey.callbackAt));
  }
  return items;
}

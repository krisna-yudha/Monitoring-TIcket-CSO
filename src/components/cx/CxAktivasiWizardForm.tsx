import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  PhoneCall,
  PhoneOff,
  Save,
  Square,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxCallOutcome,
  CxCallStatus,
  CxGangguanFormAnswers,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import {
  AKTIVASI_MEDIA_PENDAFTARAN_OPTIONS,
  AKTIVASI_NS_FOLLOWUP_OPTIONS,
  AKTIVASI_REALISASI_OPTIONS,
  AKTIVASI_SBU_OPTIONS,
  AKTIVASI_SECTION_TITLES,
  buildAktivasiPath,
  buildInitialAktivasiAnswers,
  deriveAktivasiSubmissionPayload,
  deriveDefaultBucketStatusFromAktivasi,
  getGreetingTimePeriod,
  getNextAktivasiSectionId,
  getStartAktivasiSectionId,
  validateAktivasiSection,
  type AktivasiSectionId,
} from '../../utils/cxAktivasiForm';
import {
  CX_CALL_OUTCOME_LABELS,
  CX_CALL_STATUS_META,
  classifyCxTicketSource,
} from '../../utils/cxLabels';

interface CxAktivasiWizardFormProps {
  ticket: CxTicketRecord;
  columns: SpreadsheetColumn[];
  connectionBranch: 'connected' | 'disconnected';
  allowBranchSwitch: boolean;
  onBranchSwitch: (branch: 'connected' | 'disconnected') => void;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (updated: CxTicketRecord) => void;
}

const DISCONNECTED_OUTCOMES: Exclude<CxCallOutcome, 'tersambung'>[] = [
  'tidak_diangkat',
  'sibuk',
  'nomor_salah',
  'minta_callback',
];

const SECTION_LABEL_MAP: Partial<Record<AktivasiSectionId, string>> = {
  sec_14b1: 'Bagian 14b-1',
  sec_14b2: 'Bagian 14b-2',
};

interface RadioOptionItem<T extends string> {
  value: T;
  label: string;
  nextHint?: string;
}

function AktivasiRadioGroup<T extends string>({
  name,
  legend,
  value,
  options,
  disabled,
  onChange,
}: {
  name: string;
  legend: string;
  value?: T;
  options: Array<RadioOptionItem<T>>;
  disabled: boolean;
  onChange: (val: T) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold text-text-primary">{legend}</legend>
      <div className="space-y-1.5 pt-1">
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <label
              key={opt.value}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                disabled ? 'cursor-default opacity-75' : 'hover:border-primary/40 hover:bg-primary/4'
              } ${
                selected
                  ? 'border-primary bg-primary/8 font-semibold text-blue-800'
                  : 'border-border bg-white text-text-primary'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <input
                  type="radio"
                  name={name}
                  value={opt.value}
                  aria-label={opt.label}
                  checked={selected}
                  disabled={disabled}
                  onChange={() => onChange(opt.value)}
                  className="h-4 w-4 accent-primary"
                />
                <span>{opt.label}</span>
              </span>
              {opt.nextHint ? (
                <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-text-secondary">
                  {opt.nextHint}
                </span>
              ) : null}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function CxAktivasiWizardForm({
  ticket,
  columns,
  connectionBranch,
  allowBranchSwitch,
  onBranchSwitch,
  canEdit,
  onClose,
  onSaved,
}: CxAktivasiWizardFormProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const csoId = useId();
  const pelangganId = useId();
  const telpId = useId();
  const idPelId = useId();
  const idPermohonanId = useId();
  const sbuId = useId();
  const disconnectedOutcomeId = useId();
  const callStatusId = useId();
  const callbackId = useId();

  const [answers, setAnswers] = useState<CxGangguanFormAnswers>(() =>
    buildInitialAktivasiAnswers(ticket, columns, user?.name ?? '', connectionBranch),
  );
  const [currentSection, setCurrentSection] = useState<AktivasiSectionId>(() =>
    getStartAktivasiSectionId(connectionBranch),
  );
  const [showRespondentEditor, setShowRespondentEditor] = useState<boolean>(() =>
    Boolean(
      validateAktivasiSection(
        'sec_1',
        buildInitialAktivasiAnswers(ticket, columns, user?.name ?? '', connectionBranch),
      ),
    ),
  );
  const [disconnectedOutcome, setDisconnectedOutcome] =
    useState<Exclude<CxCallOutcome, 'tersambung'>>('tidak_diangkat');
  const [callStatus, setCallStatus] = useState<CxCallStatus>('completed');
  const [callbackAt, setCallbackAt] = useState('');
  const [stepError, setStepError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const initialAnswers = buildInitialAktivasiAnswers(
      ticket,
      columns,
      user?.name ?? '',
      connectionBranch,
    );
    setAnswers(initialAnswers);
    setCurrentSection(getStartAktivasiSectionId(connectionBranch));
    setShowRespondentEditor(Boolean(validateAktivasiSection('sec_1', initialAnswers)));
    setDisconnectedOutcome(
      ticket.callOutcome && ticket.callOutcome !== 'tersambung'
        ? ticket.callOutcome
        : 'tidak_diangkat',
    );
    setCallStatus(
      ticket.formSubmittedAt &&
        (connectionBranch === 'connected'
          ? ticket.callOutcome === 'tersambung'
          : ticket.callOutcome !== 'tersambung')
        ? ticket.callStatus
        : connectionBranch === 'disconnected'
          ? 'disconnected'
          : 'completed',
    );
    setCallbackAt(ticket.callbackAt ?? '');
    setStepError(null);
  }, [ticket, columns, user?.name, connectionBranch]);

  const path = buildAktivasiPath(connectionBranch, answers);
  const currentIdx = Math.max(0, path.indexOf(currentSection));
  const isFinalStep = currentSection === 'sec_18';
  const nextSection = getNextAktivasiSectionId(currentSection, answers);

  const updateAnswer = <K extends keyof CxGangguanFormAnswers>(
    key: K,
    value: CxGangguanFormAnswers[K],
  ) => {
    setStepError(null);
    const next = { ...answers, [key]: value };
    setAnswers(next);
    if (!ticket.formSubmittedAt) {
      setCallStatus(deriveDefaultBucketStatusFromAktivasi(connectionBranch, next));
    }
  };

  const toggleNsOption = (opt: string) => {
    if (!canEdit) return;
    setStepError(null);
    setAnswers((prev) => {
      const current = prev.tindakLanjutNs ?? [];
      const exists = current.includes(opt);
      if (exists) {
        return { ...prev, tindakLanjutNs: current.filter((v) => v !== opt) };
      }
      if (opt === 'Tidak perlu tindak lanjut NS') {
        return { ...prev, tindakLanjutNs: [opt] };
      }
      const withoutNone = current.filter((v) => v !== 'Tidak perlu tindak lanjut NS');
      return { ...prev, tindakLanjutNs: [...withoutNone, opt] };
    });
  };

  const handleNext = () => {
    const sec1Err = validateAktivasiSection('sec_1', answers);
    if (sec1Err) {
      setShowRespondentEditor(true);
      setStepError(sec1Err);
      return;
    }
    const err = validateAktivasiSection(currentSection, answers);
    if (err) {
      setStepError(err);
      return;
    }
    if (nextSection) {
      setStepError(null);
      setCurrentSection(nextSection);
    }
  };

  const handleBack = () => {
    if (currentIdx <= 0) return;
    setStepError(null);
    setCurrentSection(path[currentIdx - 1]!);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEdit) return;

    if (!isFinalStep) {
      handleNext();
      return;
    }

    const sec1Err = validateAktivasiSection('sec_1', answers);
    if (sec1Err) {
      setShowRespondentEditor(true);
      setStepError(sec1Err);
      return;
    }
    const finalErr = validateAktivasiSection('sec_18', answers);
    if (finalErr) {
      setStepError(finalErr);
      return;
    }

    setSaving(true);
    setStepError(null);
    const payload = deriveAktivasiSubmissionPayload(connectionBranch, answers, {
      disconnectedOutcome,
      callStatus,
      callbackAt,
    });
    const sourceInfo = classifyCxTicketSource(ticket);

    try {
      const res = await apiClient.cxSubmitTicketForm(ticket.id, payload);
      showToast({
        title: ticket.formSubmittedAt
          ? 'Form konfirmasi Aktivasi diperbarui'
          : 'Form konfirmasi Aktivasi tersimpan',
        description: `${sourceInfo.identifier} • ${CX_CALL_STATUS_META[res.ticket.callStatus].label}`,
        tone: 'success',
      });
      onSaved(res.ticket);
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan form Aktivasi.';
      setStepError(msg);
      showToast({ title: 'Gagal menyimpan', description: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const greetingPeriod = getGreetingTimePeriod();
  const displayCso = answers.namaOnlineCso?.trim() || '<Nama CSO>';
  const displayPelanggan = answers.namaPelanggan?.trim() || '<Nama Pelanggan>';
  const sec1Invalid = Boolean(validateAktivasiSection('sec_1', answers));
  const sectionLabel =
    SECTION_LABEL_MAP[currentSection] ?? currentSection.replace('sec_', 'Bagian ');

  return (
    <form onSubmit={handleSubmit} className="flex flex-1 flex-col justify-between overflow-y-auto p-5">
      <div className="space-y-4">
        {!canEdit ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            Mode baca saja: hanya Agent CX pemilik tiket ini atau Admin yang dapat mengubah form.
          </div>
        ) : null}

        {/* Compact Single Header Bar + Collapsible Data Responden */}
        <div className="rounded-xl border border-border bg-white shadow-2xs">
          <div
            className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 ${
              showRespondentEditor ? 'rounded-t-xl border-b border-border' : 'rounded-xl'
            } ${connectionBranch === 'connected' ? 'bg-primary/5' : 'bg-amber-50/70'}`}
          >
            <div className="flex min-w-0 items-center gap-2">
              {connectionBranch === 'connected' ? (
                <PhoneCall className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              ) : (
                <PhoneOff className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p
                  className={`text-xs font-bold ${
                    connectionBranch === 'connected' ? 'text-primary' : 'text-amber-900'
                  }`}
                >
                  {connectionBranch === 'connected'
                    ? 'Form Call Terhubung — Aktivasi'
                    : 'Form Tidak Terhubung — Aktivasi'}
                </p>
                <p className="truncate text-[11px] text-text-secondary">
                  <span>
                    {sectionLabel}: {AKTIVASI_SECTION_TITLES[currentSection]}
                  </span>
                  {answers.sbu ? (
                    <>
                      {' • SBU: '}
                      <strong className="font-semibold text-text-primary">{answers.sbu}</strong>
                    </>
                  ) : null}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowRespondentEditor((v) => !v)}
                className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                  sec1Invalid
                    ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border-border bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{sec1Invalid ? 'Lengkapi Data' : 'Data Responden'}</span>
                {showRespondentEditor ? (
                  <ChevronUp className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3 w-3" aria-hidden="true" />
                )}
              </button>

              {canEdit && allowBranchSwitch ? (
                <button
                  type="button"
                  onClick={() =>
                    onBranchSwitch(connectionBranch === 'connected' ? 'disconnected' : 'connected')
                  }
                  className="text-[11px] font-semibold text-text-secondary underline-offset-2 hover:text-primary hover:underline"
                >
                  {connectionBranch === 'connected'
                    ? 'Ubah ke Tidak Terhubung'
                    : 'Ubah ke Call Terhubung'}
                </button>
              ) : null}
            </div>
          </div>

          {showRespondentEditor ? (
            <div className="grid grid-cols-1 gap-3 rounded-b-xl bg-white p-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor={csoId} className="mb-1 block text-xs font-medium text-slate-600">
                  Nama Online CSO *
                </label>
                <input
                  id={csoId}
                  type="text"
                  disabled={!canEdit}
                  value={answers.namaOnlineCso ?? ''}
                  onChange={(e) => updateAnswer('namaOnlineCso', e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor={pelangganId}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Nama Pelanggan *
                </label>
                <input
                  id={pelangganId}
                  type="text"
                  disabled={!canEdit}
                  value={answers.namaPelanggan ?? ''}
                  onChange={(e) => updateAnswer('namaPelanggan', e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
              <div>
                <label htmlFor={telpId} className="mb-1 block text-xs font-medium text-slate-600">
                  No telepon
                </label>
                <input
                  id={telpId}
                  type="text"
                  disabled={!canEdit}
                  value={answers.noTelepon ?? ''}
                  onChange={(e) => updateAnswer('noTelepon', e.target.value)}
                  placeholder="Isi nomor telepon dari iCRM jika belum tersedia"
                  className="h-9 w-full rounded-lg border border-border bg-white px-2.5 font-mono text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
              <div>
                <label htmlFor={idPelId} className="mb-1 block text-xs font-medium text-slate-600">
                  ID Pelanggan
                </label>
                <input
                  id={idPelId}
                  type="text"
                  disabled={!canEdit}
                  value={answers.idPelanggan ?? ''}
                  onChange={(e) => updateAnswer('idPelanggan', e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-white px-2.5 font-mono text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor={idPermohonanId}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  ID Permohonan *
                </label>
                <input
                  id={idPermohonanId}
                  type="text"
                  disabled={!canEdit}
                  value={answers.idPermohonan ?? ''}
                  onChange={(e) => updateAnswer('idPermohonan', e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-white px-2.5 font-mono text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
              <div>
                <label htmlFor={sbuId} className="mb-1 block text-xs font-medium text-slate-600">
                  SBU *
                </label>
                <select
                  id={sbuId}
                  disabled={!canEdit}
                  value={answers.sbu ?? ''}
                  onChange={(e) => updateAnswer('sbu', e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                >
                  <option value="">-- Pilih SBU --</option>
                  {AKTIVASI_SBU_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}
        </div>

        {/* Active Section Body (Sections 3..18 per aktivasi.drawio) */}
        <div className="space-y-4 rounded-xl border border-border bg-white p-4 shadow-2xs">
          {currentSection === 'sec_3' ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-blue-100 bg-blue-50/70 p-3 text-xs leading-relaxed text-slate-700">
                <p>Selamat {greetingPeriod},</p>
                <p>
                  Saya <strong>{displayCso}</strong> dari Tim Customer Experience ICONNET,
                </p>
                <p>
                  Apakah benar saat ini terhubung dengan Bapak/Ibu{' '}
                  <strong>{displayPelanggan}</strong>?
                </p>
              </div>
              <AktivasiRadioGroup
                name="greetingStatus"
                legend="Konfirmasi Identitas Pelanggan (Greeting) *"
                value={answers.greetingStatus}
                disabled={!canEdit}
                options={[
                  { value: 'Benar', label: 'Benar', nextHint: 'Kesediaan Survei' },
                  { value: 'Salah', label: 'Salah', nextHint: 'Nama Responder Salah' },
                ]}
                onChange={(v) => updateAnswer('greetingStatus', v)}
              />
            </div>
          ) : null}

          {currentSection === 'sec_4' ? (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="akt-sec4-nama"
                  className="mb-1 block text-xs font-semibold text-text-primary"
                >
                  Lalu dengan siapa saat ini saya berbicara? *
                </label>
                <input
                  id="akt-sec4-nama"
                  type="text"
                  disabled={!canEdit}
                  value={answers.namaResponderLain ?? ''}
                  onChange={(e) => updateAnswer('namaResponderLain', e.target.value)}
                  placeholder="Nama lawan bicara di telepon..."
                  className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
              <AktivasiRadioGroup
                name="mengetahuiProses"
                legend="Apakah Bapak/Ibu mengetahui proses pemasangan ICONNET di rumah? *"
                value={answers.mengetahuiProses}
                disabled={!canEdit}
                options={[
                  { value: 'Ya, mengetahui', label: 'Ya, mengetahui', nextHint: 'Kesediaan Survei' },
                  {
                    value: 'Tidak mengetahui',
                    label: 'Tidak mengetahui',
                    nextHint: 'Minta Nomor Mengetahui',
                  },
                ]}
                onChange={(v) => updateAnswer('mengetahuiProses', v)}
              />
            </div>
          ) : null}

          {currentSection === 'sec_5' ? (
            <AktivasiRadioGroup
              name="bersediaKontakLain"
              legend="Apakah kami bisa meminta nomor telepon Bapak/ibu yang mengetahui proses pemasangannya? *"
              value={answers.bersediaKontakLain}
              disabled={!canEdit}
              options={[
                { value: 'Ya', label: 'Ya', nextHint: 'No Telepon Bisa Dihubungi' },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Ke Status Survei' },
              ]}
              onChange={(v) => updateAnswer('bersediaKontakLain', v)}
            />
          ) : null}

          {currentSection === 'sec_6' ? (
            <div>
              <label
                htmlFor="akt-sec6-kontak"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Nama dan No telepon yang bisa dihubungi *
              </label>
              <input
                id="akt-sec6-kontak"
                type="text"
                disabled={!canEdit}
                value={answers.kontakAlternatif ?? ''}
                onChange={(e) => updateAnswer('kontakAlternatif', e.target.value)}
                placeholder="Contoh: Ibu Rina - 0812xxxxxxxx"
                className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
              />
            </div>
          ) : null}

          {currentSection === 'sec_7' ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-blue-100 bg-blue-50/70 p-3 text-xs leading-relaxed text-slate-700">
                <p>Sehubungan dengan telah dilakukan pemasangan ICONNET di lokasi Bapak/ Ibu.</p>
                <p>
                  Kami berupaya meningkatkan kualitas layanan. Mohon kesediaannya bapak/ ibu untuk
                  menjawab beberapa pertanyaan dalam waktu 5 menit kedepan. Apakah Bapak/ Ibu
                  bersedia?
                </p>
              </div>
              <AktivasiRadioGroup
                name="bersediaSurvei"
                legend="Kesediaan Mengikuti Survei *"
                value={answers.bersediaSurvei}
                disabled={!canEdit}
                options={[
                  { value: 'Bersedia', label: 'Bersedia', nextHint: 'Cek Kondisi Layanan' },
                  {
                    value: 'Tidak bersedia',
                    label: 'Tidak bersedia',
                    nextHint: 'Tanya Jam Lain',
                  },
                ]}
                onChange={(v) => updateAnswer('bersediaSurvei', v)}
              />
            </div>
          ) : null}

          {currentSection === 'sec_8' ? (
            <AktivasiRadioGroup
              name="bersediaDihubungiLain"
              legend="“Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?” *"
              value={answers.bersediaDihubungiLain}
              disabled={!canEdit}
              options={[
                { value: 'Ya', label: 'Ya', nextHint: 'Waktu Lain Menghubungi' },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Ke Status Survei' },
              ]}
              onChange={(v) => updateAnswer('bersediaDihubungiLain', v)}
            />
          ) : null}

          {currentSection === 'sec_9' ? (
            <div>
              <label
                htmlFor="akt-sec9-waktu"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Waktu yang diinginkan untuk dihubungi kembali (tanggal dan jam) *
              </label>
              <input
                id="akt-sec9-waktu"
                type="text"
                disabled={!canEdit}
                value={answers.waktuDihubungi ?? ''}
                onChange={(e) => updateAnswer('waktuDihubungi', e.target.value)}
                placeholder="Contoh: Besok 26 Des jam 14:00 WIB"
                className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
              />
            </div>
          ) : null}

          {currentSection === 'sec_10' ? (
            <AktivasiRadioGroup
              name="layananBisaDigunakan"
              legend="Apakah layanan ICONNET Bapak/Ibu sudah bisa digunakan? *"
              value={answers.layananBisaDigunakan}
              disabled={!canEdit}
              options={[
                { value: 'Bisa', label: 'Bisa', nextHint: 'Pertanyaan Pendaftaran & Aktivasi' },
                {
                  value: 'Bisa namun kendala',
                  label: 'Bisa namun kendala',
                  nextHint: 'Konfirmasi Lanjut Survei',
                },
                { value: 'Tidak bisa', label: 'Tidak bisa', nextHint: 'Ke Status Survei' },
              ]}
              onChange={(v) => updateAnswer('layananBisaDigunakan', v)}
            />
          ) : null}

          {currentSection === 'sec_11' ? (
            <AktivasiRadioGroup
              name="lanjutSurveiKendala"
              legend="Terkait kendalanya akan kami tindaklanjuti setelah pelaksanaan survei, apakah Bapak/Ibu ingin melanjutkan survei ini? *"
              value={answers.lanjutSurveiKendala}
              disabled={!canEdit}
              options={[
                {
                  value: 'Lanjut survei',
                  label: 'Lanjut survei',
                  nextHint: 'Pertanyaan Pendaftaran & Aktivasi',
                },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Ke Status Survei' },
              ]}
              onChange={(v) => updateAnswer('lanjutSurveiKendala', v)}
            />
          ) : null}

          {currentSection === 'sec_12' ? (
            <div className="space-y-4">
              <AktivasiRadioGroup
                name="mudahMendaftar"
                legend="1. Apakah Bapak/Ibu mudah dalam mendaftar layanan ICONNET? *"
                value={answers.mudahMendaftar}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('mudahMendaftar', v)}
              />
              <AktivasiRadioGroup
                name="mediaPendaftaran"
                legend="2. Media apa yang digunakan untuk pendaftaran melalui PLN Mobile ,Sales ICONNET atau melalui Contact Center? *"
                value={answers.mediaPendaftaran}
                disabled={!canEdit}
                options={AKTIVASI_MEDIA_PENDAFTARAN_OPTIONS.map((v) => ({ value: v, label: v }))}
                onChange={(v) => updateAnswer('mediaPendaftaran', v)}
              />
              <AktivasiRadioGroup
                name="petugasCepatSurveiInstalasi"
                legend="3. Setelah melakukan pembayaran, apakah petugas cepat melakukan survei ke lokasi dan instalasi? *"
                value={answers.petugasCepatSurveiInstalasi}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('petugasCepatSurveiInstalasi', v)}
              />
              <AktivasiRadioGroup
                name="petugasMintaBiayaTip"
                legend="4. Apakah petugas meminta/menerima tambahan biaya / tip sebelum meninggalkan lokasi? *"
                value={answers.petugasMintaBiayaTip}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('petugasMintaBiayaTip', v)}
              />
              <AktivasiRadioGroup
                name="penjelasanKetentuanBerlangganan"
                legend="5. Apakah Bapak/ibu mendapatkan penjelasan terkait ketentuan berlangganan  oleh petugas ? *"
                value={answers.penjelasanKetentuanBerlangganan}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('penjelasanKetentuanBerlangganan', v)}
              />
              <AktivasiRadioGroup
                name="realisasiPemasangan"
                legend="6. Berapa lama realisasi pemasangan internet di rumah Bapak/ibu sejak pembayaran? *"
                value={answers.realisasiPemasangan}
                disabled={!canEdit}
                options={AKTIVASI_REALISASI_OPTIONS.map((v) => ({ value: v, label: v }))}
                onChange={(v) => updateAnswer('realisasiPemasangan', v)}
              />
              <AktivasiRadioGroup
                name="pemasanganPerangkatRapi"
                legend="7. Apakah petugas melakukan pemasangan perangkat dengan rapi? *"
                value={answers.pemasanganPerangkatRapi}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('pemasanganPerangkatRapi', v)}
              />
              <AktivasiRadioGroup
                name="petugasRamahSopan"
                legend="8. Apakah petugas ramah dan sopan ? *"
                value={answers.petugasRamahSopan}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('petugasRamahSopan', v)}
              />
              <AktivasiRadioGroup
                name="petugasPakaiSeragamApd"
                legend="9. Apakah petugas yang datang menggunakan seragam dan atribut perlindungan diri? *"
                value={answers.petugasPakaiSeragamApd}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('petugasPakaiSeragamApd', v)}
              />
              <AktivasiRadioGroup
                name="kecepatanSesuaiPaket"
                legend="10. Apakah kecepatan internet yang didapatkan sesuai dengan paket yang dipilih? *"
                value={answers.kecepatanSesuaiPaket}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak mengetahui', label: 'Tidak mengetahui' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('kecepatanSesuaiPaket', v)}
              />
              <AktivasiRadioGroup
                name="pernahHubungiCc"
                legend="11. Apakah Bapak/ibu pernah menghubungi Contact Center ICONNET *"
                value={answers.pernahHubungiCc}
                disabled={!canEdit}
                options={[
                  { value: 'Ya', label: 'Ya' },
                  { value: 'Tidak', label: 'Tidak' },
                  { value: 'Tidak terjawab', label: 'Tidak terjawab' },
                ]}
                onChange={(v) => updateAnswer('pernahHubungiCc', v)}
              />
            </div>
          ) : null}

          {currentSection === 'sec_13' ? (
            <AktivasiRadioGroup
              name="downloadMyIcon"
              legend="Apakah Bapak/Ibu sudah mengunduh aplikasi MyICON+ ? *"
              value={answers.downloadMyIcon}
              disabled={!canEdit}
              options={[
                { value: 'Sudah', label: 'Sudah', nextHint: 'Penggunaan MyICON+' },
                { value: 'Belum', label: 'Belum', nextHint: 'Panduan Unduh & Hubungkan' },
                { value: 'Tidak tahu', label: 'Tidak tahu', nextHint: 'Panduan Unduh & Hubungkan' },
                { value: 'Tidak terjawab', label: 'Tidak terjawab', nextHint: 'CSAT dan NPS' },
              ]}
              onChange={(v) => updateAnswer('downloadMyIcon', v)}
            />
          ) : null}

          {currentSection === 'sec_14' ? (
            <AktivasiRadioGroup
              name="penggunaanMyIcon"
              legend="Apakah Bapak/Ibu sudah pernah menggunakan aplikasi MyICON+? *"
              value={answers.penggunaanMyIcon}
              disabled={!canEdit}
              options={[
                { value: 'Sudah', label: 'Sudah', nextHint: 'Hubungkan Akun MyICON+' },
                { value: 'Belum', label: 'Belum', nextHint: 'Panduan Penggunaan MyICON+' },
                {
                  value: 'Tidak tahu',
                  label: 'Tidak tahu',
                  nextHint: 'Panduan Penggunaan MyICON+',
                },
                { value: 'Tidak terjawab', label: 'Tidak terjawab', nextHint: 'CSAT dan NPS' },
              ]}
              onChange={(v) => updateAnswer('penggunaanMyIcon', v)}
            />
          ) : null}

          {currentSection === 'sec_14b1' ? (
            <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-xs leading-relaxed text-slate-800">
              <p className="font-bold text-blue-900">
                Panduan Mengunduh dan Menghubungkan Akun MyICON+
              </p>
              <p>
                MyICON+ adalah aplikasi berbasis mobile untuk memudahkan pelanggan ICONNET dalam
                memperoleh informasi produk, promo, billing serta pelaporan kendala. Saat ini saya
                akan memandu Bapak/Ibu dalam mengunduh dan menghubungkan akun pada aplikasi MyICON+,
                mohon kesediaan Bapak/Ibu untuk mencoba saat telepon ini masih terhubung.
              </p>
              <ol className="list-decimal space-y-1.5 pl-4">
                <li>
                  Bapak/Ibu dapat membuka aplikasi <em>playstore/appstore</em> yang tersedia di{' '}
                  <em>handphone</em>.
                </li>
                <li>Masuk ke kolom pencarian dan mencari aplikasi MyICON+.</li>
                <li>Klik Unduh/download kemudian tunggu hingga proses unduh selesai.</li>
                <li>Buka aplikasi MyICON+.</li>
                <li>
                  Login akun: Android pilih akun Google (atau buat baru); iOS pilih Apple atau
                  Google.
                </li>
                <li>Masuk ke halaman utama MyICON+.</li>
                <li>
                  Pada sisi kiri atas klik <strong>Hubungkan akun</strong> dan pilih melalui Nomor
                  telepon Whatsapp atau Email yang terdaftar ICONNET.
                </li>
                <li>Cek kode OTP yang dikirimkan melalui Whatsapp/Email.</li>
                <li>Ketik kode OTP yang diterima pada aplikasi MyICON+.</li>
                <li>Akun telah berhasil terhubung dengan ID pelanggan ICONNET Bapak/Ibu.</li>
              </ol>
              <p className="font-medium text-blue-900">
                Terima kasih telah bersedia mengunduh aplikasi MyICON+. Agar Semua makin mudah,
                selalu gunakan aplikasi MyICON+.
              </p>
            </div>
          ) : null}

          {currentSection === 'sec_14c' ? (
            <AktivasiRadioGroup
              name="hubungkanAkunMyIcon"
              legend="Apakah Bapak/Ibu sudah menghubungkan akun pada aplikasi MyICON+? *"
              value={answers.hubungkanAkunMyIcon}
              disabled={!canEdit}
              options={[
                { value: 'Sudah', label: 'Sudah', nextHint: 'Cek Nama Akun Terhubung' },
                { value: 'Belum', label: 'Belum', nextHint: 'Panduan Penggunaan MyICON+' },
                {
                  value: 'Tidak tahu',
                  label: 'Tidak tahu',
                  nextHint: 'Panduan Penggunaan MyICON+',
                },
                { value: 'Tidak terjawab', label: 'Tidak terjawab', nextHint: 'CSAT dan NPS' },
              ]}
              onChange={(v) => updateAnswer('hubungkanAkunMyIcon', v)}
            />
          ) : null}

          {currentSection === 'sec_14d' ? (
            <AktivasiRadioGroup
              name="namaAkunSesuaiDidaftarkan"
              legend="Pada data kami, saat ini untuk akun Bapak/Ibu belum terhubung, Apakah nama pelanggan yang tertera pada akun terhubung sesuai dengan nama yang didaftarkan? *"
              value={answers.namaAkunSesuaiDidaftarkan}
              disabled={!canEdit}
              options={[
                { value: 'Ya', label: 'Ya', nextHint: 'Info Tindak Lanjut NS' },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Panduan Penggunaan MyICON+' },
                { value: 'Tidak terjawab', label: 'Tidak terjawab', nextHint: 'CSAT dan NPS' },
              ]}
              onChange={(v) => updateAnswer('namaAkunSesuaiDidaftarkan', v)}
            />
          ) : null}

          {currentSection === 'sec_14e' ? (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-slate-800">
              <p className="font-bold text-amber-900">Informasi Akan Ditindaklanjuti NS</p>
              <p>
                Mohon kesediaannya untuk menyimpan hasil tangkapan layar halaman utama aplikasi
                MyICON+ dan nantinya akan ada tim kami yang menghubungi Bapak/Ibu melalui Whatsapp.
              </p>
            </div>
          ) : null}

          {currentSection === 'sec_14b2' ? (
            <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/70 p-4 text-xs leading-relaxed text-slate-800">
              <p className="font-bold text-blue-900">Panduan Menggunakan Aplikasi MyICON+</p>
              <p>
                Saat ini saya akan memandu Bapak/Ibu dalam menggunakan akun pada aplikasi MyICON+,
                mohon kesediaan Bapak/Ibu untuk mencoba saat telepon ini masih terhubung.
              </p>
              <ol className="list-decimal space-y-1.5 pl-4">
                <li>Buka aplikasi MyICON+ pada handphone Bapak/Ibu.</li>
                <li>
                  Pastikan sudah login menggunakan akun Google/Apple untuk masuk ke halaman utama.
                </li>
                <li>
                  Pada sisi kiri atas klik <strong>Hubungkan akun</strong> dan pilih melalui Nomor
                  telepon Whatsapp atau Email yang terdaftar ICONNET.
                </li>
                <li>Cek kode OTP yang dikirimkan melalui Whatsapp/Email.</li>
                <li>Ketik kode OTP yang diterima pada aplikasi MyICON+.</li>
                <li>Akun telah berhasil terhubung dengan ID pelanggan ICONNET Bapak/Ibu.</li>
              </ol>
              <p>
                Selanjutnya Bapak/Ibu dapat menikmati beberapa fitur MyICON+ seperti layanan
                informasi produk, promo, tagihan dan pembuatan laporan. Terima kasih telah bersedia
                menghubungkan akun pada MyICON+. Agar Semua makin mudah, selalu gunakan aplikasi
                MyICON+.
              </p>
            </div>
          ) : null}

          {currentSection === 'sec_15' ? (
            <div className="space-y-4">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-text-primary">
                  Dari skala 1 sampai 4, skala 1 untuk sangat tidak puas dan skala 4 untuk sangat
                  puas. Apakah layanan ICONNET kami secara keseluruhan memuaskan Bapak/Ibu? *
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {[1, 2, 3, 4].map((score) => {
                    const active = answers.csatScore === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        disabled={!canEdit}
                        aria-label={`CSAT ${score}`}
                        aria-pressed={active}
                        onClick={() => updateAnswer('csatScore', score)}
                        className={`rounded-lg border py-2.5 text-sm font-bold transition-colors ${
                          active
                            ? 'border-primary bg-primary text-white'
                            : 'border-border bg-white text-text-primary hover:bg-slate-50'
                        }`}
                      >
                        {score}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-text-secondary">
                  <span>1 = Sangat tidak puas</span>
                  <span>4 = Sangat Puas</span>
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-semibold text-text-primary">
                  Pada skala 1-10, seberapa besar kemungkinan Bapak/Ibu akan merekomendasikan ICONNET
                  kepada kerabat, Keluarga, atau rekan bisnis Anda? *
                </p>
                <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-10">
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((score) => {
                    const active = answers.npsScore === score;
                    return (
                      <button
                        key={score}
                        type="button"
                        disabled={!canEdit}
                        aria-label={`NPS ${score}`}
                        aria-pressed={active}
                        onClick={() => updateAnswer('npsScore', score)}
                        className={`rounded-lg border py-2 text-xs font-bold transition-colors ${
                          active
                            ? 'border-primary bg-primary text-white'
                            : 'border-border bg-white text-text-primary hover:bg-slate-50'
                        }`}
                      >
                        {score}
                      </button>
                    );
                  })}
                </div>
                <div className="mt-1 flex justify-between text-[10px] text-text-secondary">
                  <span>1 = Sangat tidak merekomendasikan</span>
                  <span>10 = Sangat merekomendasikan</span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="akt-sec15-saran"
                  className="mb-1 block text-xs font-semibold text-text-primary"
                >
                  Bapak /Ibu ({displayPelanggan}) Silakan memberikan saran untuk meningkatkan layanan
                  ICONNET *
                </label>
                <textarea
                  id="akt-sec15-saran"
                  rows={2}
                  disabled={!canEdit}
                  value={answers.saranIconnet ?? ''}
                  onChange={(e) => updateAnswer('saranIconnet', e.target.value)}
                  placeholder="Saran responden untuk peningkatan layanan ICONNET..."
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
            </div>
          ) : null}

          {currentSection === 'sec_16' ? (
            <AktivasiRadioGroup
              name="statusHubungkanAkun"
              legend="Setelah diberikan panduan, apakah pelanggan berhasil menghubungkan akun? *"
              value={answers.statusHubungkanAkun}
              disabled={!canEdit}
              options={[
                { value: 'Berhasil', label: 'Berhasil' },
                { value: 'Tidak berhasil', label: 'Tidak berhasil' },
                {
                  value: 'Tidak dipandu / Hanya edukasi cara pemakaian MyICON+',
                  label: 'Tidak dipandu / Hanya edukasi cara pemakaian MyICON+',
                },
                { value: 'Tidak terjawab', label: 'Tidak terjawab' },
              ]}
              onChange={(v) => updateAnswer('statusHubungkanAkun', v)}
            />
          ) : null}

          {currentSection === 'sec_17' ? (
            <AktivasiRadioGroup
              name="statusKelengkapan"
              legend="Apakah survei ini lengkap? *"
              value={answers.statusKelengkapan}
              disabled={!canEdit}
              options={[
                { value: 'Lengkap', label: 'Lengkap' },
                { value: 'Tidak lengkap', label: 'Tidak lengkap' },
              ]}
              onChange={(v) => updateAnswer('statusKelengkapan', v)}
            />
          ) : null}

          {currentSection === 'sec_18' ? (
            <div className="space-y-4">
              {connectionBranch === 'disconnected' ? (
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-amber-200 bg-amber-50/50 p-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor={disconnectedOutcomeId}
                      className="mb-1 block text-xs font-semibold text-slate-700"
                    >
                      Penyebab Tidak Terhubung *
                    </label>
                    <select
                      id={disconnectedOutcomeId}
                      disabled={!canEdit}
                      value={disconnectedOutcome}
                      onChange={(e) =>
                        setDisconnectedOutcome(
                          e.target.value as Exclude<CxCallOutcome, 'tersambung'>,
                        )
                      }
                      className="h-9.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                    >
                      {DISCONNECTED_OUTCOMES.map((val) => (
                        <option key={val} value={val}>
                          {CX_CALL_OUTCOME_LABELS[val]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col justify-center text-xs">
                    <span className="text-[11px] font-medium text-slate-600">Status Survei</span>
                    <span className="mt-0.5 font-semibold text-amber-900">
                      Tidak lengkap (Otomatis)
                    </span>
                  </div>
                </div>
              ) : null}

              <div>
                <label
                  htmlFor="akt-sec18-keterangan"
                  className="mb-1 block text-xs font-semibold text-text-primary"
                >
                  Masukkan keterangan tambahan *
                </label>
                <textarea
                  id="akt-sec18-keterangan"
                  rows={3}
                  disabled={!canEdit}
                  value={answers.keteranganTambahan ?? ''}
                  onChange={(e) => updateAnswer('keteranganTambahan', e.target.value)}
                  placeholder="Ringkasan keterangan hasil call atau tindak lanjut aktivasi..."
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-text-primary">
                  Apakah memerlukan tindak lanjut Negative Solver? *
                </legend>
                <div className="space-y-1.5">
                  {AKTIVASI_NS_FOLLOWUP_OPTIONS.map((opt) => {
                    const checked = (answers.tindakLanjutNs ?? []).includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        disabled={!canEdit}
                        onClick={() => toggleNsOption(opt)}
                        className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                          checked
                            ? 'border-primary bg-primary/8 font-semibold text-blue-800'
                            : 'border-border bg-white text-text-primary hover:bg-slate-50'
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                        ) : (
                          <Square className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                        )}
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor={callStatusId}
                    className="mb-1 block text-xs font-medium text-slate-600"
                  >
                    Status Antrean Bucket *
                  </label>
                  <select
                    id={callStatusId}
                    disabled={!canEdit}
                    value={callStatus}
                    onChange={(e) => setCallStatus(e.target.value as CxCallStatus)}
                    className="h-9.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  >
                    <option value="completed">Selesai</option>
                    <option value="callback">Callback / Hubungi Ulang</option>
                    <option value="disconnected">Tidak Terhubung (Rekap Tidak Terhubung)</option>
                  </select>
                </div>

                {callStatus === 'callback' ? (
                  <div>
                    <label
                      htmlFor={callbackId}
                      className="mb-1 block text-xs font-medium text-slate-600"
                    >
                      Jadwal Follow-Up / Callback (Opsional)
                    </label>
                    <input
                      id={callbackId}
                      type="datetime-local"
                      disabled={!canEdit}
                      value={callbackAt}
                      onChange={(e) => setCallbackAt(e.target.value)}
                      className="h-9.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                    />
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>

        {stepError ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-danger"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{stepError}</span>
          </div>
        ) : null}
      </div>

      {/* Footer Navigation */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-9.5 items-center rounded-lg border border-border bg-white px-3.5 text-xs font-medium text-text-primary hover:bg-slate-50"
          >
            Tutup
          </button>
          {currentIdx > 0 ? (
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex min-h-9.5 items-center gap-1 rounded-lg border border-border bg-white px-3.5 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali</span>
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {!isFinalStep ? (
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <span>Lanjut</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : canEdit ? (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? (
                <ClipboardCheck className="h-4 w-4 animate-pulse" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {saving
                  ? 'Menyimpan…'
                  : ticket.formSubmittedAt
                    ? 'Simpan Perubahan'
                    : 'Simpan Form Konfirmasi'}
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </form>
  );
}

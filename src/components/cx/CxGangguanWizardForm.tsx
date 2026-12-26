import { useId, useState, type FormEvent } from 'react';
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
import { useCxWizardDraft } from '../../hooks/useCxWizardDraft';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxCallOutcome,
  CxCallStatus,
  CxGangguanFormAnswers,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import {
  CxWizardStepTrail,
  formatWizardStepShortLabel,
} from './CxWizardStepTrail';
import {
  GANGGUAN_KANAL_CC_OPTIONS,
  GANGGUAN_NS_FOLLOWUP_OPTIONS,
  GANGGUAN_SBU_OPTIONS,
  GANGGUAN_SECTION_TITLES,
  buildGangguanPath,
  buildInitialGangguanAnswers,
  deriveDefaultBucketStatusFromGangguan,
  deriveGangguanSubmissionPayload,
  getGreetingTimePeriod,
  getNextGangguanSectionId,
  getStartGangguanSectionId,
  validateGangguanSection,
  type GangguanSectionId,
} from '../../utils/cxGangguanForm';
import { CX_CALL_OUTCOME_LABELS, CX_CALL_STATUS_META, classifyCxTicketSource } from '../../utils/cxLabels';

interface CxGangguanWizardFormProps {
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

interface RadioOptionItem<T extends string> {
  value: T;
  label: string;
  nextHint?: string;
}

function GangguanRadioGroup<T extends string>({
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
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs transition-colors ${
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

export function CxGangguanWizardForm({
  ticket,
  columns,
  connectionBranch,
  allowBranchSwitch,
  onBranchSwitch,
  canEdit,
  onClose,
  onSaved,
}: CxGangguanWizardFormProps) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const csoId = useId();
  const pelangganId = useId();
  const telpId = useId();
  const idPelId = useId();
  const idTiketId = useId();
  const sbuId = useId();
  const disconnectedOutcomeId = useId();
  const callStatusId = useId();
  const callbackId = useId();

  const {
    answers,
    setAnswers,
    currentSection,
    setCurrentSection,
    showRespondentEditor,
    setShowRespondentEditor,
    disconnectedOutcome,
    setDisconnectedOutcome,
    callStatus,
    setCallStatus,
    callbackAt,
    setCallbackAt,
    draftSavedAt,
    resetDraft,
    clearDraftOnSubmit,
  } = useCxWizardDraft<GangguanSectionId>({
    ticket,
    columns,
    agentName: user?.name ?? '',
    serviceType: 'keluhan',
    connectionBranch,
    canEdit,
    buildInitialAnswers: buildInitialGangguanAnswers,
    getStartSection: getStartGangguanSectionId,
    buildPath: buildGangguanPath,
    validateSection1: (a) => validateGangguanSection('sec_1', a),
  });
  const [stepError, setStepError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const path = buildGangguanPath(connectionBranch, answers);
  const currentIdx = Math.max(0, path.indexOf(currentSection));
  const isFinalStep = currentSection === 'sec_27';
  const nextSection = getNextGangguanSectionId(currentSection, answers);

  const updateAnswer = <K extends keyof CxGangguanFormAnswers>(
    key: K,
    value: CxGangguanFormAnswers[K],
  ) => {
    setStepError(null);
    const next = { ...answers, [key]: value };
    setAnswers(next);
    if (!ticket.formSubmittedAt) {
      setCallStatus(deriveDefaultBucketStatusFromGangguan(connectionBranch, next));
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
    const sec1Err = validateGangguanSection('sec_1', answers);
    if (sec1Err) {
      setShowRespondentEditor(true);
      setStepError(sec1Err);
      return;
    }
    const err = validateGangguanSection(currentSection, answers);
    if (err) {
      setStepError(err);
      return;
    }
    if (nextSection) {
      setStepError(null);
      setCurrentSection(nextSection);
    }
  };

  const clearCutOffIfLeavingStatus = (targetSection: GangguanSectionId) => {
    if (answers.cutOffFromSection && targetSection !== 'sec_26' && targetSection !== 'sec_27') {
      const cleared: CxGangguanFormAnswers = {
        ...answers,
        cutOffFromSection: undefined,
      };
      setAnswers(cleared);
      if (!ticket.formSubmittedAt) {
        setCallStatus(deriveDefaultBucketStatusFromGangguan(connectionBranch, cleared));
      }
    }
  };

  const handleCutOff = () => {
    if (!canEdit || connectionBranch !== 'connected') return;
    setStepError(null);
    setAnswers((prev) => ({
      ...prev,
      cutOffFromSection: currentSection,
    }));
    setCallStatus('callback');
    setCurrentSection('sec_26');
  };

  const handleBack = () => {
    if (currentIdx <= 0) return;
    const prevSection = path[currentIdx - 1]!;
    setStepError(null);
    clearCutOffIfLeavingStatus(prevSection);
    setCurrentSection(prevSection);
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEdit) return;

    if (!isFinalStep) {
      handleNext();
      return;
    }

    const sec1Err = validateGangguanSection('sec_1', answers);
    if (sec1Err) {
      setShowRespondentEditor(true);
      setStepError(sec1Err);
      return;
    }
    const finalErr = validateGangguanSection('sec_27', answers);
    if (finalErr) {
      setStepError(finalErr);
      return;
    }

    setSaving(true);
    setStepError(null);
    const payload = deriveGangguanSubmissionPayload(connectionBranch, answers, {
      disconnectedOutcome,
      callStatus,
      callbackAt,
    });
    const sourceInfo = classifyCxTicketSource(ticket);

    try {
      const res = await apiClient.cxSubmitTicketForm(ticket.id, payload);
      clearDraftOnSubmit();
      showToast({
        title: ticket.formSubmittedAt
          ? 'Form konfirmasi Gangguan diperbarui'
          : 'Form konfirmasi Gangguan tersimpan',
        description: `${sourceInfo.identifier} • ${CX_CALL_STATUS_META[res.ticket.callStatus].label}`,
        tone: 'success',
      });
      onSaved(res.ticket);
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan form Gangguan.';
      setStepError(msg);
      showToast({ title: 'Gagal menyimpan', description: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const greetingPeriod = getGreetingTimePeriod();
  const displayCso = answers.namaOnlineCso?.trim() || '<Nama CSO>';
  const displayPelanggan = answers.namaPelanggan?.trim() || '<Nama Pelanggan>';
  const sec1Invalid = Boolean(validateGangguanSection('sec_1', answers));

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
            } ${
              connectionBranch === 'connected' ? 'bg-primary/5' : 'bg-amber-50/70'
            }`}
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
                    ? 'Form Call Terhubung — Gangguan'
                    : 'Form Tidak Terhubung — Gangguan'}
                </p>
                <p className="truncate text-[11px] text-text-secondary">
                  <span>
                    {currentSection === 'sec_11_petugas'
                      ? 'Bagian 11a'
                      : currentSection.replace('sec_', 'Bagian ')}
                    : {GANGGUAN_SECTION_TITLES[currentSection]}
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
            <div className="grid grid-cols-1 gap-3 bg-white p-3.5 sm:grid-cols-2 rounded-b-xl">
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
                <label htmlFor={idTiketId} className="mb-1 block text-xs font-medium text-slate-600">
                  ID Tiket *
                </label>
                <input
                  id={idTiketId}
                  type="text"
                  disabled={!canEdit}
                  value={answers.idTiket ?? ''}
                  onChange={(e) => updateAnswer('idTiket', e.target.value)}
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
                  {GANGGUAN_SBU_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}
        </div>

        <CxWizardStepTrail
          steps={path.map((id) => ({
            id,
            label: formatWizardStepShortLabel(GANGGUAN_SECTION_TITLES[id]),
          }))}
          currentStepId={currentSection}
          onSelectStep={(stepId) => {
            const target = stepId as GangguanSectionId;
            setStepError(null);
            clearCutOffIfLeavingStatus(target);
            setCurrentSection(target);
          }}
          draftSavedAt={canEdit ? draftSavedAt : null}
          onCutOff={
            canEdit &&
            connectionBranch === 'connected' &&
            currentSection !== 'sec_26' &&
            currentSection !== 'sec_27'
              ? handleCutOff
              : undefined
          }
          onResetDraft={
            canEdit
              ? () => {
                  setStepError(null);
                  resetDraft();
                }
              : undefined
          }
        />

        {/* Active Section Body (Sections 3..27) */}
        <div className="space-y-4 rounded-xl border border-border bg-white p-4 shadow-2xs">
          {currentSection === 'sec_3' ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-primary/20 bg-primary/4 p-3 text-xs leading-relaxed text-slate-700">
                <p>Selamat {greetingPeriod},</p>
                <p>
                  Saya <strong>{displayCso}</strong> dari Tim Customer Experience ICONNET,
                </p>
                <p>
                  Apakah benar saat ini terhubung dengan Bapak/Ibu{' '}
                  <strong>{displayPelanggan}</strong>? *
                </p>
              </div>
              <GangguanRadioGroup
                name="greetingStatus"
                legend="Konfirmasi Identitas Responden *"
                value={answers.greetingStatus}
                disabled={!canEdit}
                options={[
                  { value: 'Benar', label: 'Benar', nextHint: 'Cek Status Internet' },
                  { value: 'Salah', label: 'Salah', nextHint: 'Tanya Penerima Telepon' },
                ]}
                onChange={(v) => updateAnswer('greetingStatus', v)}
              />
            </div>
          ) : null}

          {currentSection === 'sec_4' ? (
            <GangguanRadioGroup
              name="kondisiInternet"
              legend={`Bapak /Ibu ${displayPelanggan}, Sehubungan dengan pelaporan gangguan internet yang bapak/ibu sampaikan, apakah saat ini internet di rumah sudah normal ? *`}
              value={answers.kondisiInternet}
              disabled={!canEdit}
              options={[
                { value: 'Normal', label: 'Normal', nextHint: 'Kesediaan Survei' },
                {
                  value: 'Normal tapi kendala',
                  label: 'Normal tapi kendala',
                  nextHint: 'Langsung ke STATUS',
                },
                { value: 'Belum normal', label: 'Belum normal', nextHint: 'Langsung ke STATUS' },
              ]}
              onChange={(v) => updateAnswer('kondisiInternet', v)}
            />
          ) : null}

          {currentSection === 'sec_5' ? (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="sec5-responder-name"
                  className="mb-1 block text-xs font-semibold text-text-primary"
                >
                  Lalu dengan siapa saat ini saya berbicara? *
                </label>
                <input
                  id="sec5-responder-name"
                  type="text"
                  disabled={!canEdit}
                  value={answers.namaResponderLain ?? ''}
                  onChange={(e) => updateAnswer('namaResponderLain', e.target.value)}
                  placeholder="Nama penerima telepon saat ini..."
                  className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>
              <GangguanRadioGroup
                name="mengetahuiProses"
                legend="Apakah Bapak/Ibu mengetahui proses penanganan gangguan ICONNET di rumah? *"
                value={answers.mengetahuiProses}
                disabled={!canEdit}
                options={[
                  {
                    value: 'Ya, mengetahui',
                    label: 'Ya, mengetahui',
                    nextHint: 'Kesediaan Survei',
                  },
                  {
                    value: 'Tidak mengetahui',
                    label: 'Tidak mengetahui',
                    nextHint: 'Minta No Alternatif',
                  },
                ]}
                onChange={(v) => updateAnswer('mengetahuiProses', v)}
              />
            </div>
          ) : null}

          {currentSection === 'sec_6' ? (
            <GangguanRadioGroup
              name="bersediaKontakLain"
              legend="Apakah kami bisa meminta nomor telepon Bapak/ibu yang mengetahui penanganan gangguan di rumah Bapak/Ibu? *"
              value={answers.bersediaKontakLain}
              disabled={!canEdit}
              options={[
                { value: 'Ya', label: 'Ya', nextHint: 'Input No Alternatif' },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Langsung ke STATUS' },
              ]}
              onChange={(v) => updateAnswer('bersediaKontakLain', v)}
            />
          ) : null}

          {currentSection === 'sec_7' ? (
            <div>
              <label
                htmlFor="sec7-kontak-alt"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Nama dan No telepon yang bisa dihubungi *
              </label>
              <input
                id="sec7-kontak-alt"
                type="text"
                disabled={!canEdit}
                value={answers.kontakAlternatif ?? ''}
                onChange={(e) => updateAnswer('kontakAlternatif', e.target.value)}
                placeholder="Contoh: Ibu Rina - 0812xxxxxxx"
                className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
              />
            </div>
          ) : null}

          {currentSection === 'sec_8' ? (
            <GangguanRadioGroup
              name="bersediaSurvei"
              legend="Sebagai upaya peningkatan kualitas layanan ICONNET. Mohon kesediaannya bapak/ ibu untuk menjawab beberapa pertanyaan dalam waktu 5 menit kedepan. Apakah Bapak/ Ibu bersedia? *"
              value={answers.bersediaSurvei}
              disabled={!canEdit}
              options={[
                { value: 'Bersedia', label: 'Bersedia', nextHint: 'Pertanyaan Survei' },
                {
                  value: 'Tidak bersedia',
                  label: 'Tidak bersedia',
                  nextHint: 'Tanya Jam Pengganti',
                },
              ]}
              onChange={(v) => updateAnswer('bersediaSurvei', v)}
            />
          ) : null}

          {currentSection === 'sec_9' ? (
            <GangguanRadioGroup
              name="bersediaDihubungiLain"
              legend="“Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?” *"
              value={answers.bersediaDihubungiLain}
              disabled={!canEdit}
              options={[
                { value: 'Ya', label: 'Ya', nextHint: 'Isi Waktu Dihubungi' },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Langsung ke STATUS' },
              ]}
              onChange={(v) => updateAnswer('bersediaDihubungiLain', v)}
            />
          ) : null}

          {currentSection === 'sec_10' ? (
            <div>
              <label
                htmlFor="sec10-waktu-dihubungi"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Waktu yang diinginkan untuk dihubungi kembali (tanggal dan jam) *
              </label>
              <input
                id="sec10-waktu-dihubungi"
                type="text"
                disabled={!canEdit}
                value={answers.waktuDihubungi ?? ''}
                onChange={(e) => updateAnswer('waktuDihubungi', e.target.value)}
                placeholder="Contoh: Besok 25 Des 2026 jam 14:00 WIB"
                className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
              />
            </div>
          ) : null}

          {currentSection === 'sec_11' ? (
            <GangguanRadioGroup
              name="adaPetugasDatang"
              legend="Apakah terdapat petugas gangguan yang datang ke rumah Bapak/ Ibu? *"
              value={answers.adaPetugasDatang}
              disabled={!canEdit}
              options={[
                {
                  value: 'Ada petugas yang datang',
                  label: 'Ada petugas yang datang',
                  nextHint: 'Pertanyaan Gangguan',
                },
                {
                  value: 'Tidak ada petugas yang datang',
                  label: 'Tidak ada petugas yang datang',
                  nextHint: 'Pilihan Kontak',
                },
              ]}
              onChange={(v) => updateAnswer('adaPetugasDatang', v)}
            />
          ) : null}

          {currentSection === 'sec_11_petugas' ? (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Pertanyaan Gangguan (Kunjungan Petugas)
              </p>

              {(
                [
                  {
                    field: 'petugasMenghubungiSebelumDatang',
                    label: '1. Apakah petugas menghubungi Bapak/ibu sebelum datang ke lokasi? *',
                    options: ['Ya', 'Tidak', 'Tidak terjawab'],
                  },
                  {
                    field: 'petugasSesuaiJadwal',
                    label:
                      '2. Apakah waktu kedatangan petugas sesuai dengan jadwal yang disampaikan? *',
                    options: ['Ya', 'Tidak', 'Tidak terjawab'],
                  },
                  {
                    field: 'petugasCepatDatang',
                    label: '3. Apakah petugas cepat datang ke lokasi setelah melapor? *',
                    options: ['Ya', 'Tidak', 'Tidak terjawab'],
                  },
                  {
                    field: 'lamaPetugasDatang',
                    label: '4. Berapa lama petugas datang setelah pelaporan disampaikan? *',
                    options: ['1 hari', '2 hari', '3 hari', '>= 4 hari', 'Tidak terjawab'],
                  },
                  {
                    field: 'petugasPakaiSeragamApd',
                    label:
                      '5. Apakah petugas yang datang menggunakan seragam dan atribut perlindungan diri? *',
                    options: ['Ya', 'Tidak', 'Tidak terjawab'],
                  },
                  {
                    field: 'petugasRamahSopan',
                    label: '6. Apakah petugas ramah dan sopan ? *',
                    options: ['Ya', 'Tidak', 'Tidak terjawab'],
                  },
                  {
                    field: 'petugasSelesaikanKendala',
                    label: '7. Apakah petugas dapat menyelesaikan kendala internet yang dialami? *',
                    options: ['Ya', 'Tidak', 'Tidak terjawab'],
                  },
                  {
                    field: 'petugasMintaBiayaTip',
                    label:
                      '8. Apakah petugas meminta/menerima tambahan biaya / tip sebelum meninggalkan lokasi? *',
                    options: ['Ya', 'Tidak', 'Tidak terjawab'],
                  },
                ] as const
              ).map((q) => (
                <fieldset
                  key={q.field}
                  className="rounded-lg border border-border bg-slate-50/60 p-3"
                >
                  <legend className="mb-2 text-xs font-semibold text-text-primary">{q.label}</legend>
                  <div
                    className={`grid gap-2 ${
                      q.options.length > 3 ? 'grid-cols-2 sm:grid-cols-5' : 'grid-cols-3'
                    }`}
                  >
                    {q.options.map((opt) => {
                      const active = answers[q.field] === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={!canEdit}
                          aria-pressed={active}
                          onClick={() =>
                            updateAnswer(q.field, opt as CxGangguanFormAnswers[typeof q.field])
                          }
                          className={`rounded-md border px-2 py-2 text-xs font-medium transition-colors ${
                            active
                              ? 'border-primary bg-primary text-white'
                              : 'border-border bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>
              ))}
            </div>
          ) : null}

          {currentSection === 'sec_12' ? (
            <GangguanRadioGroup
              name="pilihanKontak"
              legend="Ketika terkendala jaringan internet, Bapak/ ibu menghubungi ke Contact Center , Sales atau Petugas gangguan? *"
              value={answers.pilihanKontak}
              disabled={!canEdit}
              options={[
                { value: 'Contact Center', label: 'Contact Center', nextHint: 'Kanal & Kualitas CC' },
                { value: 'Sales ICONNET', label: 'Sales ICONNET', nextHint: 'Langsung ke Data ICRM' },
                {
                  value: 'Petugas Gangguan',
                  label: 'Petugas Gangguan',
                  nextHint: 'Langsung ke Data ICRM',
                },
              ]}
              onChange={(v) => updateAnswer('pilihanKontak', v)}
            />
          ) : null}

          {currentSection === 'sec_13' ? (
            <GangguanRadioGroup
              name="kanalCc"
              legend="Media apa yang digunakan ketika bapak/ ibu melapor ke Contact Center? *"
              value={answers.kanalCc}
              disabled={!canEdit}
              options={GANGGUAN_KANAL_CC_OPTIONS.map((k) => ({ value: k, label: k }))}
              onChange={(v) => updateAnswer('kanalCc', v)}
            />
          ) : null}

          {currentSection === 'sec_14' ? (
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                Pertanyaan Terkait Contact Center
              </p>
              {(
                [
                  {
                    field: 'ccMudahTerhubung',
                    label:
                      '1. Apakah Bapak/Ibu mudah terhubung dengan Agent Customer Service kami? *',
                  },
                  {
                    field: 'ccCepatRespon',
                    label:
                      '2. Apakah Customer Service kami cepat dalam merespon pertanyaan Bapak/ Ibu? *',
                  },
                  {
                    field: 'ccMemberiSolusi',
                    label:
                      '3. Apakah Customer Service kami memberikan solusi yang Bapak/ibu dibutuhkan? *',
                  },
                ] as const
              ).map((q) => (
                <div key={q.field} className="rounded-lg border border-border bg-slate-50/60 p-3">
                  <p className="mb-2 text-xs font-semibold text-text-primary">{q.label}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Ya', 'Tidak', 'Tidak terjawab'] as const).map((opt) => {
                      const active = answers[q.field] === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={!canEdit}
                          aria-pressed={active}
                          onClick={() => updateAnswer(q.field, opt)}
                          className={`rounded-md border px-2 py-2 text-xs font-medium transition-colors ${
                            active
                              ? 'border-primary bg-primary text-white'
                              : 'border-border bg-white text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {currentSection === 'sec_15' ? (
            <div className="space-y-3">
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-medium text-sky-900">
                Data ICRM (Tidak ditanyakan kepada responden — dicek langsung pada ICRM Customer Information)
              </div>
              <GangguanRadioGroup
                name="icrmSudahHubungkanMyIcon"
                legend="Apakah pada ICRM Customer Information, pelanggan sudah menghubungkan akun MyICON+? *"
                value={answers.icrmSudahHubungkanMyIcon}
                disabled={!canEdit}
                options={[
                  { value: 'Sudah', label: 'Sudah', nextHint: 'Evaluasi MyICON+' },
                  { value: 'Belum', label: 'Belum', nextHint: 'Download & Panduan MyICON+' },
                ]}
                onChange={(v) => updateAnswer('icrmSudahHubungkanMyIcon', v)}
              />
            </div>
          ) : null}

          {currentSection === 'sec_16' ? (
            <GangguanRadioGroup
              name="puasMyIcon"
              legend="Saat kami lakukan pengecekan, Bapak/Ibu telah menggunakan aplikasi MYICON+. Apakah Bapak/Ibu puas terhadap aplikasi MYICON+?"
              value={answers.puasMyIcon}
              disabled={!canEdit}
              options={[
                { value: 'Ya', label: 'Ya', nextHint: 'Fitur Bermanfaat' },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Kendala MyICON+' },
                { value: 'Tidak terjawab', label: 'Tidak terjawab', nextHint: 'Kendala MyICON+' },
              ]}
              onChange={(v) => updateAnswer('puasMyIcon', v)}
            />
          ) : null}

          {currentSection === 'sec_17' ? (
            <div>
              <label
                htmlFor="sec17-fitur"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Fitur apa yang sangat bermaanfaat untuk bapak/ibu? *
              </label>
              <input
                id="sec17-fitur"
                type="text"
                disabled={!canEdit}
                value={answers.fiturBermanfaatMyIcon ?? ''}
                onChange={(e) => updateAnswer('fiturBermanfaatMyIcon', e.target.value)}
                placeholder="Contoh: Pembayaran tagihan, cek status laporan, promo..."
                className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
              />
            </div>
          ) : null}

          {currentSection === 'sec_18' ? (
            <GangguanRadioGroup
              name="kendalaMyIcon"
              legend="Apakah Bapak/Ibu pernah mengalami kendala pada saat menggunakan aplikasi MYICON+?"
              value={answers.kendalaMyIcon}
              disabled={!canEdit}
              options={[
                { value: 'Ya', label: 'Ya', nextHint: 'Detail Kendala' },
                { value: 'Tidak', label: 'Tidak', nextHint: 'Saran MyICON+' },
                { value: 'Tidak terjawab', label: 'Tidak terjawab', nextHint: 'Saran MyICON+' },
              ]}
              onChange={(v) => updateAnswer('kendalaMyIcon', v)}
            />
          ) : null}

          {currentSection === 'sec_19' ? (
            <div>
              <label
                htmlFor="sec19-detail-kendala"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Mohon informasikan kendala yang pernah dialami *
              </label>
              <textarea
                id="sec19-detail-kendala"
                rows={3}
                disabled={!canEdit}
                value={answers.detailKendalaMyIcon ?? ''}
                onChange={(e) => updateAnswer('detailKendalaMyIcon', e.target.value)}
                placeholder="Jelaskan kendala yang dialami responden saat menggunakan MyICON+..."
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
              />
            </div>
          ) : null}

          {currentSection === 'sec_20' ? (
            <div>
              <label
                htmlFor="sec20-saran"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Silakan Bapak/Ibu dapat memberikan saran agar aplikasi MyICON+ dapat memenuhi harapan dari Bapak/Ibu (Opsional)
              </label>
              <textarea
                id="sec20-saran"
                rows={3}
                disabled={!canEdit}
                value={answers.saranMyIcon ?? ''}
                onChange={(e) => updateAnswer('saranMyIcon', e.target.value)}
                placeholder="Saran responden terhadap aplikasi MyICON+..."
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
              />
            </div>
          ) : null}

          {currentSection === 'sec_21' ? (
            <GangguanRadioGroup
              name="downloadMyIcon"
              legend="Apakah Bapak/Ibu sudah mengunduh aplikasi MyICON+ ? *"
              value={answers.downloadMyIcon}
              disabled={!canEdit}
              options={[
                { value: 'Sudah', label: 'Sudah' },
                { value: 'Belum', label: 'Belum' },
                { value: 'Tidak tahu', label: 'Tidak tahu' },
                { value: 'Tidak terjawab', label: 'Tidak terjawab' },
              ]}
              onChange={(v) => updateAnswer('downloadMyIcon', v)}
            />
          ) : null}

          {currentSection === 'sec_22' ? (
            <GangguanRadioGroup
              name="penggunaanMyIcon"
              legend="Apakah Bapak/Ibu sudah pernah menggunakan aplikasi MyICON+? *"
              value={answers.penggunaanMyIcon}
              disabled={!canEdit}
              options={[
                { value: 'Sudah', label: 'Sudah', nextHint: 'Panduan MyICON+' },
                { value: 'Belum', label: 'Belum', nextHint: 'Panduan MyICON+' },
                { value: 'Tidak tahu', label: 'Tidak tahu', nextHint: 'Panduan MyICON+' },
                { value: 'Tidak terjawab', label: 'Tidak terjawab', nextHint: 'CSAT & NPS' },
              ]}
              onChange={(v) => updateAnswer('penggunaanMyIcon', v)}
            />
          ) : null}

          {currentSection === 'sec_23' ? (
            <div className="space-y-3 rounded-lg border border-primary/20 bg-primary/4 p-3.5 text-xs leading-relaxed text-slate-700">
              <p className="font-bold text-primary">
                Panduan Agent — Penggunaan Akun Aplikasi MyICON+
              </p>
              <p>
                Saat ini saya akan memandu Bapak/Ibu dalam menggunakan akun pada aplikasi MyICON+,
                mohon kesediaan Bapak/Ibu untuk mencoba saat telepon ini masih terhubung.
              </p>
              <ol className="list-decimal space-y-1.5 pl-4">
                <li>Buka aplikasi MyICON+ pada handphone Bapak/Ibu</li>
                <li>
                  Apakah bapak/ibu sudah login menggunakan akun Google/Apple?
                  <ul className="mt-1 list-disc pl-4 text-text-secondary">
                    <li>Jika sudah masuk ke halaman utama,</li>
                    <li>
                      Jika belum maka login menggunakan <em>google/apple</em> kemudian masuk ke
                      halaman utama
                    </li>
                  </ul>
                </li>
                <li>
                  Pada sisi kiri atas klik <strong>Hubungkan akun</strong> dan pilih menghubungkan
                  akun melalui Nomor telepon Whatsapp atau Email yang terdaftar ICONNET
                </li>
                <li>Cek kode OTP yang kami kirimkan melalui Whatsapp/ Email</li>
                <li>Ketik kode OTP yang diterima pada aplikasi MyICON+</li>
                <li>
                  Akun telah berhasil terhubung dengan ID pelanggan ICONNET Bapak/Ibu
                </li>
              </ol>
              <p className="pt-1 text-text-secondary">
                Selanjutnya Bapak/Ibu dapat menikmati beberapa fitur MyICON+ seperti layanan
                informasi produk, promo, tagihan dan pembuatan laporan. Terima kasih telah bersedia
                menghubungkan akun pada MyICON+. Agar Semua makin mudah, selalu gunakan aplikasi
                MyICON+.
              </p>
            </div>
          ) : null}

          {currentSection === 'sec_24' ? (
            <GangguanRadioGroup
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

          {currentSection === 'sec_25' ? (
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
                  htmlFor="sec25-saran-iconnet"
                  className="mb-1 block text-xs font-semibold text-text-primary"
                >
                  Bapak /Ibu ({displayPelanggan}) Silakan memberikan saran untuk meningkatkan layanan
                  ICONNET *
                </label>
                <textarea
                  id="sec25-saran-iconnet"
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

          {currentSection === 'sec_26' ? (
            <div className="space-y-4">
              {answers.cutOffFromSection ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                  Mode <strong>Cut Off</strong> (call / survei terputus) — Status antrean otomatis
                  masuk <strong>Callback</strong>.
                </div>
              ) : null}
              {connectionBranch === 'disconnected' ? (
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
                    className="min-h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  >
                    {DISCONNECTED_OUTCOMES.map((val) => (
                      <option key={val} value={val}>
                        {CX_CALL_OUTCOME_LABELS[val]}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              <GangguanRadioGroup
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
            </div>
          ) : null}

          {currentSection === 'sec_27' ? (
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="sec27-keterangan"
                  className="mb-1 block text-xs font-semibold text-text-primary"
                >
                  Masukkan keterangan tambahan *
                </label>
                <textarea
                  id="sec27-keterangan"
                  rows={3}
                  disabled={!canEdit}
                  value={answers.keteranganTambahan ?? ''}
                  onChange={(e) => updateAnswer('keteranganTambahan', e.target.value)}
                  placeholder="Ringkasan keterangan hasil call atau tindak lanjut..."
                  className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                />
              </div>

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-text-primary">
                  Apakah memerlukan tindak lanjut Negative Solver? *
                </legend>
                <div className="space-y-1.5">
                  {GANGGUAN_NS_FOLLOWUP_OPTIONS.map((opt) => {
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

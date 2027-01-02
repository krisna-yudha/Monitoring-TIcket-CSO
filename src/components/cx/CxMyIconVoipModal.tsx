import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  PhoneCall,
  PhoneOff,
  Save,
  Smartphone,
  Square,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { ApiClientError, apiClient } from '../../services/api/apiClient';
import type {
  CxCallOutcome,
  CxCallStatus,
  CxMyIconVoipFormAnswers,
  CxMyIconVoipSurveyRecord,
} from '../../types/spreadsheet';
import {
  parseCallbackScheduleInput,
  validateCallbackScheduleInput,
} from '../../utils/cxCallbackSchedule';
import { CX_CALL_OUTCOME_LABELS, CX_CALL_STATUS_META } from '../../utils/cxLabels';
import {
  MYICON_VOIP_ADVANCE_SOLVER_NONE,
  MYICON_VOIP_ADVANCE_SOLVER_OPTIONS,
  MYICON_VOIP_DISCONNECTED_OUTCOMES,
  MYICON_VOIP_FEATURES,
  MYICON_VOIP_FREKUENSI_OPTIONS,
  MYICON_VOIP_SBU_OPTIONS,
  MYICON_VOIP_SECTION_TITLES,
  buildInitialMyIconVoipAnswers,
  buildMyIconVoipPath,
  deriveDefaultBucketStatusFromMyIconVoip,
  deriveMyIconVoipSubmissionPayload,
  getGreetingTimePeriod,
  getNextMyIconVoipSectionId,
  getStartMyIconVoipSectionId,
  hasMidCallDisconnectInMyIconSection,
  isAnyMyIconCallDisconnectedMidway,
  type MyIconVoipSectionId,
  validateMyIconVoipSection,
} from '../../utils/cxMyIconVoipForm';
import { CxBucketStatusFields } from './CxBucketStatusFields';
import {
  CxWizardStepTrail,
  formatWizardStepShortLabel,
} from './CxWizardStepTrail';

export type MyIconVoipCallBranch = 'connected' | 'disconnected';

interface RadioOptionItem<T extends string> {
  value: T;
  label: string;
  nextHint?: string;
}

function MyIconRadioGroup<T extends string>({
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
          const isCutOffOption = opt.value === 'Call terputus';
          return (
            <label
              key={opt.value}
              className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2.5 text-xs transition-colors ${
                disabled ? 'cursor-default opacity-75' : 'hover:border-primary/40 hover:bg-primary/4'
              } ${
                selected
                  ? isCutOffOption
                    ? 'border-rose-300 bg-rose-50 font-semibold text-rose-800'
                    : 'border-primary bg-primary/8 font-semibold text-blue-800'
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
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                    isCutOffOption
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-slate-100 text-text-secondary'
                  }`}
                >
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

interface CxMyIconVoipModalProps {
  open: boolean;
  survey: CxMyIconVoipSurveyRecord | null;
  initialBranch?: MyIconVoipCallBranch;
  canEdit: boolean;
  onClose: () => void;
  onSaved: (saved: CxMyIconVoipSurveyRecord) => void;
}

export function CxMyIconVoipModal({
  open,
  survey,
  initialBranch = 'connected',
  canEdit,
  onClose,
  onSaved,
}: CxMyIconVoipModalProps) {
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

  const [connectionBranch, setConnectionBranch] =
    useState<MyIconVoipCallBranch>(initialBranch);
  const [answers, setAnswers] = useState<CxMyIconVoipFormAnswers>({});
  const [currentSection, setCurrentSection] = useState<MyIconVoipSectionId>('sec_3');
  const [showRespondentEditor, setShowRespondentEditor] = useState(true);
  const [disconnectedOutcome, setDisconnectedOutcome] =
    useState<Exclude<CxCallOutcome, 'tersambung'>>('tidak_diangkat');
  const [callStatus, setCallStatus] = useState<CxCallStatus>('completed');
  const [callbackAt, setCallbackAt] = useState('');
  const [stepError, setStepError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const derivedBranch: MyIconVoipCallBranch = survey
      ? survey.callOutcome && survey.callOutcome !== 'tersambung'
        ? 'disconnected'
        : 'connected'
      : initialBranch;
    const initialAnswers = buildInitialMyIconVoipAnswers(
      survey,
      user?.name ?? '',
      derivedBranch,
    );
    setConnectionBranch(derivedBranch);
    setAnswers(initialAnswers);
    setCurrentSection(getStartMyIconVoipSectionId(derivedBranch));
    setShowRespondentEditor(!survey || Boolean(validateMyIconVoipSection('sec_1', initialAnswers)));
    setDisconnectedOutcome(
      survey?.callOutcome && survey.callOutcome !== 'tersambung'
        ? survey.callOutcome
        : 'tidak_diangkat',
    );
    setCallStatus(
      survey?.callStatus ?? (derivedBranch === 'disconnected' ? 'disconnected' : 'completed'),
    );
    setCallbackAt(survey?.callbackAt ?? '');
    setStepError(null);
  }, [open, survey, initialBranch, user?.name]);

  if (!open) return null;

  const path = buildMyIconVoipPath(connectionBranch, answers);
  const currentIdx = Math.max(0, path.indexOf(currentSection));
  const isFinalStep = currentSection === 'sec_15';
  const nextSection = getNextMyIconVoipSectionId(currentSection, answers);
  const sec1Invalid = Boolean(validateMyIconVoipSection('sec_1', answers));
  const greetingPeriod = getGreetingTimePeriod();
  const displayCso = answers.namaOnlineCso?.trim() || '<Nama CSO>';
  const displayPelanggan = answers.namaPelanggan?.trim() || '<Nama Pelanggan>';
  const midCallDisconnected = hasMidCallDisconnectInMyIconSection(currentSection, answers);

  const handleBranchSwitch = (nextBranch: MyIconVoipCallBranch) => {
    if (!canEdit || nextBranch === connectionBranch) return;
    setStepError(null);
    const nextAnswers: CxMyIconVoipFormAnswers = {
      ...answers,
      berhasilTerhubung: nextBranch === 'connected' ? 'Ya' : 'Tidak',
      ...(nextBranch === 'disconnected' ? { cutOffFromSection: undefined } : {}),
    };
    setConnectionBranch(nextBranch);
    setAnswers(nextAnswers);
    setCurrentSection(getStartMyIconVoipSectionId(nextBranch));
    if (!survey) {
      setCallStatus(deriveDefaultBucketStatusFromMyIconVoip(nextBranch, nextAnswers));
    }
  };

  const updateAnswer = <K extends keyof CxMyIconVoipFormAnswers>(
    key: K,
    value: CxMyIconVoipFormAnswers[K],
  ) => {
    setStepError(null);
    const next: CxMyIconVoipFormAnswers = { ...answers, [key]: value };
    setAnswers(next);
    if (key === 'waktuDihubungi' && typeof value === 'string') {
      const parsedCb = parseCallbackScheduleInput(value);
      if (parsedCb) {
        setCallbackAt(parsedCb);
      }
    }
    if (value === 'Call terputus' && connectionBranch === 'connected') {
      setCallStatus('callback');
      if (!next.statusKelengkapan) {
        next.statusKelengkapan = 'Tidak lengkap';
      }
    } else if (!survey) {
      setCallStatus(deriveDefaultBucketStatusFromMyIconVoip(connectionBranch, next));
    }
  };

  const toggleAdvanceSolverOption = (opt: string) => {
    if (!canEdit) return;
    setStepError(null);
    setAnswers((prev) => {
      const current = prev.tindakLanjutAdvanceSolver ?? [];
      if (current.includes(opt)) {
        return {
          ...prev,
          tindakLanjutAdvanceSolver: current.filter((item) => item !== opt),
        };
      }
      if (opt === MYICON_VOIP_ADVANCE_SOLVER_NONE) {
        return { ...prev, tindakLanjutAdvanceSolver: [opt] };
      }
      return {
        ...prev,
        tindakLanjutAdvanceSolver: [
          ...current.filter((item) => item !== MYICON_VOIP_ADVANCE_SOLVER_NONE),
          opt,
        ],
      };
    });
  };

  const clearCutOffIfLeavingStatus = (targetSection: MyIconVoipSectionId) => {
    if (answers.cutOffFromSection && targetSection !== 'sec_14' && targetSection !== 'sec_15') {
      const cleared: CxMyIconVoipFormAnswers = {
        ...answers,
        cutOffFromSection: undefined,
      };
      setAnswers(cleared);
      if (!survey) {
        setCallStatus(deriveDefaultBucketStatusFromMyIconVoip(connectionBranch, cleared));
      }
    }
  };

  const handleCutOff = () => {
    if (!canEdit || connectionBranch !== 'connected') return;
    setStepError(null);
    setAnswers((prev) => ({
      ...prev,
      cutOffFromSection: currentSection,
      statusKelengkapan: prev.statusKelengkapan ?? 'Tidak lengkap',
    }));
    setCallStatus('callback');
    setCurrentSection('sec_14');
  };

  const handleNext = () => {
    const sec1Err = validateMyIconVoipSection('sec_1', answers);
    if (sec1Err) {
      setShowRespondentEditor(true);
      setStepError(sec1Err);
      return;
    }
    const err = validateMyIconVoipSection(currentSection, answers);
    if (err) {
      setStepError(err);
      return;
    }
    if (currentSection === 'sec_6' && answers.waktuDihubungi) {
      const parsedCb = parseCallbackScheduleInput(answers.waktuDihubungi);
      if (parsedCb && !callbackAt) {
        setCallbackAt(parsedCb);
      }
    }
    if (nextSection) {
      if (
        nextSection === 'sec_14' &&
        hasMidCallDisconnectInMyIconSection(currentSection, answers)
      ) {
        setAnswers((prev) => ({
          ...prev,
          statusKelengkapan: prev.statusKelengkapan ?? 'Tidak lengkap',
        }));
        setCallStatus('callback');
      }
      setStepError(null);
      setCurrentSection(nextSection);
    }
  };

  const handleBack = () => {
    if (currentIdx <= 0) return;
    const prevSection = path[currentIdx - 1]!;
    setStepError(null);
    clearCutOffIfLeavingStatus(prevSection);
    setCurrentSection(prevSection);
  };

  const submitForm = async () => {
    if (!canEdit || !isFinalStep || saving) return;

    const sec1Err = validateMyIconVoipSection('sec_1', answers);
    if (sec1Err) {
      setShowRespondentEditor(true);
      setStepError(sec1Err);
      return;
    }
    const finalErr = validateMyIconVoipSection('sec_15', answers);
    if (finalErr) {
      setStepError(finalErr);
      return;
    }
    if (callStatus === 'callback') {
      const cbErr = validateCallbackScheduleInput(callbackAt || answers.waktuDihubungi || '');
      if (cbErr) {
        setStepError(cbErr);
        return;
      }
    }

    setSaving(true);
    setStepError(null);
    const payload = deriveMyIconVoipSubmissionPayload(connectionBranch, answers, {
      disconnectedOutcome,
      callStatus,
      callbackAt,
    });

    try {
      const res = survey
        ? await apiClient.cxUpdateMyIconVoipSurvey(survey.id, payload)
        : await apiClient.cxCreateMyIconVoipSurvey(payload);

      showToast({
        title: survey
          ? 'Jawaban Rating MyICON+ & VoIP diperbarui'
          : 'Jawaban Rating MyICON+ & VoIP tersimpan',
        description: `${res.survey.customerName} • ${CX_CALL_STATUS_META[res.survey.callStatus].label}`,
        tone: 'success',
      });
      onSaved(res.survey);
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Gagal menyimpan jawaban Rating MyICON+ & VoIP.';
      setStepError(msg);
      showToast({ title: 'Gagal menyimpan', description: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEdit) return;
    if (!isFinalStep) {
      handleNext();
    }
  };

  const sectionBadgeLabel =
    currentSection === 'sec_7b'
      ? 'Bagian 7b'
      : currentSection === 'sec_12a'
        ? 'Bagian 12a'
        : currentSection === 'sec_12b'
          ? 'Bagian 12b'
          : currentSection === 'sec_13b'
            ? 'Bagian 13b'
            : currentSection.replace('sec_', 'Bagian ');

  return (
    <div
      data-testid="mv-form-backdrop"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-3 backdrop-blur-[2px] sm:p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mv-form-modal-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-white shadow-xl"
      >
        {/* Header */}
        <div className="border-b border-border bg-slate-50 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-blue-700">
              <Smartphone className="h-3 w-3" aria-hidden="true" />
              <span>{survey ? survey.idPermohonan : 'Entri Baru'}</span>
            </span>
            <span className="rounded border border-border bg-white px-2 py-0.5 text-[11px] font-medium text-text-secondary">
              Call Ratting MyICON+ &amp; VoIP
            </span>
            {survey ? (
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  CX_CALL_STATUS_META[survey.callStatus].badgeClass
                }`}
              >
                {CX_CALL_STATUS_META[survey.callStatus].label}
              </span>
            ) : null}
          </div>
          <h2 id="mv-form-modal-title" className="mt-1.5 truncate text-base font-bold text-text-primary">
            Form Call Ratting MyICON+ dan VoIP
            {answers.namaPelanggan?.trim() ? ` — ${answers.namaPelanggan.trim()}` : ''}
          </h2>
        </div>

        {/* Status Sambungan Switcher */}
        <div className="border-b border-border bg-slate-50/70 px-5 py-2.5">
          <p className="mb-1 text-[11px] font-semibold text-slate-600">
            Apakah berhasil terhubung ? *
          </p>
          <div
            role="group"
            aria-label="Status sambungan panggilan MyICON+ VoIP"
            className="grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              disabled={!canEdit}
              aria-pressed={connectionBranch === 'connected'}
              onClick={() => handleBranchSwitch('connected')}
              className={`flex min-h-8.5 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                connectionBranch === 'connected'
                  ? 'border-primary bg-primary text-white shadow-xs'
                  : 'border-border bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <PhoneCall className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ya — Call Terhubung</span>
            </button>
            <button
              type="button"
              disabled={!canEdit}
              aria-pressed={connectionBranch === 'disconnected'}
              onClick={() => handleBranchSwitch('disconnected')}
              className={`flex min-h-8.5 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60 ${
                connectionBranch === 'disconnected'
                  ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
                  : 'border-border bg-white text-slate-700 hover:bg-amber-50'
              }`}
            >
              <PhoneOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tidak — Tidak Terhubung</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col justify-between overflow-y-auto p-5">
          <div className="space-y-4">
            {!canEdit ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Mode baca saja: hanya Agent CX pemilik data, Team Leader CX, atau Admin yang dapat mengubah data ini.
              </div>
            ) : null}

            {/* Collapsible Data Responden */}
            <div className="rounded-xl border border-border bg-white shadow-2xs">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 ${
                  showRespondentEditor ? 'rounded-t-xl border-b border-border' : 'rounded-xl'
                } ${connectionBranch === 'connected' ? 'bg-primary/5' : 'bg-amber-50/70'}`}
              >
                <div className="min-w-0">
                  <p
                    className={`text-xs font-bold ${
                      connectionBranch === 'connected' ? 'text-primary' : 'text-amber-900'
                    }`}
                  >
                    {connectionBranch === 'connected'
                      ? 'Form Rating MyICON+ & VoIP — Terhubung'
                      : 'Form Rating MyICON+ & VoIP — Tidak Terhubung'}
                  </p>
                  <p className="truncate text-[11px] text-text-secondary">
                    {sectionBadgeLabel}: {MYICON_VOIP_SECTION_TITLES[currentSection]}
                    {answers.sbu ? ` • SBU: ${answers.sbu}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRespondentEditor((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                    sec1Invalid
                      ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                      : 'border-border bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{sec1Invalid ? 'Lengkapi Data Responden' : 'Data Responden'}</span>
                  {showRespondentEditor ? (
                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  )}
                </button>
              </div>

              {showRespondentEditor ? (
                <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2">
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
                      placeholder="Nama Agent CX"
                      className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor={pelangganId} className="mb-1 block text-xs font-medium text-slate-600">
                      Nama Pelanggan *
                    </label>
                    <input
                      id={pelangganId}
                      type="text"
                      disabled={!canEdit}
                      value={answers.namaPelanggan ?? ''}
                      onChange={(e) => updateAnswer('namaPelanggan', e.target.value)}
                      placeholder="Nama pelanggan yang dihubungi"
                      className="h-9 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor={telpId} className="mb-1 block text-xs font-medium text-slate-600">
                      No telepon *
                    </label>
                    <input
                      id={telpId}
                      type="text"
                      disabled={!canEdit}
                      value={answers.noTelepon ?? ''}
                      onChange={(e) => updateAnswer('noTelepon', e.target.value)}
                      placeholder="08xxxxxxxxxx"
                      className="h-9 w-full rounded-lg border border-border bg-white px-2.5 font-mono text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor={idPelId} className="mb-1 block text-xs font-medium text-slate-600">
                      ID Pelanggan *
                    </label>
                    <input
                      id={idPelId}
                      type="text"
                      disabled={!canEdit}
                      value={answers.idPelanggan ?? ''}
                      onChange={(e) => updateAnswer('idPelanggan', e.target.value)}
                      placeholder="ID Pelanggan ICONNET"
                      className="h-9 w-full rounded-lg border border-border bg-white px-2.5 font-mono text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                    />
                  </div>
                  <div>
                    <label htmlFor={idPermohonanId} className="mb-1 block text-xs font-medium text-slate-600">
                      ID Permohonan *
                    </label>
                    <input
                      id={idPermohonanId}
                      type="text"
                      disabled={!canEdit}
                      value={answers.idPermohonan ?? ''}
                      onChange={(e) => updateAnswer('idPermohonan', e.target.value)}
                      placeholder="ID Permohonan"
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
                      {MYICON_VOIP_SBU_OPTIONS.map((opt) => (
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
                label: formatWizardStepShortLabel(MYICON_VOIP_SECTION_TITLES[id]),
              }))}
              currentStepId={currentSection}
              onSelectStep={(stepId) => {
                const target = stepId as MyIconVoipSectionId;
                setStepError(null);
                clearCutOffIfLeavingStatus(target);
                setCurrentSection(target);
              }}
              onCutOff={
                canEdit &&
                connectionBranch === 'connected' &&
                currentSection !== 'sec_14' &&
                currentSection !== 'sec_15'
                  ? handleCutOff
                  : undefined
              }
            />

            {/* Active Slide Body */}
            <div className="space-y-4 rounded-xl border border-border bg-white p-4 shadow-2xs">
              {currentSection === 'sec_3' ? (
                <div className="space-y-3">
                  <div className="rounded-lg border border-primary/20 bg-primary/4 p-3 text-xs leading-relaxed text-slate-700">
                    <p>Selamat {greetingPeriod},</p>
                    <p>
                      Saya <strong>{displayCso}</strong> dari Tim Customer Experience ICONNET,
                    </p>
                    <p className="mt-1">
                      Apakah benar saat ini terhubung dengan Bapak/Ibu{' '}
                      <strong>{displayPelanggan}</strong>?
                    </p>
                  </div>
                  <MyIconRadioGroup
                    name="greetingStatus"
                    legend="Konfirmasi Identitas Responden *"
                    value={answers.greetingStatus}
                    disabled={!canEdit}
                    options={[
                      { value: 'Benar', label: 'Benar', nextHint: 'Kesediaan Survei' },
                      { value: 'Salah', label: 'Salah', nextHint: 'Langsung ke STATUS' },
                    ]}
                    onChange={(v) => updateAnswer('greetingStatus', v)}
                  />
                </div>
              ) : null}

              {currentSection === 'sec_4' ? (
                <div className="space-y-3">
                  <p className="rounded-lg border border-border bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-700">
                    &ldquo;Sebagai upaya peningkatan kualitas aplikasi MyICON+. Mohon kesediaannya
                    bapak/ ibu untuk menjawab beberapa pertanyaan dalam waktu 3 menit kedepan. Apakah
                    Bapak/ Ibu bersedia?&rdquo;
                  </p>
                  <MyIconRadioGroup
                    name="bersediaSurvei"
                    legend="Kesediaan Mengikuti Survei *"
                    value={answers.bersediaSurvei}
                    disabled={!canEdit}
                    options={[
                      { value: 'Bersedia', label: 'Bersedia', nextHint: 'Survei MyICON+' },
                      { value: 'Tidak bersedia', label: 'Tidak bersedia', nextHint: 'Tanya Jam Lain' },
                      { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                    ]}
                    onChange={(v) => updateAnswer('bersediaSurvei', v)}
                  />
                </div>
              ) : null}

              {currentSection === 'sec_5' ? (
                <MyIconRadioGroup
                  name="bersediaDihubungiLain"
                  legend="“Apakah kami dapat menghubungi Bpk /Ibu di jam yang lain?” *"
                  value={answers.bersediaDihubungiLain}
                  disabled={!canEdit}
                  options={[
                    { value: 'Ya', label: 'Ya', nextHint: 'Waktu Dihubungi' },
                    { value: 'Tidak', label: 'Tidak', nextHint: 'Langsung ke STATUS' },
                    { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                  ]}
                  onChange={(v) => updateAnswer('bersediaDihubungiLain', v)}
                />
              ) : null}

              {currentSection === 'sec_6' ? (
                <div className="space-y-2">
                  <label
                    htmlFor="mv-sec6-waktu"
                    className="block text-xs font-semibold text-text-primary"
                  >
                    Waktu ingin dihubungi kembali (Tanggal &amp; Jam) *
                  </label>
                  <input
                    id="mv-sec6-waktu"
                    type="text"
                    disabled={!canEdit}
                    value={answers.waktuDihubungi ?? ''}
                    onChange={(e) => updateAnswer('waktuDihubungi', e.target.value)}
                    placeholder="Contoh: 29/12/2026 14:00"
                    className="h-9.5 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  />
                  <p className="text-[11px] text-text-secondary">
                    Ketik format <span className="font-mono">DD/MM/YYYY HH:mm</span> atau keterangan jam lain agar otomatis tersinkron ke jadwal Callback.
                  </p>
                </div>
              ) : null}

              {currentSection === 'sec_7' ? (
                <MyIconRadioGroup
                  name="kepuasanMyIcon"
                  legend="Pada data kami, Bapak/Ibu telah menggunakan aplikasi MyICON+ sebagai media pelaporan ICONNET, Apakah saat ini Bapak/Ibu puas terhadap aplikasi MyICON+? *"
                  value={answers.kepuasanMyIcon}
                  disabled={!canEdit}
                  options={[
                    { value: 'Puas', label: 'Puas', nextHint: 'Smartphone & Fitur' },
                    { value: 'Tidak puas', label: 'Tidak puas', nextHint: 'Kendala MyICON+' },
                    { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                  ]}
                  onChange={(v) => updateAnswer('kepuasanMyIcon', v)}
                />
              ) : null}

              {currentSection === 'sec_7b' ? (
                <MyIconRadioGroup
                  name="kendalaMyIconTidakPuas"
                  legend="Apakah Bapak/Ibu pernah mengalami kendala pada saat menggunakan aplikasi MYICON+? *"
                  value={answers.kendalaMyIconTidakPuas}
                  disabled={!canEdit}
                  options={[
                    { value: 'Ya', label: 'Ya', nextHint: 'Detail Kendala' },
                    { value: 'Tidak', label: 'Tidak', nextHint: 'Saran MyICON+' },
                    { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                  ]}
                  onChange={(v) => updateAnswer('kendalaMyIconTidakPuas', v)}
                />
              ) : null}

              {currentSection === 'sec_8' ? (
                <div className="space-y-4">
                  <MyIconRadioGroup
                    name="jenisSmartphone"
                    legend="Jenis smartphone apa yang Bapak/Ibu gunakan untuk mengakases MyICON+? *"
                    value={answers.jenisSmartphone}
                    disabled={!canEdit}
                    options={[
                      { value: 'Android', label: 'Android' },
                      { value: 'IOS', label: 'IOS' },
                      { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                    ]}
                    onChange={(v) => updateAnswer('jenisSmartphone', v)}
                  />

                  {answers.jenisSmartphone !== 'Call terputus' ? (
                    <div className="space-y-2 border-t border-border pt-3">
                      <MyIconRadioGroup
                        name="fiturBermanfaatMyIcon"
                        legend="Fitur apa yang sangat bermaanfaat untuk Bapak/ibu? *"
                        value={answers.fiturBermanfaatMyIcon}
                        disabled={!canEdit}
                        options={MYICON_VOIP_FEATURES.map((feat) => ({
                          value: feat,
                          label: feat,
                        }))}
                        onChange={(v) => updateAnswer('fiturBermanfaatMyIcon', v)}
                      />
                      {answers.fiturBermanfaatMyIcon === 'Yang lain:' ? (
                        <div>
                          <label
                            htmlFor="mv-sec8-fitur-lain"
                            className="mb-1 block text-xs font-medium text-slate-600"
                          >
                            Sebutkan fitur bermanfaat lainnya *
                          </label>
                          <input
                            id="mv-sec8-fitur-lain"
                            type="text"
                            disabled={!canEdit}
                            value={answers.fiturBermanfaatMyIconLainnya ?? ''}
                            onChange={(e) =>
                              updateAnswer('fiturBermanfaatMyIconLainnya', e.target.value)
                            }
                            placeholder="Tuliskan fitur MyICON+ lainnya..."
                            className="h-9 w-full rounded-lg border border-border bg-white px-3 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                          />
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {currentSection === 'sec_9' ? (
                <MyIconRadioGroup
                  name="pernahGunakanVoip"
                  legend="Apakah sudah pernah menggunakan fitur telepon digital atau Call Center pada MyICON+? *"
                  value={answers.pernahGunakanVoip}
                  disabled={!canEdit}
                  options={[
                    { value: 'Ya', label: 'Ya', nextHint: 'Survei VoIP / Call Center' },
                    { value: 'Tidak', label: 'Tidak', nextHint: 'Saran terhadap MyICON+' },
                    { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                  ]}
                  onChange={(v) => updateAnswer('pernahGunakanVoip', v)}
                />
              ) : null}

              {currentSection === 'sec_10' ? (
                <div className="space-y-4">
                  <MyIconRadioGroup
                    name="frekuensiVoip"
                    legend="Seberapa sering Bapak/Ibu menggunakan fitur telepon digital atau Call Center MyICON+? *"
                    value={answers.frekuensiVoip}
                    disabled={!canEdit}
                    options={MYICON_VOIP_FREKUENSI_OPTIONS.map((opt) => ({
                      value: opt,
                      label: opt,
                      ...(opt === 'Call terputus' ? { nextHint: 'Cut Off → STATUS' } : {}),
                    }))}
                    onChange={(v) => updateAnswer('frekuensiVoip', v)}
                  />

                  {answers.frekuensiVoip !== 'Call terputus' ? (
                    <div className="border-t border-border pt-3">
                      <MyIconRadioGroup
                        name="puasKualitasSuaraVoip"
                        legend="Apakah puas dengan kualitas suara saat menggunakan fitur telepon digital atau Call Center pada MyICON+? *"
                        value={answers.puasKualitasSuaraVoip}
                        disabled={!canEdit}
                        options={[
                          { value: 'Ya', label: 'Ya' },
                          { value: 'Tidak', label: 'Tidak' },
                          { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                        ]}
                        onChange={(v) => updateAnswer('puasKualitasSuaraVoip', v)}
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              {currentSection === 'sec_11' ? (
                <MyIconRadioGroup
                  name="voipHematBiaya"
                  legend="Apakah Bapak/Ibu merasa fitur telepon digital atau Call Center lebih hemat biaya dibandingkan dengan layanan telepon seluler? *"
                  value={answers.voipHematBiaya}
                  disabled={!canEdit}
                  options={[
                    { value: 'Ya', label: 'Ya', nextHint: 'Kendala VoIP' },
                    { value: 'Tidak', label: 'Tidak', nextHint: 'Kendala VoIP' },
                    { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                  ]}
                  onChange={(v) => updateAnswer('voipHematBiaya', v)}
                />
              ) : null}

              {currentSection === 'sec_12' ? (
                <MyIconRadioGroup
                  name="kendalaVoip"
                  legend="Apakah Bapak/Ibu pernah mengalami kendala pada fitur telepon digital atau Call Center pada aplikasi MyICON+? *"
                  value={answers.kendalaVoip}
                  disabled={!canEdit}
                  options={[
                    { value: 'Ya', label: 'Ya', nextHint: 'Detail kendala VoIP' },
                    { value: 'Tidak', label: 'Tidak', nextHint: 'Saran VoIP' },
                    { value: 'Call terputus', label: 'Call terputus', nextHint: 'Cut Off → STATUS' },
                  ]}
                  onChange={(v) => updateAnswer('kendalaVoip', v)}
                />
              ) : null}

              {currentSection === 'sec_12a' ? (
                <div>
                  <label
                    htmlFor="mv-sec12a-detail"
                    className="mb-1 block text-xs font-semibold text-text-primary"
                  >
                    Mohon informasikan kendala yang pernah dialami *
                  </label>
                  <textarea
                    id="mv-sec12a-detail"
                    rows={3}
                    disabled={!canEdit}
                    value={answers.detailKendala ?? ''}
                    onChange={(e) => updateAnswer('detailKendala', e.target.value)}
                    placeholder="Tuliskan detail kendala MyICON+ / VoIP yang dialami pelanggan..."
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  />
                </div>
              ) : null}

              {currentSection === 'sec_12b' ? (
                <div>
                  <label
                    htmlFor="mv-sec12b-saran-voip"
                    className="mb-1 block text-xs font-semibold text-text-primary"
                  >
                    Silakan Bapak/Ibu dapat memberikan saran agar fitur telepon digital atau Call Center dapat memenuhi harapan Bapak/Ibu *
                  </label>
                  <textarea
                    id="mv-sec12b-saran-voip"
                    rows={3}
                    disabled={!canEdit}
                    value={answers.saranVoip ?? ''}
                    onChange={(e) => updateAnswer('saranVoip', e.target.value)}
                    placeholder='Tuliskan saran VoIP atau ketik "Tidak ada"...'
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  />
                </div>
              ) : null}

              {currentSection === 'sec_13' ? (
                <div>
                  <label
                    htmlFor="mv-sec13-saran-myicon"
                    className="mb-1 block text-xs font-semibold text-text-primary"
                  >
                    Silakan Bapak/Ibu dapat memberikan saran agar aplikasi MyICON+ dapat memenuhi harapan dari Bapak/Ibu *
                  </label>
                  <textarea
                    id="mv-sec13-saran-myicon"
                    rows={3}
                    disabled={!canEdit}
                    value={answers.saranMyIcon ?? ''}
                    onChange={(e) => updateAnswer('saranMyIcon', e.target.value)}
                    placeholder='Tuliskan saran aplikasi MyICON+ atau ketik "Tidak ada"...'
                    className="w-full rounded-lg border border-border bg-white px-3 py-2 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                  />
                </div>
              ) : null}

              {currentSection === 'sec_13b' ? (
                <div className="space-y-3">
                  <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs leading-relaxed text-emerald-950">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
                    <div>
                      <p className="font-bold text-emerald-800">Naskah Closing</p>
                      <p className="mt-1">
                        &ldquo;Apabila memerlukan informasi dan layanan ICONNET lainnya dapat
                        menghubungi Contact Center kami yang tersedia 24 jam di 150678. Terima kasih
                        atas kesediaannya waktunya, selamat beraktivitas kembali Bapak/Ibu{' '}
                        <strong>{displayPelanggan}</strong>.&rdquo;
                      </p>
                    </div>
                  </div>
                  <p className="text-[11px] text-text-secondary">
                    Klik <strong>Lanjut</strong> untuk mengisi <strong>STATUS</strong> dan{' '}
                    <strong>KETERANGAN</strong>.
                  </p>
                </div>
              ) : null}

              {currentSection === 'sec_14' ? (
                <div className="space-y-4">
                  {isAnyMyIconCallDisconnectedMidway(answers) ? (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                      Mode <strong>Cut Off / Call Terputus</strong> — Status antrean otomatis masuk{' '}
                      <strong>Callback</strong>.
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
                        className="h-9.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
                      >
                        {MYICON_VOIP_DISCONNECTED_OUTCOMES.map((val) => (
                          <option key={val} value={val}>
                            {CX_CALL_OUTCOME_LABELS[val]}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}

                  <MyIconRadioGroup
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

              {currentSection === 'sec_15' ? (
                <div className="space-y-4">
                  <div>
                    <label
                      htmlFor="mv-sec15-keterangan"
                      className="mb-1 block text-xs font-semibold text-text-primary"
                    >
                      Masukkan keterangan tambahan *
                    </label>
                    <textarea
                      id="mv-sec15-keterangan"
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
                      Apakah memerlukan tindak lanjut Advance Solver? *
                    </legend>
                    <div className="space-y-1.5">
                      {MYICON_VOIP_ADVANCE_SOLVER_OPTIONS.map((opt) => {
                        const checked = (answers.tindakLanjutAdvanceSolver ?? []).includes(opt);
                        return (
                          <button
                            key={opt}
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            disabled={!canEdit}
                            onClick={() => toggleAdvanceSolverOption(opt)}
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

                  <CxBucketStatusFields
                    callStatusId={callStatusId}
                    callbackId={callbackId}
                    callStatus={callStatus}
                    onCallStatusChange={setCallStatus}
                    callbackAt={callbackAt}
                    onCallbackAtChange={setCallbackAt}
                    disabled={!canEdit}
                  />
                </div>
              ) : null}

              {midCallDisconnected ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
                  Opsi <strong>Call terputus</strong> dipilih — klik <strong>Lanjut</strong> untuk masuk ke{' '}
                  <strong>STATUS → KETERANGAN (Callback)</strong>.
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

          {/* Footer */}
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
                  key="wizard-next-btn"
                  type="button"
                  onClick={handleNext}
                  className="inline-flex min-h-9.5 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <span>Lanjut</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : canEdit ? (
                <button
                  key="wizard-save-btn"
                  type="button"
                  disabled={saving}
                  onClick={() => void submitForm()}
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
                      : survey
                        ? 'Simpan Perubahan'
                        : 'Simpan Form Rating'}
                  </span>
                </button>
              ) : null}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

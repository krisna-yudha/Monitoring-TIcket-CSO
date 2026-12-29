import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  BookmarkCheck,
  Check,
  Copy,
  FileSpreadsheet,
  FileText,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { useOptionalAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type {
  CxAgentStatus,
  CxBatchRecord,
  CxMyIconContactedMetricSource,
  CxShiftReportData,
  CxShiftReportScope,
  CxShiftReportTemplateConfig,
} from '../../types/spreadsheet';
import { buildCxBatchLabelMap, downloadBlobFile, formatCxUploadDateLabel } from '../../utils/cxLabels';
import {
  CX_SHIFT_NOTE_PRESETS,
  buildCxShiftReportText,
  buildShiftReportExportPayload,
  createInitialOverridesFromReport,
  formatIndoNumber,
  getTodayWibDateKey,
  type CxShiftReportFormOverrides,
} from '../../utils/cxShiftReportTemplate';

interface CxOffDutyReportModalProps {
  open: boolean;
  onClose: () => void;
  triggeredByOffDuty?: boolean;
  initialBatchId?: string;
  initialReportDate?: string;
}

export function CxOffDutyReportModal({
  open,
  onClose,
  triggeredByOffDuty = false,
  initialBatchId = '',
  initialReportDate,
}: CxOffDutyReportModalProps) {
  const auth = useOptionalAuth();
  const user = auth?.user ?? null;
  const { showToast } = useToast();

  const reportDateId = useId();
  const trendDaysId = useId();
  const scopeSelectId = useId();
  const batchSelectId = useId();
  const teamLabelId = useId();
  const officerCountId = useId();
  const metricSourceId = useId();

  const canManageDefaultTemplate = user?.role === 'admin' || user?.role === 'team_leader';

  const [reportDate, setReportDate] = useState(
    () => initialReportDate || getTodayWibDateKey(),
  );
  const [trendDays, setTrendDays] = useState<number>(7);
  const [scope, setScope] = useState<CxShiftReportScope>('team');
  const [selectedAgentId, setSelectedAgentId] = useState<string>('');
  const [batchId, setBatchId] = useState(initialBatchId);

  const [batches, setBatches] = useState<CxBatchRecord[]>([]);
  const [agents, setAgents] = useState<CxAgentStatus[]>([]);
  const [report, setReport] = useState<CxShiftReportData | null>(null);
  const [overrides, setOverrides] = useState<CxShiftReportFormOverrides | null>(null);
  const [manualText, setManualText] = useState<string | null>(null);
  const [showVoipDailyEditor, setShowVoipDailyEditor] = useState(false);

  const [loading, setLoading] = useState(false);
  const [savingDefault, setSavingDefault] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) {
      setReport(null);
      setOverrides(null);
      setManualText(null);
      setCopied(false);
      setShowVoipDailyEditor(false);
      return;
    }
    setReportDate(initialReportDate || getTodayWibDateKey());
    setBatchId(initialBatchId);
    setManualText(null);
    setCopied(false);
    setShowVoipDailyEditor(false);
  }, [open, initialBatchId, initialReportDate]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const loadLists = async () => {
      try {
        const [bRes, aRes] = await Promise.all([
          apiClient.cxListBatches(),
          apiClient.cxGetAgents(),
        ]);
        if (!active) return;
        setBatches(bRes.batches);
        setAgents(aRes.agents);
      } catch {
        // Supplemental dropdowns are optional
      }
    };
    void loadLists();
    return () => {
      active = false;
    };
  }, [open]);

  const resolvedTargetAgentId =
    scope === 'agent'
      ? canManageDefaultTemplate
        ? selectedAgentId || agents[0]?.id || undefined
        : user?.id
      : undefined;

  const fetchReport = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const res = await apiClient.cxGetShiftReport({
        reportDate,
        trendDays,
        scope,
        agentId: resolvedTargetAgentId,
        batchId: batchId || undefined,
      });
      setReport(res.report);
      setOverrides((prev) => {
        if (!prev) {
          setTrendDays(res.report.templateConfig.trendDays || 7);
          return createInitialOverridesFromReport(res.report);
        }
        return {
          ...prev,
          officerCount: res.report.officerCount,
        };
      });
      setManualText(null);
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal memuat data laporan Off-Duty.';
      showToast({ title: 'Gagal memuat laporan', description: msg, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [
    open,
    reportDate,
    trendDays,
    scope,
    resolvedTargetAgentId,
    batchId,
    showToast,
  ]);

  useEffect(() => {
    if (open) {
      void fetchReport();
    }
  }, [open, fetchReport]);

  const generatedText = useMemo(() => {
    if (!report || !overrides) return '';
    return buildCxShiftReportText(report, overrides);
  }, [report, overrides]);

  const effectiveText = manualText !== null ? manualText : generatedText;
  const batchLabelMap = useMemo(() => buildCxBatchLabelMap(batches), [batches]);

  const updateOverrides = (
    updater: (prev: CxShiftReportFormOverrides) => CxShiftReportFormOverrides,
  ) => {
    setOverrides((prev) => (prev ? updater(prev) : prev));
    setManualText(null);
  };

  const handleScopeChange = (nextVal: string) => {
    if (nextVal === 'team') {
      setScope('team');
      setSelectedAgentId('');
    } else if (nextVal === 'self') {
      setScope('agent');
      setSelectedAgentId(user?.id ?? '');
    } else {
      setScope('agent');
      setSelectedAgentId(nextVal);
    }
  };

  const handleCopyText = async () => {
    if (!effectiveText) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(effectiveText);
      }
      setCopied(true);
      showToast({
        title: 'Laporan disalin ke clipboard',
        description: 'Siap ditempel ke WhatsApp atau email laporan shift.',
        tone: 'success',
      });
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast({
        title: 'Salin gagal',
        description: 'Pilih dan salin manual dari kotak teks di kanan.',
        tone: 'warning',
      });
    }
  };

  const handleDownloadTxt = () => {
    if (!effectiveText || !report) return;
    const blob = new Blob([effectiveText], { type: 'text/plain;charset=utf-8' });
    downloadBlobFile(blob, `laporan-off-duty-cx-${report.reportDate}.txt`);
    showToast({ title: 'File .txt diunduh', tone: 'success' });
  };

  const handleDownloadXlsx = async () => {
    if (!report || !overrides) return;
    setExportingXlsx(true);
    try {
      const payload = buildShiftReportExportPayload(report, overrides, effectiveText);
      const blob = await apiClient.cxExportShiftReport(payload);
      downloadBlobFile(blob, `laporan-off-duty-cx-${report.reportDate}.xlsx`);
      showToast({ title: 'Export .xlsx laporan selesai', tone: 'success' });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal mengekspor Excel laporan.';
      showToast({ title: 'Export gagal', description: msg, tone: 'error' });
    } finally {
      setExportingXlsx(false);
    }
  };

  const handleSaveAsDefaultTemplate = async () => {
    if (!canManageDefaultTemplate || !overrides) return;
    setSavingDefault(true);
    try {
      const nextCfg: CxShiftReportTemplateConfig = {
        teamLabel: overrides.teamLabel.trim() || 'Tim Customer Experience CC ICONNET',
        includeExistingSurvey: overrides.includeExistingSurvey,
        includeVoipSurvey: overrides.includeVoipSurvey,
        includeMyIconLinkage: overrides.includeMyIconLinkage,
        includeMyIconSatisfaction: overrides.includeMyIconSatisfaction,
        includeVoipDailySatisfaction: overrides.includeVoipDailySatisfaction,
        includeNotes: overrides.includeNotes,
        trendDays,
        myIconContactedSource: overrides.myIconContactedSource,
        voipSinceDateLabel: overrides.voipSinceDateLabel.trim() || '13 November 2024',
        voipCumulativeSuccess: overrides.voipCumulativeSuccess,
        voipCumulativeTotal: overrides.voipCumulativeTotal,
        defaultNotes: overrides.notes.map((n) => n.trim()).filter(Boolean),
      };
      await apiClient.cxUpdateReportTemplate(nextCfg);
      showToast({
        title: 'Template default tim disimpan',
        description: 'Semua Agent CX akan langsung memakai susunan ini saat Off-Duty.',
        tone: 'success',
      });
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan pengaturan template.';
      showToast({ title: 'Gagal menyimpan', description: msg, tone: 'error' });
    } finally {
      setSavingDefault(false);
    }
  };

  if (!open) return null;

  const scopeValue =
    scope === 'team' ? 'team' : canManageDefaultTemplate ? selectedAgentId || 'self' : 'self';

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-4 backdrop-blur-[1px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cx-offduty-report-title"
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-slate-50/80 px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4.5 w-4.5 shrink-0 text-primary" aria-hidden="true" />
              <h2
                id="cx-offduty-report-title"
                className="text-sm font-bold text-text-primary sm:text-base"
              >
                Template Export Laporan Off-Duty CX
              </h2>
              {triggeredByOffDuty ? (
                <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900">
                  End Shift • Siap Laporan
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-text-secondary">
              {triggeredByOffDuty
                ? 'Shift Anda telah diakhiri. Sesuaikan komponen atau catatan, lalu salin teks atau unduh laporan.'
                : 'Laporan fleksibel otomatis dari data hasil call On-Duty, survei MyICON+, dan log shift CSO.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup template laporan"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white text-text-secondary hover:bg-slate-100 hover:text-text-primary"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 sm:p-5 lg:grid-cols-12">
          {/* Left Controls */}
          <div className="space-y-3.5 lg:col-span-5">
            {/* Period & Scope */}
            <div className="rounded-xl border border-border bg-background/60 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-text-primary">1. Periode &amp; Cakupan Data</p>
                <button
                  type="button"
                  onClick={() => void fetchReport()}
                  disabled={loading}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Muat Ulang</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor={reportDateId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                    Tanggal Laporan
                  </label>
                  <input
                    id={reportDateId}
                    type="date"
                    value={reportDate}
                    onChange={(e) => setReportDate(e.target.value)}
                    className="h-8.5 w-full rounded-lg border border-border bg-white px-2 text-xs text-text-primary"
                  />
                </div>
                <div>
                  <label htmlFor={trendDaysId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                    Rentang Tren Harian
                  </label>
                  <select
                    id={trendDaysId}
                    value={trendDays}
                    onChange={(e) => setTrendDays(Number(e.target.value))}
                    className="h-8.5 w-full rounded-lg border border-border bg-white px-2 text-xs text-text-primary"
                  >
                    <option value={1}>1 Hari (Hari Ini)</option>
                    <option value={3}>3 Hari Terakhir</option>
                    <option value={7}>7 Hari Terakhir</option>
                    <option value={14}>14 Hari Terakhir</option>
                    <option value={30}>30 Hari Terakhir</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor={scopeSelectId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                    Cakupan Laporan
                  </label>
                  <select
                    id={scopeSelectId}
                    value={scopeValue}
                    onChange={(e) => handleScopeChange(e.target.value)}
                    className="h-8.5 w-full rounded-lg border border-border bg-white px-2 text-xs text-text-primary"
                  >
                    <option value="team">Tim CX (Gabungan)</option>
                    {user?.role === 'agent' ? (
                      <option value="self">Pribadi ({user.name})</option>
                    ) : null}
                    {canManageDefaultTemplate
                      ? agents.map((a) => (
                          <option key={a.id} value={a.id}>
                            Agent: {a.name}
                          </option>
                        ))
                      : null}
                  </select>
                </div>
                <div>
                  <label htmlFor={batchSelectId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                    Filter Upload Batch
                  </label>
                  <select
                    id={batchSelectId}
                    value={batchId}
                    onChange={(e) => setBatchId(e.target.value)}
                    className="h-8.5 w-full rounded-lg border border-border bg-white px-2 text-xs text-text-primary"
                  >
                    <option value="">Semua Batch ({batches.length})</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {batchLabelMap.get(b.id) ?? formatCxUploadDateLabel(b.createdAt)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {overrides ? (
              <>
                {/* Modular Section Toggles */}
                <div className="rounded-xl border border-border bg-background/60 p-3 space-y-2">
                  <p className="text-xs font-bold text-text-primary">2. Bagian yang Disertakan</p>
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {(
                      [
                        {
                          key: 'includeExistingSurvey',
                          label: 'Survei Existing (Akt/Ggn)',
                        },
                        {
                          key: 'includeMyIconLinkage',
                          label: 'Panduan Hubungkan MyICON+',
                        },
                        {
                          key: 'includeMyIconSatisfaction',
                          label: 'Kepuasan Aplikasi MyICON+',
                        },
                        {
                          key: 'includeVoipSurvey',
                          label: 'Ringkasan Survei VoIP',
                        },
                        {
                          key: 'includeVoipDailySatisfaction',
                          label: 'Tren Puas/Tdk Puas VoIP',
                        },
                        {
                          key: 'includeNotes',
                          label: 'Catatan (Note) & CSO',
                        },
                      ] as const
                    ).map((opt) => (
                      <label
                        key={opt.key}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-2.5 py-1.5 text-[11px] font-medium text-text-primary hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={overrides[opt.key]}
                          onChange={(e) =>
                            updateOverrides((prev) => ({
                              ...prev,
                              [opt.key]: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 rounded border-slate-300 text-primary"
                        />
                        <span className="truncate">{opt.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                {/* Team / Metric Source / CSO */}
                <div className="rounded-xl border border-border bg-background/60 p-3 space-y-2.5">
                  <p className="text-xs font-bold text-text-primary">3. Penyesuaian Data &amp; Tim</p>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label htmlFor={teamLabelId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                        Nama Tim
                      </label>
                      <input
                        id={teamLabelId}
                        type="text"
                        value={overrides.teamLabel}
                        onChange={(e) =>
                          updateOverrides((prev) => ({ ...prev, teamLabel: e.target.value }))
                        }
                        className="h-8.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary"
                      />
                    </div>
                    <div>
                      <label htmlFor={officerCountId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                        Jumlah CSO
                      </label>
                      <input
                        id={officerCountId}
                        type="number"
                        min={0}
                        value={overrides.officerCount}
                        onChange={(e) =>
                          updateOverrides((prev) => ({
                            ...prev,
                            officerCount: Math.max(0, Math.round(Number(e.target.value) || 0)),
                          }))
                        }
                        className="h-8.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary tabular-nums"
                      />
                    </div>
                  </div>

                  {report && report.officerNames.length > 0 ? (
                    <p className="text-[11px] text-text-secondary">
                      CSO terdeteksi: <strong className="text-text-primary">{report.officerNames.join(', ')}</strong>
                    </p>
                  ) : null}

                  {overrides.includeMyIconSatisfaction ? (
                    <div>
                      <label htmlFor={metricSourceId} className="mb-1 block text-[11px] font-medium text-text-secondary">
                        Sumber Baris &ldquo;Aplikasi MyICON+ Telah Dihubungi&rdquo;
                      </label>
                      <select
                        id={metricSourceId}
                        value={overrides.myIconContactedSource}
                        onChange={(e) =>
                          updateOverrides((prev) => ({
                            ...prev,
                            myIconContactedSource: e.target.value as CxMyIconContactedMetricSource,
                          }))
                        }
                        className="h-8.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary"
                      >
                        <option value="connected_calls">
                          Semua Call Terhubung (Sesuai Grafik Dashboard)
                        </option>
                        <option value="myicon_users">
                          Khusus Pengguna MyICON+ di Form (Sudah Pakai / Berhasil Hubung)
                        </option>
                      </select>
                    </div>
                  ) : null}
                </div>

                {/* VoIP Optional Flexible Inputs */}
                {overrides.includeVoipSurvey || overrides.includeVoipDailySatisfaction ? (
                  <div className="rounded-xl border border-border bg-background/60 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-text-primary">4. Data VoIP (Opsional)</p>
                      {overrides.includeVoipDailySatisfaction && report ? (
                        <button
                          type="button"
                          onClick={() => setShowVoipDailyEditor((v) => !v)}
                          className="text-[11px] font-semibold text-primary hover:underline"
                        >
                          {showVoipDailyEditor ? 'Tutup VoIP Harian' : 'Edit VoIP Harian'}
                        </button>
                      ) : null}
                    </div>

                    {overrides.includeVoipSurvey ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[11px] text-text-secondary">
                            VoIP Success Hari Ini
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={overrides.voipDailySuccess}
                            onChange={(e) =>
                              updateOverrides((prev) => ({
                                ...prev,
                                voipDailySuccess: Math.max(0, Math.round(Number(e.target.value) || 0)),
                              }))
                            }
                            className="h-8 w-full rounded-lg border border-border bg-white px-2 text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-secondary">
                            VoIP Respondensi Hari Ini
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={overrides.voipDailyTotal}
                            onChange={(e) =>
                              updateOverrides((prev) => ({
                                ...prev,
                                voipDailyTotal: Math.max(0, Math.round(Number(e.target.value) || 0)),
                              }))
                            }
                            className="h-8 w-full rounded-lg border border-border bg-white px-2 text-xs tabular-nums"
                          />
                        </div>
                        <div className="col-span-2">
                          <label className="mb-1 block text-[11px] text-text-secondary">
                            Akumulasi VoIP Sejak Tanggal
                          </label>
                          <input
                            type="text"
                            value={overrides.voipSinceDateLabel}
                            onChange={(e) =>
                              updateOverrides((prev) => ({
                                ...prev,
                                voipSinceDateLabel: e.target.value,
                              }))
                            }
                            className="h-8 w-full rounded-lg border border-border bg-white px-2 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-secondary">
                            Total Success Akumulasi
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={overrides.voipCumulativeSuccess}
                            onChange={(e) =>
                              updateOverrides((prev) => ({
                                ...prev,
                                voipCumulativeSuccess: Math.max(
                                  0,
                                  Math.round(Number(e.target.value) || 0),
                                ),
                              }))
                            }
                            className="h-8 w-full rounded-lg border border-border bg-white px-2 text-xs tabular-nums"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-text-secondary">
                            Total Respondensi Akumulasi
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={overrides.voipCumulativeTotal}
                            onChange={(e) =>
                              updateOverrides((prev) => ({
                                ...prev,
                                voipCumulativeTotal: Math.max(
                                  0,
                                  Math.round(Number(e.target.value) || 0),
                                ),
                              }))
                            }
                            className="h-8 w-full rounded-lg border border-border bg-white px-2 text-xs tabular-nums"
                          />
                        </div>
                      </div>
                    ) : null}

                    {showVoipDailyEditor && overrides.includeVoipDailySatisfaction && report ? (
                      <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-border bg-white p-2">
                        {report.dailyPoints.map((pt) => {
                          const entry = overrides.voipDailyOverrides[pt.dateKey] ?? {
                            satisfied: 0,
                            unsatisfied: 0,
                          };
                          return (
                            <div
                              key={pt.dateKey}
                              className="grid grid-cols-3 items-center gap-2 text-[11px]"
                            >
                              <span className="font-mono text-text-secondary">{pt.label}</span>
                              <input
                                type="number"
                                min={0}
                                aria-label={`VoIP Puas ${pt.label}`}
                                value={entry.satisfied}
                                onChange={(e) => {
                                  const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                                  updateOverrides((prev) => ({
                                    ...prev,
                                    voipDailyOverrides: {
                                      ...prev.voipDailyOverrides,
                                      [pt.dateKey]: { ...entry, satisfied: val },
                                    },
                                  }));
                                }}
                                placeholder="Puas"
                                className="h-7 rounded border border-border px-1.5 text-xs tabular-nums"
                              />
                              <input
                                type="number"
                                min={0}
                                aria-label={`VoIP Tidak Puas ${pt.label}`}
                                value={entry.unsatisfied}
                                onChange={(e) => {
                                  const val = Math.max(0, Math.round(Number(e.target.value) || 0));
                                  updateOverrides((prev) => ({
                                    ...prev,
                                    voipDailyOverrides: {
                                      ...prev.voipDailyOverrides,
                                      [pt.dateKey]: { ...entry, unsatisfied: val },
                                    },
                                  }));
                                }}
                                placeholder="Tdk Puas"
                                className="h-7 rounded border border-border px-1.5 text-xs tabular-nums"
                              />
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {/* Flexible Notes */}
                {overrides.includeNotes ? (
                  <div className="rounded-xl border border-border bg-background/60 p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-text-primary">5. Catatan (Note) Tambahan</p>
                      <button
                        type="button"
                        onClick={() =>
                          updateOverrides((prev) => ({
                            ...prev,
                            notes: [...prev.notes, ''],
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-white px-2 py-0.5 text-[11px] font-semibold text-primary hover:bg-slate-50"
                      >
                        <Plus className="h-3 w-3" aria-hidden="true" />
                        <span>Tambah Note</span>
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {CX_SHIFT_NOTE_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            updateOverrides((prev) =>
                              prev.notes.includes(preset)
                                ? prev
                                : { ...prev, notes: [...prev.notes, preset] },
                            )
                          }
                          className="rounded-full border border-border bg-white px-2 py-0.5 text-[10px] font-medium text-text-secondary hover:border-primary/40 hover:text-primary"
                        >
                          + {preset}
                        </button>
                      ))}
                    </div>

                    {overrides.notes.map((note, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={note}
                          onChange={(e) =>
                            updateOverrides((prev) => ({
                              ...prev,
                              notes: prev.notes.map((n, i) => (i === idx ? e.target.value : n)),
                            }))
                          }
                          placeholder="Tulis catatan shift..."
                          aria-label={`Catatan ke-${idx + 1}`}
                          className="h-8 flex-1 rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateOverrides((prev) => ({
                              ...prev,
                              notes: prev.notes.filter((_, i) => i !== idx),
                            }))
                          }
                          aria-label={`Hapus catatan ke-${idx + 1}`}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-white text-text-secondary hover:border-danger hover:text-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                {canManageDefaultTemplate ? (
                  <button
                    type="button"
                    onClick={() => void handleSaveAsDefaultTemplate()}
                    disabled={savingDefault}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-primary/30 bg-primary/5 px-3 text-xs font-semibold text-primary transition-colors hover:bg-primary/10 disabled:opacity-60"
                  >
                    <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {savingDefault ? 'Menyimpan…' : 'Simpan Pengaturan Sebagai Default Tim'}
                    </span>
                  </button>
                ) : null}
              </>
            ) : null}
          </div>

          {/* Right Live Preview & Text Editor */}
          <div className="flex flex-col space-y-2.5 lg:col-span-7">
            {report ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-slate-50 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 tabular-nums">
                  <span className="font-semibold text-text-primary">
                    {report.reportDateLabel}
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-indigo-700 ring-1 ring-indigo-100">
                    Aktivasi: {formatIndoNumber(report.existingSurvey.aktivasiSuccess)}/
                    {formatIndoNumber(report.existingSurvey.aktivasiRespondensi)}
                  </span>
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-100">
                    Gangguan: {formatIndoNumber(report.existingSurvey.gangguanSuccess)}/
                    {formatIndoNumber(report.existingSurvey.gangguanRespondensi)}
                  </span>
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200">
                    Total: {formatIndoNumber(report.existingSurvey.totalSuccess)}/
                    {formatIndoNumber(report.existingSurvey.totalRespondensi)}
                  </span>
                </div>

                {manualText !== null ? (
                  <button
                    type="button"
                    onClick={() => setManualText(null)}
                    className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    <span>Reset ke Data Otomatis</span>
                  </button>
                ) : (
                  <span className="text-[11px] text-text-secondary">Siap disalin / diedit</span>
                )}
              </div>
            ) : null}

            <textarea
              aria-label="Pratinjau teks laporan Off-Duty"
              value={loading && !report ? 'Memuat data laporan Off-Duty…' : effectiveText}
              onChange={(e) => setManualText(e.target.value)}
              rows={20}
              className="min-h-80 w-full flex-1 resize-y rounded-xl border border-border bg-white p-3.5 font-mono text-xs leading-relaxed text-text-primary focus:border-primary focus:outline-hidden"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border bg-slate-50/80 px-4 py-3 sm:px-5">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg border border-border bg-white px-3.5 text-xs font-medium text-text-secondary hover:bg-slate-50 hover:text-text-primary"
          >
            Tutup
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyText()}
              disabled={!effectiveText || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-primary/30 bg-primary/5 px-3.5 text-xs font-semibold text-primary hover:bg-primary/10 disabled:opacity-50"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? 'Tersalin!' : 'Salin Teks'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadTxt}
              disabled={!effectiveText || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3.5 text-xs font-semibold text-text-primary hover:bg-slate-50 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5 text-slate-600" aria-hidden="true" />
              <span>Download .txt</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownloadXlsx()}
              disabled={!report || !overrides || exportingXlsx || loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{exportingXlsx ? 'Mengekspor…' : 'Export .xlsx'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

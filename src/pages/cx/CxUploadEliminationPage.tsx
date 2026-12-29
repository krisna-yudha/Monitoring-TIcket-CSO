import { useCallback, useEffect, useId, useMemo, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BookmarkPlus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FileSpreadsheet,
  Filter,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { CxUploadSamplingPreview } from '../../components/cx/CxUploadSamplingPreview';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import {
  apiClient,
  ApiClientError,
  type CxUploadPreviewResponse,
} from '../../services/api/apiClient';
import type {
  CxBatchRecord,
  CxColumnMapping,
  CxEliminationConfig,
  CxEliminationFilterRule,
  CxEliminationOperator,
  CxEliminationPreset,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import {
  CX_ELIMINATION_OPERATORS,
  buildCxBatchLabelMap,
  formatCxUploadDateLabel,
  isEncryptedIcrmValue,
  isExpiredJakartaCalendarDay,
} from '../../utils/cxLabels';
import { formatNumber } from '../../utils/formatters';

const EMPTY_ELIMINATION_CONFIG: CxEliminationConfig = {
  dedupeByKeys: [],
  requiredNonEmptyKeys: [],
  filterMode: 'eliminate_matching',
  filterRules: [],
};

const QUICK_COLUMN_MATCHER =
  /^(sumber data|no tiket.*|id pelanggan.*|nama customer|no telepon|kategori|status sumber|tanggal|idtiket|idpermohonan|tipemutasi|status|teleponhp)$/i;

function CompactColumnPicker({
  label,
  columns,
  selectedKeys,
  onToggle,
}: {
  label: string;
  columns: SpreadsheetColumn[];
  selectedKeys: string[];
  onToggle: (colKey: string) => void;
}) {
  const quickCols = useMemo(() => {
    const matched = columns.filter((c) => QUICK_COLUMN_MATCHER.test(c.label.trim()));
    return matched.length > 0 ? matched : columns.slice(0, 8);
  }, [columns]);

  const remainingCols = useMemo(
    () =>
      columns.filter(
        (c) => !quickCols.some((q) => q.key === c.key) && !selectedKeys.includes(c.key),
      ),
    [columns, quickCols, selectedKeys],
  );

  const extraSelectedCols = useMemo(
    () =>
      selectedKeys
        .filter((k) => !quickCols.some((q) => q.key === k))
        .map((k) => columns.find((c) => c.key === k))
        .filter((c): c is SpreadsheetColumn => Boolean(c)),
    [selectedKeys, quickCols, columns],
  );

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">{label}</p>
        {remainingCols.length > 0 ? (
          <select
            aria-label={`Tambah kolom untuk ${label}`}
            value=""
            onChange={(e) => {
              if (e.target.value) onToggle(e.target.value);
            }}
            className="h-7 max-w-52 rounded-md border border-border bg-white px-2 text-[11px] text-text-secondary"
          >
            <option value="">+ Kolom lain ({remainingCols.length})…</option>
            {remainingCols.map((c) => (
              <option key={c.key} value={c.key}>
                {c.label}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {[...quickCols, ...extraSelectedCols].map((col) => {
          const active = selectedKeys.includes(col.key);
          return (
            <button
              key={col.key}
              type="button"
              onClick={() => onToggle(col.key)}
              className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                active
                  ? 'border-primary bg-primary/10 text-blue-700'
                  : 'border-border bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {col.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function CxUploadEliminationPage({ basePath = '' }: { basePath?: string }) {
  const { user } = useAuth();
  const { showToast } = useToast();

  const fileInput1Id = useId();
  const fileInput2Id = useId();
  const batchNameId = useId();
  const sheetSelectId = useId();
  const presetNameId = useId();

  const [fileSlot1, setFileSlot1] = useState<File | null>(null);
  const [fileSlot2, setFileSlot2] = useState<File | null>(null);
  const [sheetSelections, setSheetSelections] = useState<string[]>([]);
  const [preview, setPreview] = useState<CxUploadPreviewResponse | null>(null);
  const [batchName, setBatchName] = useState('');
  const [columnMapping, setColumnMapping] = useState<CxColumnMapping>({});
  const [showMappingEditor, setShowMappingEditor] = useState(false);
  const [showRulesPanel, setShowRulesPanel] = useState(false);
  const [eliminationConfig, setEliminationConfig] =
    useState<CxEliminationConfig>(EMPTY_ELIMINATION_CONFIG);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [presets, setPresets] = useState<CxEliminationPreset[]>([]);
  const [presetNameDraft, setPresetNameDraft] = useState('');
  const [savingPreset, setSavingPreset] = useState(false);

  const [batches, setBatches] = useState<CxBatchRecord[]>([]);
  const [selectedBatchId, setSelectedBatchId] = useState('');
  const [selectedBatchUniqueValues, setSelectedBatchUniqueValues] = useState<
    Record<string, string[]>
  >({});
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [reapplying, setReapplying] = useState(false);
  const [deleteBatchTarget, setDeleteBatchTarget] = useState<CxBatchRecord | null>(null);

  const [inspectScope, setInspectScope] = useState<'eligible' | 'eliminated' | 'all'>('eligible');
  const [inspectSearch, setInspectSearch] = useState('');
  const [inspectPage, setInspectPage] = useState(1);
  const [showAllColumns, setShowAllColumns] = useState(false);
  const [tickets, setTickets] = useState<CxTicketRecord[]>([]);
  const [totalTickets, setTotalTickets] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingTickets, setLoadingTickets] = useState(false);

  const selectedFiles = [fileSlot1, fileSlot2].filter((f): f is File => Boolean(f));
  const activeBatch = batches.find((b) => b.id === selectedBatchId) ?? null;
  const activeColumns: SpreadsheetColumn[] = preview?.columns ?? activeBatch?.columns ?? [];
  const activeUniqueValues = preview?.uniqueValues ?? selectedBatchUniqueValues;

  const loadBatchesAndPresets = useCallback(async () => {
    setLoadingBatches(true);
    try {
      const [batchesRes, presetsRes] = await Promise.all([
        apiClient.cxListBatches(),
        apiClient.cxListPresets(),
      ]);
      setBatches(batchesRes.batches);
      setPresets(presetsRes.presets);
      setSelectedBatchId((prev) => {
        if (prev && batchesRes.batches.some((b) => b.id === prev)) return prev;
        return batchesRes.batches[0]?.id ?? '';
      });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memuat batch upload.';
      showToast({ title: 'Error', description: msg, tone: 'error' });
    } finally {
      setLoadingBatches(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadBatchesAndPresets();
  }, [loadBatchesAndPresets]);

  useEffect(() => {
    if (!selectedBatchId) {
      setSelectedBatchUniqueValues({});
      return;
    }
    let cancelled = false;
    apiClient
      .cxGetBatch(selectedBatchId)
      .then((res) => {
        if (cancelled) return;
        setSelectedBatchUniqueValues(res.uniqueValues);
        if (!preview) {
          setColumnMapping(res.batch.columnMapping);
          setEliminationConfig(res.batch.eliminationConfig);
        }
      })
      .catch(() => {
        // ignore transient error
      });
    return () => {
      cancelled = true;
    };
  }, [selectedBatchId, preview]);

  const loadBatchTickets = useCallback(async () => {
    if (!selectedBatchId) {
      setTickets([]);
      setTotalTickets(0);
      setTotalPages(1);
      return;
    }
    setLoadingTickets(true);
    try {
      const res = await apiClient.cxQueryTickets({
        batchId: selectedBatchId,
        scope: inspectScope,
        q: inspectSearch || undefined,
        page: inspectPage,
        pageSize: 15,
      });
      setTickets(res.items);
      setTotalTickets(res.totalItems);
      setTotalPages(res.totalPages);
    } catch {
      // keep previous rows
    } finally {
      setLoadingTickets(false);
    }
  }, [selectedBatchId, inspectScope, inspectSearch, inspectPage]);

  useEffect(() => {
    void loadBatchTickets();
  }, [loadBatchTickets]);

  const runFilesPreview = async (
    nextFiles: File[],
    nextSheets?: string[],
    customConfig?: CxEliminationConfig,
  ): Promise<boolean> => {
    if (nextFiles.length === 0) {
      setPreview(null);
      setPreviewError(null);
      setBatchName('');
      setSheetSelections([]);
      setEliminationConfig(EMPTY_ELIMINATION_CONFIG);
      return true;
    }
    setPreviewing(true);
    setPreviewError(null);
    try {
      const res = customConfig
        ? await apiClient.cxPreviewUpload(nextFiles, nextSheets, customConfig)
        : await apiClient.cxPreviewUpload(nextFiles, nextSheets);
      setPreview(res);
      setColumnMapping(res.suggestedMapping);
      if (customConfig) {
        setEliminationConfig(customConfig);
      } else if (res.suggestedEliminationConfig) {
        setEliminationConfig(res.suggestedEliminationConfig);
      } else {
        setEliminationConfig(EMPTY_ELIMINATION_CONFIG);
      }
      setSheetSelections(res.files?.map((f) => f.activeSheetName) ?? [res.activeSheetName]);
      if (!batchName) {
        setBatchName(`Upload ${formatCxUploadDateLabel(new Date().toISOString())}`);
      }
      const frdDesc = res.samplingSummary?.enabled
        ? `${formatNumber(res.totalRows)} baris • Sampling SBU: ${formatNumber(res.samplingSummary.totals.gangguanSelected)} Gangguan + ${formatNumber(res.samplingSummary.totals.aktivasiSelected)} Aktivasi (${formatNumber(res.samplingSummary.totals.totalSelected)} terpilih).`
        : res.suggestedEliminationSummary
          ? `${formatNumber(res.totalRows)} baris • Estimasi Lolos ${formatNumber(res.suggestedEliminationSummary.eligibleCount)} (${formatNumber(res.suggestedEliminationSummary.eliminatedCount)} tereliminasi FRD).`
          : `${formatNumber(res.totalRows)} baris siap diproses.`;
      showToast({
        title: customConfig
          ? 'Sampel SBU diperbarui'
          : nextFiles.length > 1
            ? `${nextFiles.length} file digabungkan`
            : 'File Excel terbaca',
        description: frdDesc,
        tone: 'info',
      });
      return true;
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal membaca file Excel.';
      setPreviewError(msg);
      showToast({ title: 'Upload gagal', description: msg, tone: 'error' });
      return false;
    } finally {
      setPreviewing(false);
    }
  };

  const handleSlotFileChange = async (slot: 1 | 2, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    try {
      e.target.value = '';
    } catch {
      // ignore synthetic input reset failures in tests
    }
    if (!file) return;
    const next1 = slot === 1 ? file : fileSlot1;
    const next2 = slot === 2 ? file : fileSlot2;
    const ok = await runFilesPreview([next1, next2].filter((f): f is File => Boolean(f)));
    if (ok) {
      if (slot === 1) setFileSlot1(file);
      else setFileSlot2(file);
    }
  };

  const clearSlotFile = async (slot: 1 | 2) => {
    const next1 = slot === 1 ? null : fileSlot1;
    const next2 = slot === 2 ? null : fileSlot2;
    if (slot === 1) setFileSlot1(null);
    else setFileSlot2(null);
    await runFilesPreview([next1, next2].filter((f): f is File => Boolean(f)));
  };

  const handleSheetChange = async (fileIndex: number, nextSheet: string) => {
    if (selectedFiles.length === 0) return;
    const nextSheets = [...sheetSelections];
    nextSheets[fileIndex] = nextSheet;
    await runFilesPreview(selectedFiles, nextSheets);
  };

  const addFilterRule = () => {
    const defaultCol = columnMapping.categoryKey || activeColumns[0]?.key || '';
    const nextRule: CxEliminationFilterRule = {
      id: `rule_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      columnKey: defaultCol,
      operator: 'in_list',
      values: [],
      reason: '',
    };
    setEliminationConfig((prev) => ({
      ...prev,
      filterRules: [...prev.filterRules, nextRule],
    }));
  };

  const updateFilterRule = (id: string, updates: Partial<CxEliminationFilterRule>) => {
    setEliminationConfig((prev) => ({
      ...prev,
      filterRules: prev.filterRules.map((r) => (r.id === id ? { ...r, ...updates } : r)),
    }));
  };

  const removeFilterRule = (id: string) => {
    setEliminationConfig((prev) => ({
      ...prev,
      filterRules: prev.filterRules.filter((r) => r.id !== id),
    }));
  };

  const toggleRuleValueChip = (rule: CxEliminationFilterRule, val: string) => {
    const exists = rule.values.includes(val);
    updateFilterRule(rule.id, {
      values: exists ? rule.values.filter((v) => v !== val) : [...rule.values, val],
    });
  };

  const toggleColumnSelection = (
    field: 'dedupeByKeys' | 'requiredNonEmptyKeys',
    colKey: string,
  ) => {
    setEliminationConfig((prev) => {
      const list = prev[field];
      const exists = list.includes(colKey);
      return {
        ...prev,
        [field]: exists ? list.filter((k) => k !== colKey) : [...list, colKey],
      };
    });
  };

  const handleSavePreset = async () => {
    const trimmed = presetNameDraft.trim();
    if (!trimmed) {
      showToast({ title: 'Isi nama preset terlebih dahulu', tone: 'warning' });
      return;
    }
    setSavingPreset(true);
    try {
      const res = await apiClient.cxCreatePreset(trimmed, eliminationConfig);
      setPresets((prev) => [res.preset, ...prev]);
      setPresetNameDraft('');
      showToast({ title: 'Preset tersimpan', description: res.preset.name, tone: 'success' });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menyimpan preset.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setSavingPreset(false);
    }
  };

  const handleApplyPreset = (presetId: string) => {
    const found = presets.find((p) => p.id === presetId);
    if (!found) return;
    setEliminationConfig(found.config);
    setShowRulesPanel(true);
    showToast({ title: `Preset "${found.name}" diterapkan`, tone: 'info' });
  };

  const handleDeletePreset = async (presetId: string) => {
    try {
      await apiClient.cxDeletePreset(presetId);
      setPresets((prev) => prev.filter((p) => p.id !== presetId));
      showToast({ title: 'Preset dihapus', tone: 'info' });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menghapus preset.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    }
  };

  const handleCommitBatch = async () => {
    if (selectedFiles.length === 0) return;
    setUploading(true);
    try {
      const res = await apiClient.cxCreateBatch({
        files: selectedFiles,
        batchName: batchName.trim() || undefined,
        sheetNames: sheetSelections,
        columnMapping,
        eliminationConfig,
      });
      setBatches((prev) => [res.batch, ...prev]);
      setSelectedBatchId(res.batch.id);
      setFileSlot1(null);
      setFileSlot2(null);
      setSheetSelections([]);
      setPreview(null);
      setBatchName('');
      setInspectPage(1);
      showToast({
        title: 'Batch tersimpan',
        description: `${res.batch.eligibleCount} lolos • ${res.batch.eliminatedCount} tereliminasi`,
        tone: 'success',
      });
      void loadBatchTickets();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menyimpan batch Excel.';
      showToast({ title: 'Upload gagal', description: msg, tone: 'error' });
    } finally {
      setUploading(false);
    }
  };

  const handleReapplyElimination = async () => {
    if (!activeBatch) return;
    setReapplying(true);
    try {
      const res = await apiClient.cxApplyElimination(activeBatch.id, {
        columnMapping,
        eliminationConfig,
      });
      setBatches((prev) => prev.map((b) => (b.id === res.batch.id ? res.batch : b)));
      showToast({
        title: 'Eliminasi diperbarui',
        description: `${res.batch.eligibleCount} lolos • ${res.batch.eliminatedCount} tereliminasi`,
        tone: 'success',
      });
      void loadBatchTickets();
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal memperbarui eliminasi.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setReapplying(false);
    }
  };

  const handleDeleteBatchConfirm = async () => {
    if (!deleteBatchTarget) return;
    try {
      await apiClient.cxDeleteBatch(deleteBatchTarget.id);
      const next = batches.filter((b) => b.id !== deleteBatchTarget.id);
      setBatches(next);
      if (selectedBatchId === deleteBatchTarget.id) {
        setSelectedBatchId(next[0]?.id ?? '');
      }
      showToast({ title: 'Batch dihapus', description: deleteBatchTarget.batchName, tone: 'info' });
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Gagal menghapus batch.';
      showToast({ title: 'Gagal', description: msg, tone: 'error' });
    } finally {
      setDeleteBatchTarget(null);
    }
  };

  const activeRulesCount =
    eliminationConfig.filterRules.length +
    eliminationConfig.dedupeByKeys.length +
    eliminationConfig.requiredNonEmptyKeys.length;
  const mappedCount = Object.values(columnMapping).filter(Boolean).length;
  const activeReadyPool = activeBatch
    ? Math.max(0, activeBatch.eligibleCount - activeBatch.distributedCount)
    : 0;
  const batchLabelMap = useMemo(() => buildCxBatchLabelMap(batches), [batches]);
  const isActiveBatchExpired = Boolean(
    !preview && activeBatch && isExpiredJakartaCalendarDay(activeBatch.createdAt),
  );

  return (
    <div className="space-y-4">
      {/* 1. 2-File Combine Upload */}
      <section className="rounded-xl border border-border bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-text-primary">
            Upload Gabungan 2 File Excel (.xlsx / .xls)
          </h2>
          {activeColumns.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              {!preview && activeBatch ? (
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-text-secondary">
                  {isActiveBatchExpired ? 'Arsip: ' : 'Upload: '}
                  <strong className="text-text-primary">
                    {batchLabelMap.get(activeBatch.id) ??
                      formatCxUploadDateLabel(activeBatch.createdAt)}
                  </strong>
                </span>
              ) : null}
              {!isActiveBatchExpired ? (
                <>
                  <button
                    type="button"
                    onClick={() => setShowMappingEditor((v) => !v)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-secondary hover:bg-slate-50 hover:text-text-primary"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Mapping ({mappedCount}/5)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowRulesPanel((v) => !v)}
                    className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors ${
                      showRulesPanel || activeRulesCount > 0
                        ? 'border-primary/40 bg-primary/5 text-primary'
                        : 'border-border bg-white text-text-primary hover:bg-slate-50'
                    }`}
                  >
                    <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Aturan Eliminasi ({activeRulesCount})</span>
                    {showRulesPanel ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </>
              ) : (
                <span
                  title="Batch melewati pergantian hari (00:00 WIB): tiket tereliminasi & belum terdistribusi sudah dihapus otomatis, tiket terdistribusi agent tetap tersimpan."
                  className="rounded-md bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-text-secondary"
                >
                  Hanya menyimpan tiket terdistribusi
                </span>
              )}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-background/60 p-3.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary">File #1 — Data List Tiket iCRM</p>
              <p className="truncate text-[11px] text-text-secondary">
                {fileSlot1 ? fileSlot1.name : 'ListTicketingRetail / Gangguan (.xls / .xlsx)'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {fileSlot1 ? (
                <button
                  type="button"
                  onClick={() => void clearSlotFile(1)}
                  className="text-[11px] font-medium text-danger hover:underline"
                >
                  Hapus
                </button>
              ) : null}
              <label
                htmlFor={fileInput1Id}
                className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-primary hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>{fileSlot1 ? 'Ganti' : 'Pilih File #1'}</span>
                <input
                  id={fileInput1Id}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/tab-separated-values"
                  onChange={(e) => void handleSlotFileChange(1, e)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-background/60 p-3.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-text-primary">File #2 — Data List Activation iCRM</p>
              <p className="truncate text-[11px] text-text-secondary">
                {fileSlot2 ? fileSlot2.name : 'InstallationList / Aktivasi (.xls / .xlsx)'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {fileSlot2 ? (
                <button
                  type="button"
                  onClick={() => void clearSlotFile(2)}
                  className="text-[11px] font-medium text-danger hover:underline"
                >
                  Hapus
                </button>
              ) : null}
              <label
                htmlFor={fileInput2Id}
                className="inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-primary hover:bg-slate-50"
              >
                <Upload className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>{fileSlot2 ? 'Ganti' : 'Pilih File #2'}</span>
                <input
                  id={fileInput2Id}
                  type="file"
                  accept=".xlsx,.xls,.csv,.tsv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,text/tab-separated-values"
                  onChange={(e) => void handleSlotFileChange(2, e)}
                  className="sr-only"
                />
              </label>
            </div>
          </div>
        </div>

        {previewing ? (
          <p className="text-xs font-medium text-primary">Membaca &amp; menggabungkan file…</p>
        ) : null}

        {previewError ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-danger"
          >
            <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{previewError}</span>
          </div>
        ) : null}

        {preview ? (
          <div className="space-y-3 rounded-xl border border-primary/25 bg-primary/3 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-primary" aria-hidden="true" />
                <span className="text-sm font-semibold text-text-primary">
                  {preview.files && preview.files.length > 1
                    ? `Gabungan ${preview.files.length} File Excel`
                    : preview.fileName}
                </span>
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold text-primary ring-1 ring-primary/20 tabular-nums">
                  Total: {formatNumber(preview.totalRows)} baris • {preview.columns.length} kolom
                </span>
                {preview.suggestedEliminationSummary &&
                preview.suggestedEliminationSummary.eliminatedCount > 0 ? (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200 tabular-nums">
                    Lolos: {formatNumber(preview.suggestedEliminationSummary.eligibleCount)} • Eliminasi FRD:{' '}
                    {formatNumber(preview.suggestedEliminationSummary.eliminatedCount)}
                  </span>
                ) : null}
                {(preview.suggestedEliminationSummary?.autoEliminatedRedundantCount ?? 0) > 0 ? (
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200 tabular-nums">
                    Redudansi otomatis:{' '}
                    {formatNumber(preview.suggestedEliminationSummary!.autoEliminatedRedundantCount!)}
                  </span>
                ) : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selectedFiles.length === 1 ? (
                  <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                    {fileSlot1 ? 'Pilih File #2 untuk gabung' : 'Pilih File #1 untuk gabung'}, atau langsung simpan
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => {
                    setFileSlot1(null);
                    setFileSlot2(null);
                    setSheetSelections([]);
                    setPreview(null);
                    setPreviewError(null);
                    setBatchName('');
                    setEliminationConfig(EMPTY_ELIMINATION_CONFIG);
                  }}
                  className="text-xs font-medium text-text-secondary hover:text-danger"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void handleCommitBatch()}
                  disabled={uploading}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploading ? 'Menyimpan…' : 'Simpan Batch'}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-56 flex-1">
                <label htmlFor={batchNameId} className="mb-1 block text-[11px] font-medium text-slate-600">
                  Nama Batch
                </label>
                <input
                  id={batchNameId}
                  type="text"
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  className="h-9 w-full rounded-lg border border-border bg-white px-3 text-xs font-medium text-text-primary focus:border-primary focus:outline-hidden"
                />
              </div>

              {preview.files && preview.files.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {preview.files.map((f, idx) => (
                    <div
                      key={`${f.fileName}-${idx}`}
                      className="flex items-center gap-2 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs"
                    >
                      <span className="max-w-44 truncate font-semibold text-text-primary">
                        #{idx + 1} {f.fileName}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums">
                        {formatNumber(f.rowCount)} baris
                      </span>
                      {f.sheetNames.length > 1 ? (
                        <select
                          aria-label={`Pilih worksheet ${f.fileName}`}
                          value={f.activeSheetName}
                          onChange={(e) => void handleSheetChange(idx, e.target.value)}
                          className="rounded border border-border bg-white px-1.5 py-0.5 text-[11px]"
                        >
                          {f.sheetNames.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : preview.sheetNames.length > 1 ? (
                <div>
                  <label htmlFor={sheetSelectId} className="mb-1 block text-[11px] font-medium text-slate-600">
                    Sheet
                  </label>
                  <select
                    id={sheetSelectId}
                    value={preview.activeSheetName}
                    onChange={(e) => void handleSheetChange(0, e.target.value)}
                    className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs"
                  >
                    {preview.sheetNames.map((name, sheetIdx) => (
                      <option key={`${name}-${sheetIdx}`} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>

            {preview.samplingSummary?.enabled ? (
              <CxUploadSamplingPreview
                samplingSummary={preview.samplingSummary}
                previewRows={preview.previewRows}
                columns={preview.columns}
                eliminationConfig={eliminationConfig}
                previewing={previewing}
                onUpdateSamplingPreview={(nextCfg) => {
                  void runFilesPreview(selectedFiles, sheetSelections, nextCfg);
                }}
              />
            ) : preview.previewRows.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-border bg-white">
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="border-b border-border bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-2.5 py-1.5">#</th>
                      {preview.columns.slice(0, 6).map((c) => (
                        <th key={c.key} className="px-2.5 py-1.5 whitespace-nowrap">
                          {c.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {preview.previewRows.slice(0, 6).map((r) => (
                      <tr key={r.rowNumber}>
                        <td className="px-2.5 py-1.5 font-mono text-text-secondary">
                          {r.rowNumber}
                        </td>
                        {preview.columns.slice(0, 6).map((c) => {
                          const raw = r.cells[c.key] || '';
                          return (
                            <td key={c.key} className="max-w-44 truncate px-2.5 py-1.5 text-text-primary">
                              {isEncryptedIcrmValue(raw) ? (
                                <span className="italic text-text-secondary">Terenkripsi iCRM</span>
                              ) : (
                                raw || '—'
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Collapsible Column Mapping */}
        {!isActiveBatchExpired && showMappingEditor && activeColumns.length > 0 ? (
          <div className="rounded-xl border border-border bg-background/60 p-3.5">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
              {(
                [
                  { key: 'ticketNoKey', label: 'No Tiket' },
                  { key: 'customerNameKey', label: 'Nama Customer' },
                  { key: 'customerPhoneKey', label: 'No HP' },
                  { key: 'categoryKey', label: 'Kategori' },
                  { key: 'dateKey', label: 'Tanggal' },
                ] as const
              ).map((field) => (
                <div key={field.key}>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    {field.label}
                  </label>
                  <select
                    value={columnMapping[field.key] ?? ''}
                    onChange={(e) =>
                      setColumnMapping((prev) => ({
                        ...prev,
                        [field.key]: e.target.value || null,
                      }))
                    }
                    className="h-8.5 w-full rounded-lg border border-border bg-white px-2 text-xs"
                  >
                    <option value="">(Tidak dipetakan)</option>
                    {activeColumns.map((col) => (
                      <option key={col.key} value={col.key}>
                        {col.label}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {!preview && activeBatch ? (
              <div className="mt-3 flex justify-end border-t border-border pt-2.5">
                <button
                  type="button"
                  onClick={() => void handleReapplyElimination()}
                  disabled={reapplying}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reapplying ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{reapplying ? 'Menyimpan…' : 'Terapkan Mapping ke Batch'}</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Collapsible Elimination Rules Builder */}
        {!isActiveBatchExpired && showRulesPanel && activeColumns.length > 0 ? (
          <div className="space-y-3 rounded-xl border border-border bg-background/70 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-border bg-white p-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      setEliminationConfig((prev) => ({
                        ...prev,
                        filterMode: 'eliminate_matching',
                      }))
                    }
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      eliminationConfig.filterMode === 'eliminate_matching'
                        ? 'bg-primary text-white'
                        : 'text-text-secondary'
                    }`}
                  >
                    Eliminasi yang Cocok
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEliminationConfig((prev) => ({
                        ...prev,
                        filterMode: 'keep_only_matching',
                      }))
                    }
                    className={`rounded-md px-2.5 py-1 text-xs font-medium ${
                      eliminationConfig.filterMode === 'keep_only_matching'
                        ? 'bg-primary text-white'
                        : 'text-text-secondary'
                    }`}
                  >
                    Hanya Loloskan yang Cocok
                  </button>
                </div>
                <button
                  type="button"
                  onClick={addFilterRule}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary/30 bg-white px-2.5 text-xs font-semibold text-primary hover:bg-primary/5"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Filter Kolom</span>
                </button>
                {preview?.suggestedEliminationConfig &&
                preview.suggestedEliminationConfig.filterRules.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (preview.suggestedEliminationConfig) {
                        setEliminationConfig(preview.suggestedEliminationConfig);
                        showToast({
                          title: 'Aturan default FRD diterapkan ulang',
                          tone: 'info',
                        });
                      }
                    }}
                    className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-secondary hover:bg-slate-50 hover:text-text-primary"
                  >
                    Reset Aturan FRD
                  </button>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {presets.length > 0 ? (
                  <select
                    aria-label="Muat preset eliminasi"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) handleApplyPreset(e.target.value);
                    }}
                    className="h-8 rounded-lg border border-border bg-white px-2 text-xs"
                  >
                    <option value="">Preset Tersimpan…</option>
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                ) : null}
                <input
                  id={presetNameId}
                  type="text"
                  aria-label="Nama preset baru"
                  value={presetNameDraft}
                  onChange={(e) => setPresetNameDraft(e.target.value)}
                  placeholder="Nama preset..."
                  className="h-8 w-32 rounded-lg border border-border bg-white px-2.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => void handleSavePreset()}
                  disabled={savingPreset}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-white px-2.5 text-xs font-medium hover:bg-slate-50"
                >
                  <BookmarkPlus className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>Simpan</span>
                </button>
              </div>
            </div>

            {presets.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {presets.map((p) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-white px-2.5 py-0.5 text-[11px] font-medium"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(p.id)}
                      className="hover:text-primary"
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePreset(p.id)}
                      aria-label={`Hapus preset ${p.name}`}
                      className="text-slate-400 hover:text-danger"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            {eliminationConfig.filterRules.map((rule) => {
              const opMeta = CX_ELIMINATION_OPERATORS.find((o) => o.value === rule.operator);
              const colValues = activeUniqueValues[rule.columnKey] ?? [];
              return (
                <div key={rule.id} className="space-y-2 rounded-lg border border-border bg-white p-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <select
                      aria-label="Kolom aturan"
                      value={rule.columnKey}
                      onChange={(e) =>
                        updateFilterRule(rule.id, { columnKey: e.target.value, values: [] })
                      }
                      className="h-8.5 rounded-lg border border-border bg-white px-2 text-xs sm:col-span-3"
                    >
                      {activeColumns.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Operator aturan"
                      value={rule.operator}
                      onChange={(e) =>
                        updateFilterRule(rule.id, {
                          operator: e.target.value as CxEliminationOperator,
                        })
                      }
                      className="h-8.5 rounded-lg border border-border bg-white px-2 text-xs sm:col-span-3"
                    >
                      {CX_ELIMINATION_OPERATORS.map((op) => (
                        <option key={op.value} value={op.value}>
                          {op.label}
                        </option>
                      ))}
                    </select>
                    <div className="sm:col-span-5">
                      {opMeta?.needsValues ? (
                        <input
                          type="text"
                          aria-label="Nilai filter"
                          value={rule.values.join(', ')}
                          onChange={(e) =>
                            updateFilterRule(rule.id, {
                              values: e.target.value
                                .split(',')
                                .map((v) => v.trim())
                                .filter((v, idx, arr) => v.length > 0 || idx === arr.length - 1),
                            })
                          }
                          placeholder="Nilai (pisahkan koma)..."
                          className="h-8.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs"
                        />
                      ) : (
                        <span className="flex h-8.5 items-center text-xs text-text-secondary">
                          Tanpa nilai
                        </span>
                      )}
                    </div>
                    <div className="flex justify-end sm:col-span-1">
                      <button
                        type="button"
                        onClick={() => removeFilterRule(rule.id)}
                        aria-label="Hapus aturan"
                        className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-lg border border-red-200 text-danger hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {opMeta?.needsValues && colValues.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {colValues.slice(0, 14).map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => toggleRuleValueChip(rule, val)}
                          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                            rule.values.includes(val)
                              ? 'bg-primary text-white'
                              : 'border border-border bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}

            <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 lg:grid-cols-2">
              <CompactColumnPicker
                label="Hapus Duplikat (Deduplikasi)"
                columns={activeColumns}
                selectedKeys={eliminationConfig.dedupeByKeys}
                onToggle={(key) => toggleColumnSelection('dedupeByKeys', key)}
              />
              <CompactColumnPicker
                label="Eliminasi Jika Kolom Kosong"
                columns={activeColumns}
                selectedKeys={eliminationConfig.requiredNonEmptyKeys}
                onToggle={(key) => toggleColumnSelection('requiredNonEmptyKeys', key)}
              />
            </div>

            {!preview && activeBatch ? (
              <div className="flex justify-end border-t border-border pt-2.5">
                <button
                  type="button"
                  onClick={() => void handleReapplyElimination()}
                  disabled={reapplying}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${reapplying ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>{reapplying ? 'Memproses…' : 'Terapkan ke Batch Aktif'}</span>
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      {/* 2. Saved Batches & Ticket Inspection */}
      {loadingBatches ? (
        <div className="rounded-xl border border-border bg-white p-8 text-center text-xs text-text-secondary">
          Memuat batch…
        </div>
      ) : batches.length === 0 ? (
        <EmptyState
          icon={FileSpreadsheet}
          title="Belum ada batch Excel"
          description="Pilih File #1 & File #2 di atas lalu simpan untuk mulai distribusi."
        />
      ) : (
        <section className="rounded-xl border border-border bg-white shadow-xs">
          <div className="flex flex-col gap-2.5 border-b border-border p-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Pilih batch upload"
                value={selectedBatchId}
                onChange={(e) => {
                  setSelectedBatchId(e.target.value);
                  setInspectPage(1);
                }}
                className="h-9 rounded-lg border border-border bg-white px-2.5 text-xs font-semibold text-text-primary"
              >
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {batchLabelMap.get(b.id) ?? formatCxUploadDateLabel(b.createdAt)}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeReadyPool > 0 ? (
                <Link
                  to={`${basePath}/distribution`}
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <span>Lanjut Distribution ({formatNumber(activeReadyPool)})</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : null}
              {activeBatch &&
              (user?.role === 'admin' ||
                user?.role === 'team_leader' ||
                activeBatch.uploadedByUserId === user?.id) ? (
                <button
                  type="button"
                  onClick={() => setDeleteBatchTarget(activeBatch)}
                  aria-label="Hapus batch"
                  className="inline-flex h-8.5 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-medium text-danger hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hapus</span>
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-col gap-2 border-b border-border bg-slate-50/70 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex flex-wrap gap-1 rounded-lg border border-border bg-white p-0.5">
              {(
                [
                  { id: 'eligible', label: `Lolos (${activeBatch?.eligibleCount ?? 0})` },
                  { id: 'eliminated', label: `Tereliminasi (${activeBatch?.eliminatedCount ?? 0})` },
                  { id: 'all', label: `Semua (${activeBatch?.totalRows ?? 0})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setInspectScope(tab.id);
                    setInspectPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                    inspectScope === tab.id
                      ? 'bg-primary text-white'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(activeBatch?.columns.length ?? 0) > 8 ? (
                <button
                  type="button"
                  onClick={() => setShowAllColumns((prev) => !prev)}
                  className="h-8.5 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
                >
                  {showAllColumns
                    ? 'Ringkas (8 Kolom)'
                    : `Semua Kolom (${activeBatch?.columns.length ?? 0})`}
                </button>
              ) : null}

              <div className="relative w-full sm:w-56">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-text-secondary"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={inspectSearch}
                  onChange={(e) => {
                    setInspectSearch(e.target.value);
                    setInspectPage(1);
                  }}
                  placeholder="Cari baris..."
                  className="h-8.5 w-full rounded-lg border border-border bg-white pr-3 pl-8 text-xs focus:border-primary focus:outline-hidden"
                />
              </div>
            </div>
          </div>

          {loadingTickets && tickets.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-secondary">Memuat baris…</div>
          ) : tickets.length === 0 ? (
            <div className="p-8 text-center text-xs text-text-secondary">
              Tidak ada baris pada filter ini.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold text-slate-600">
                  <tr>
                    <th className="px-3 py-2 whitespace-nowrap">#</th>
                    {inspectScope !== 'eligible' ? (
                      <th className="px-3 py-2 whitespace-nowrap">Eliminasi</th>
                    ) : null}
                    <th className="px-3 py-2 whitespace-nowrap">Distribusi</th>
                    {(showAllColumns
                      ? activeBatch?.columns ?? []
                      : (activeBatch?.columns ?? []).slice(0, 8)
                    ).map((col) => (
                      <th key={col.key} className="px-3 py-2 whitespace-nowrap">
                        {col.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {tickets.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-mono text-[11px] text-text-secondary">
                        #{t.rowNumber}
                      </td>
                      {inspectScope !== 'eligible' ? (
                        <td className="px-3 py-2">
                          {t.isEliminated ? (
                            <span className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-danger">
                              {t.eliminationReason || 'Tereliminasi'}
                            </span>
                          ) : (
                            <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                              Lolos
                            </span>
                          )}
                        </td>
                      ) : null}
                      <td className="px-3 py-2 whitespace-nowrap">
                        {t.distributionStatus === 'assigned' ? (
                          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                            {t.assignedToName || 'Ditugaskan'}
                          </span>
                        ) : (
                          <span className="text-[11px] text-text-secondary">Belum</span>
                        )}
                      </td>
                      {(showAllColumns
                        ? activeBatch?.columns ?? []
                        : (activeBatch?.columns ?? []).slice(0, 8)
                      ).map((col) => {
                        const raw = t.cells[col.key] || '';
                        return (
                          <td key={col.key} className="max-w-52 truncate px-3 py-2 text-text-primary">
                            {isEncryptedIcrmValue(raw) ? (
                              <span className="text-[11px] italic text-text-secondary">
                                Terenkripsi iCRM
                              </span>
                            ) : (
                              raw || <span className="text-slate-300">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-border bg-slate-50/70 px-4 py-2 text-xs text-text-secondary">
            <span className="tabular-nums">
              {formatNumber(totalTickets)} baris • Hal {inspectPage}/{totalPages}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setInspectPage((p) => Math.max(1, p - 1))}
                disabled={inspectPage <= 1}
                aria-label="Halaman sebelumnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => setInspectPage((p) => Math.min(totalPages, p + 1))}
                disabled={inspectPage >= totalPages}
                aria-label="Halaman berikutnya"
                className="inline-flex h-7.5 w-7.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={Boolean(deleteBatchTarget)}
        title="Hapus data upload ini?"
        description={
          deleteBatchTarget
            ? deleteBatchTarget.distributedCount > 0
              ? `Data upload ${batchLabelMap.get(deleteBatchTarget.id) ?? formatCxUploadDateLabel(deleteBatchTarget.createdAt)} (${formatNumber(deleteBatchTarget.totalRows)} baris, termasuk ${formatNumber(deleteBatchTarget.distributedCount)} tiket yang sudah terdistribusi ke agent) akan dihapus permanen.`
              : `Data upload ${batchLabelMap.get(deleteBatchTarget.id) ?? formatCxUploadDateLabel(deleteBatchTarget.createdAt)} (${formatNumber(deleteBatchTarget.totalRows)} baris) akan dihapus permanen.`
            : ''
        }
        confirmLabel="Hapus Batch"
        tone="danger"
        onCancel={() => setDeleteBatchTarget(null)}
        onConfirm={() => void handleDeleteBatchConfirm()}
      />
    </div>
  );
}

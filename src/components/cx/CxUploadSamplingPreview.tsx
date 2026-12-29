import { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Shuffle } from 'lucide-react';
import type {
  CxEliminationConfig,
  CxSamplingSummary,
  SpreadsheetColumn,
} from '../../types/spreadsheet';
import { isEncryptedIcrmValue } from '../../utils/cxLabels';
import { normalizeCxSbuName } from '../../utils/cxSbuTargets';
import { formatNumber } from '../../utils/formatters';

interface CxUploadSamplingPreviewProps {
  samplingSummary: CxSamplingSummary;
  previewRows: Array<{ rowNumber: number; cells: Record<string, string> }>;
  columns: SpreadsheetColumn[];
  eliminationConfig: CxEliminationConfig;
  previewing: boolean;
  onUpdateSamplingPreview: (nextConfig: CxEliminationConfig) => void;
}

function classifyPreviewRowCategory(
  cells: Record<string, string>,
  columns: SpreadsheetColumn[],
): 'keluhan' | 'new_activation' {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const sourceCol = columns.find((c) => norm(c.label) === 'sumberdata');
  const sourceVal = (sourceCol ? cells[sourceCol.key] : cells.col_0 ?? '').toLowerCase();
  if (/\b(installation|activation|aktivasi)\b/i.test(sourceVal)) return 'new_activation';
  if (/\b(ticketing|tiket|keluhan|gangguan)\b/i.test(sourceVal)) return 'keluhan';

  const catCol = columns.find((c) => {
    const n = norm(c.label);
    return n === 'kategori' || n === 'tipemutasi' || n === 'namakelompok';
  });
  const catVal = (catCol ? cells[catCol.key] : cells.col_5 ?? '').toLowerCase();
  if (/\b(new\s*activation|aktivasi|activation|psb|pasang\s*baru|instalasi)\b/i.test(catVal)) {
    return 'new_activation';
  }
  return 'keluhan';
}

export function CxUploadSamplingPreview({
  samplingSummary,
  previewRows,
  columns,
  eliminationConfig,
  previewing,
  onUpdateSamplingPreview,
}: CxUploadSamplingPreviewProps) {
  const [showSbuQuotaTable, setShowSbuQuotaTable] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'keluhan' | 'new_activation'>('all');
  const [sbuFilter, setSbuFilter] = useState<string>('');
  const [page, setPage] = useState(1);
  const [draftGangTargets, setDraftGangTargets] = useState<Record<string, number>>(
    () => eliminationConfig.samplingConfig?.gangguanTargets ?? {},
  );
  const [draftAktTargets, setDraftAktTargets] = useState<Record<string, number>>(
    () => eliminationConfig.samplingConfig?.aktivasiTargets ?? {},
  );

  useEffect(() => {
    setDraftGangTargets(eliminationConfig.samplingConfig?.gangguanTargets ?? {});
    setDraftAktTargets(eliminationConfig.samplingConfig?.aktivasiTargets ?? {});
  }, [eliminationConfig.samplingConfig]);

  const sbuColKey = useMemo(() => {
    if (samplingSummary.sbuColumnKey) return samplingSummary.sbuColumnKey;
    const found = columns.find((c) => {
      const n = c.label.toLowerCase().replace(/[^a-z0-9]/g, '');
      return n === 'namasbu' || n === 'sbu';
    });
    return found?.key ?? 'col_8';
  }, [samplingSummary.sbuColumnKey, columns]);

  const filteredPreviewRows = useMemo(() => {
    return previewRows.filter((row) => {
      if (categoryFilter !== 'all') {
        const cat = classifyPreviewRowCategory(row.cells, columns);
        if (cat !== categoryFilter) return false;
      }
      if (sbuFilter) {
        const canonical = normalizeCxSbuName(row.cells[sbuColKey] ?? row.cells.col_8);
        if (canonical !== sbuFilter) return false;
      }
      return true;
    });
  }, [previewRows, categoryFilter, sbuFilter, columns, sbuColKey]);

  const pageSize = 10;
  const totalPages = Math.max(1, Math.ceil(filteredPreviewRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedRows = filteredPreviewRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  const displayColumns = useMemo(() => {
    const preferredOrder = [
      'sumberdata',
      'notiketpermohonan',
      'kategori',
      'sbu',
      'namasbu',
      'produk',
      'namaproduk',
      'tanggal',
      'tanggaldisposisipersonil',
      'waktulapor',
    ];
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
    const picked: SpreadsheetColumn[] = [];
    const usedKeys = new Set<string>();
    for (const target of preferredOrder) {
      const col = columns.find((c) => !usedKeys.has(c.key) && norm(c.label) === target);
      if (col) {
        picked.push(col);
        usedKeys.add(col.key);
      }
      if (picked.length >= 6) break;
    }
    for (const col of columns) {
      if (picked.length >= 6) break;
      if (!usedKeys.has(col.key)) {
        picked.push(col);
        usedKeys.add(col.key);
      }
    }
    return picked;
  }, [columns]);

  const handleRerollSample = () => {
    const currentSampling = eliminationConfig.samplingConfig;
    if (!currentSampling) return;
    const nextSeed = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    onUpdateSamplingPreview({
      ...eliminationConfig,
      samplingConfig: {
        ...currentSampling,
        seed: nextSeed,
      },
    });
  };

  const handleQuotaEdit = (sbu: string, category: 'gangguan' | 'aktivasi', val: number) => {
    const nextVal = Math.max(0, Math.round(val));
    if (category === 'gangguan') {
      setDraftGangTargets((prev) => ({ ...prev, [sbu]: nextVal }));
    } else {
      setDraftAktTargets((prev) => ({ ...prev, [sbu]: nextVal }));
    }
  };

  const handleApplyDraftTargets = () => {
    const currentSampling = eliminationConfig.samplingConfig;
    if (!currentSampling) return;
    onUpdateSamplingPreview({
      ...eliminationConfig,
      samplingConfig: {
        ...currentSampling,
        gangguanTargets: { ...draftGangTargets },
        aktivasiTargets: { ...draftAktTargets },
      },
    });
  };

  const { totals } = samplingSummary;

  return (
    <div className="space-y-3">
      {/* Sampling Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-cyan-200 bg-cyan-50/50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-cyan-950">
            Filter Sampling per SBU ({samplingSummary.sbuColumnLabel ?? 'namasbu'})
          </span>
          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 tabular-nums">
            Gangguan: <strong className="text-primary">{formatNumber(totals.gangguanSelected)}</strong> /{' '}
            {formatNumber(totals.gangguanTarget)}
          </span>
          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 tabular-nums">
            Aktivasi: <strong className="text-emerald-700">{formatNumber(totals.aktivasiSelected)}</strong> /{' '}
            {formatNumber(totals.aktivasiTarget)}
          </span>
          <span className="rounded bg-cyan-700 px-2 py-0.5 text-[11px] font-bold text-white tabular-nums">
            Total Sampel: {formatNumber(totals.totalSelected)} / {formatNumber(totals.totalTarget)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={previewing}
            onClick={handleRerollSample}
            className="inline-flex h-7.5 items-center gap-1 rounded-md border border-cyan-300 bg-white px-2.5 text-[11px] font-semibold text-cyan-900 hover:bg-cyan-50 disabled:opacity-50"
          >
            <Shuffle className="h-3 w-3" aria-hidden="true" />
            <span>Acak Ulang Sampel</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSbuQuotaTable((v) => !v)}
            className="inline-flex h-7.5 items-center gap-1 rounded-md border border-border bg-white px-2.5 text-[11px] font-medium text-text-primary hover:bg-slate-50"
          >
            <span>Rincian &amp; Target SBU</span>
            {showSbuQuotaTable ? (
              <ChevronUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3 w-3" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsible 10-SBU Quota & Availability Table */}
      {showSbuQuotaTable ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-white">
          <table className="w-full border-collapse text-left text-[11px] tabular-nums">
            <thead className="border-b border-border bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-3 py-2">SBU (namasbu)</th>
                <th className="px-2 py-2 text-right">Tersedia Gg</th>
                <th className="px-2 py-2 text-right">Target Gg</th>
                <th className="bg-blue-50/70 px-2 py-2 text-right text-primary">Terpilih Gg</th>
                <th className="px-2 py-2 text-right">Tersedia Akt</th>
                <th className="px-2 py-2 text-right">Target Akt</th>
                <th className="bg-emerald-50/70 px-2 py-2 text-right text-emerald-800">
                  Terpilih Akt
                </th>
                <th className="px-3 py-2 text-right">Total Terpilih</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {samplingSummary.rows.map((r) => (
                <tr key={r.sbu} className="hover:bg-slate-50/60">
                  <td className="px-3 py-1.5 font-medium text-text-primary whitespace-nowrap">
                    {r.sbu}
                  </td>
                  <td className="px-2 py-1.5 text-right text-text-secondary">
                    {formatNumber(r.gangguanAvailable)}
                  </td>
                  <td className="px-2 py-1 text-right">
                    <input
                      type="number"
                      min={0}
                      disabled={previewing}
                      aria-label={`Kuota sampling Gangguan ${r.sbu}`}
                      value={draftGangTargets[r.sbu] ?? r.gangguanTarget}
                      onChange={(e) => handleQuotaEdit(r.sbu, 'gangguan', Number(e.target.value) || 0)}
                      className="h-6.5 w-14 rounded border border-border bg-white px-1.5 text-right text-[11px] font-medium"
                    />
                  </td>
                  <td className="bg-blue-50/50 px-2 py-1.5 text-right font-bold text-primary">
                    {formatNumber(r.gangguanSelected)}
                  </td>
                  <td className="px-2 py-1.5 text-right text-text-secondary">
                    {formatNumber(r.aktivasiAvailable)}
                  </td>
                  <td className="px-2 py-1 text-right">
                    <input
                      type="number"
                      min={0}
                      disabled={previewing}
                      aria-label={`Kuota sampling Aktivasi ${r.sbu}`}
                      value={draftAktTargets[r.sbu] ?? r.aktivasiTarget}
                      onChange={(e) => handleQuotaEdit(r.sbu, 'aktivasi', Number(e.target.value) || 0)}
                      className="h-6.5 w-14 rounded border border-border bg-white px-1.5 text-right text-[11px] font-medium"
                    />
                  </td>
                  <td className="bg-emerald-50/50 px-2 py-1.5 text-right font-bold text-emerald-800">
                    {formatNumber(r.aktivasiSelected)}
                  </td>
                  <td className="px-3 py-1.5 text-right font-bold text-text-primary">
                    {formatNumber(r.totalSelected)} / {formatNumber(r.totalTarget)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-border bg-slate-50 font-bold text-text-primary">
              <tr>
                <td className="px-3 py-2">Total</td>
                <td className="px-2 py-2 text-right">{formatNumber(totals.gangguanAvailable)}</td>
                <td className="px-2 py-2 text-right">{formatNumber(totals.gangguanTarget)}</td>
                <td className="bg-blue-50/70 px-2 py-2 text-right text-primary">
                  {formatNumber(totals.gangguanSelected)}
                </td>
                <td className="px-2 py-2 text-right">{formatNumber(totals.aktivasiAvailable)}</td>
                <td className="px-2 py-2 text-right">{formatNumber(totals.aktivasiTarget)}</td>
                <td className="bg-emerald-50/70 px-2 py-2 text-right text-emerald-800">
                  {formatNumber(totals.aktivasiSelected)}
                </td>
                <td className="px-3 py-2 text-right">
                  {formatNumber(totals.totalSelected)} / {formatNumber(totals.totalTarget)}
                </td>
              </tr>
            </tfoot>
          </table>
          <div className="flex items-center justify-end border-t border-border bg-white px-3 py-2">
            <button
              type="button"
              disabled={previewing}
              onClick={handleApplyDraftTargets}
              className="inline-flex h-7.5 items-center gap-1 rounded-md bg-primary px-3 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Terapkan Target Sampling</span>
            </button>
          </div>
        </div>
      ) : null}

      {/* Interactive Preview of Sampled Tickets by Category & SBU */}
      {previewRows.length > 0 ? (
        <div className="space-y-2 rounded-lg border border-border bg-white p-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5">
              {(
                [
                  { id: 'all', label: `Semua (${previewRows.length})` },
                  {
                    id: 'keluhan',
                    label: `Gangguan (${totals.gangguanSelected})`,
                  },
                  {
                    id: 'new_activation',
                    label: `Aktivasi (${totals.aktivasiSelected})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(tab.id);
                    setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    categoryFilter === tab.id
                      ? 'bg-white text-text-primary shadow-xs'
                      : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Filter SBU preview"
                value={sbuFilter}
                onChange={(e) => {
                  setSbuFilter(e.target.value);
                  setPage(1);
                }}
                className="h-7.5 rounded-lg border border-border bg-white px-2 text-[11px] font-medium text-text-primary"
              >
                <option value="">Semua SBU (10)</option>
                {samplingSummary.rows.map((r) => (
                  <option key={r.sbu} value={r.sbu}>
                    {r.sbu} ({r.totalSelected})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full border-collapse text-left text-[11px]">
              <thead className="border-b border-border bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-2.5 py-1.5">#</th>
                  {displayColumns.map((c) => (
                    <th key={c.key} className="px-2.5 py-1.5 whitespace-nowrap">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagedRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={displayColumns.length + 1}
                      className="px-3 py-4 text-center text-text-secondary"
                    >
                      Tidak ada sampel pada filter kategori / SBU ini.
                    </td>
                  </tr>
                ) : (
                  pagedRows.map((r) => (
                    <tr key={r.rowNumber} className="hover:bg-slate-50/70">
                      <td className="px-2.5 py-1.5 font-mono text-text-secondary">
                        {r.rowNumber}
                      </td>
                      {displayColumns.map((c) => {
                        const raw = r.cells[c.key] || '';
                        return (
                          <td
                            key={c.key}
                            className="max-w-44 truncate px-2.5 py-1.5 text-text-primary"
                          >
                            {isEncryptedIcrmValue(raw) ? (
                              <span className="italic text-text-secondary">Terenkripsi iCRM</span>
                            ) : (
                              raw || '—'
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 ? (
            <div className="flex items-center justify-between text-[11px] text-text-secondary tabular-nums">
              <span>
                Menampilkan {filteredPreviewRows.length} baris sampel • Hal {safePage}/{totalPages}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  aria-label="Halaman preview sebelumnya"
                  className="inline-flex h-6.5 w-6.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
                >
                  <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  aria-label="Halaman preview berikutnya"
                  className="inline-flex h-6.5 w-6.5 items-center justify-center rounded border border-border bg-white disabled:opacity-40"
                >
                  <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

import { useEffect, useState, type FormEvent } from 'react';
import { Calculator, RotateCcw, Save, SlidersHorizontal, X } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { apiClient, ApiClientError } from '../../services/api/apiClient';
import type { CxSbuTargetConfig, CxSbuTargetRowConfig } from '../../types/spreadsheet';
import {
  buildDefaultSbuTargetConfig,
  distributeTargetsByHc,
} from '../../utils/cxSbuTargets';
import { formatNumber } from '../../utils/formatters';

interface CxSbuTargetsModalProps {
  open: boolean;
  initialConfig: CxSbuTargetConfig;
  onClose: () => void;
  onSaved: (updated: CxSbuTargetConfig) => void;
}

export function CxSbuTargetsModal({
  open,
  initialConfig,
  onClose,
  onSaved,
}: CxSbuTargetsModalProps) {
  const { showToast } = useToast();
  const [baseline, setBaseline] = useState<number>(initialConfig.myIconBaselineConnected);
  const [rows, setRows] = useState<CxSbuTargetRowConfig[]>(initialConfig.rows);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setBaseline(initialConfig.myIconBaselineConnected);
      setRows(initialConfig.rows.map((r) => ({ ...r })));
    }
  }, [open, initialConfig]);

  if (!open) return null;

  const updateRowField = (
    idx: number,
    field: keyof Omit<CxSbuTargetRowConfig, 'sbu'>,
    rawVal: string,
  ) => {
    const parsed = Math.max(0, Math.round(Number(rawVal) || 0));
    setRows((prev) =>
      prev.map((row, i) => (i === idx ? { ...row, [field]: parsed } : row)),
    );
  };

  const handleRecalculateByHc = () => {
    const currentAktTotal = rows.reduce((s, r) => s + r.aktivasiTargetSampling, 0) || 200;
    const currentGangTotal = rows.reduce((s, r) => s + r.gangguanTargetSampling, 0) || 200;
    const currentSuccTotal = rows.reduce((s, r) => s + r.aktivasiTargetSuccessCall, 0) || 27;
    const aktAlloc = distributeTargetsByHc(rows, currentAktTotal);
    const gangAlloc = distributeTargetsByHc(rows, currentGangTotal);
    const succAlloc = distributeTargetsByHc(rows, currentSuccTotal);

    setRows((prev) =>
      prev.map((r, i) => ({
        ...r,
        aktivasiTargetSampling: aktAlloc[i] ?? r.aktivasiTargetSampling,
        gangguanTargetSampling: gangAlloc[i] ?? r.gangguanTargetSampling,
        aktivasiTargetSuccessCall: succAlloc[i] ?? r.aktivasiTargetSuccessCall,
        gangguanTargetSuccessCall: succAlloc[i] ?? r.gangguanTargetSuccessCall,
        combinedTargetSuccessCall: succAlloc[i] ?? r.combinedTargetSuccessCall,
      })),
    );
  };

  const handleResetMandatory = () => {
    const def = buildDefaultSbuTargetConfig();
    setBaseline(def.myIconBaselineConnected);
    setRows(def.rows);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiClient.cxUpdateSbuTargets({
        myIconBaselineConnected: Math.max(0, Math.round(baseline)),
        rows,
      });
      showToast({
        title: 'Target SBU diperbarui',
        description: 'Target sampling & dashboard SBU langsung diperbarui.',
        tone: 'success',
      });
      onSaved(res.config);
      onClose();
    } catch (err) {
      const msg =
        err instanceof ApiClientError ? err.message : 'Gagal menyimpan pengaturan target SBU.';
      showToast({ title: 'Gagal menyimpan', description: msg, tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const totalHc = rows.reduce((s, r) => s + r.hcCount, 0);
  const totalAktSampling = rows.reduce((s, r) => s + r.aktivasiTargetSampling, 0);
  const totalGangSampling = rows.reduce((s, r) => s + r.gangguanTargetSampling, 0);
  const totalAktSucc = rows.reduce((s, r) => s + r.aktivasiTargetSuccessCall, 0);
  const totalGangSucc = rows.reduce((s, r) => s + r.gangguanTargetSuccessCall, 0);
  const totalCombSucc = rows.reduce((s, r) => s + r.combinedTargetSuccessCall, 0);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Atur Target SBU dan Akumulasi MyICON+"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-5"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <SlidersHorizontal className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-text-primary sm:text-base">
                Atur Target Sampling SBU &amp; Baseline MyICON+
              </h2>
              <p className="text-[11px] text-text-secondary">
                Default mandatory mengikuti standar 200 Aktivasi + 200 Gangguan (Total 400) &amp;
                Target Success Call 27.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengaturan target SBU"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-text-primary"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-border bg-slate-50/70 p-3.5">
            <div>
              <label
                htmlFor="sbu-myicon-baseline"
                className="mb-1 block text-xs font-semibold text-text-primary"
              >
                Akumulasi Awal Akun Pelanggan Terhubung MyICON+
              </label>
              <input
                id="sbu-myicon-baseline"
                type="number"
                min={0}
                value={baseline}
                onChange={(e) => setBaseline(Math.max(0, Math.round(Number(e.target.value) || 0)))}
                className="h-9 w-44 rounded-lg border border-border bg-white px-3 text-xs font-semibold tabular-nums text-text-primary focus:border-primary focus:outline-hidden"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleRecalculateByHc}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-medium text-text-primary hover:bg-slate-50"
              >
                <Calculator className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>Hitung Target dari HC</span>
              </button>
              <button
                type="button"
                onClick={handleResetMandatory}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-border bg-white px-3 text-xs font-medium text-text-secondary hover:bg-slate-50 hover:text-text-primary"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Mandatory Gambar</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-border bg-slate-50 text-[11px] font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">SBU</th>
                  <th className="px-2.5 py-2.5 text-right">HC</th>
                  <th className="px-2 py-2.5 text-right">% HC</th>
                  <th className="px-2.5 py-2.5 text-right">Sampling Akt</th>
                  <th className="px-2.5 py-2.5 text-right">Sampling Gg</th>
                  <th className="px-2.5 py-2.5 text-right">Succ Akt</th>
                  <th className="px-2.5 py-2.5 text-right">Succ Gg</th>
                  <th className="px-3 py-2.5 text-right">Succ Gab</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map((r, idx) => {
                  const pct = totalHc > 0 ? Math.round((r.hcCount / totalHc) * 100) : 0;
                  return (
                    <tr key={r.sbu} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 font-medium text-text-primary whitespace-nowrap">
                        {r.sbu}
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`HC ${r.sbu}`}
                          value={r.hcCount}
                          onChange={(e) => updateRowField(idx, 'hcCount', e.target.value)}
                          className="h-8 w-24 rounded border border-border bg-white px-2 text-right text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2.5 py-2 text-right text-text-secondary tabular-nums">
                        {pct}%
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Target Sampling Aktivasi ${r.sbu}`}
                          value={r.aktivasiTargetSampling}
                          onChange={(e) =>
                            updateRowField(idx, 'aktivasiTargetSampling', e.target.value)
                          }
                          className="h-8 w-16 rounded border border-border bg-white px-2 text-right text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Target Sampling Gangguan ${r.sbu}`}
                          value={r.gangguanTargetSampling}
                          onChange={(e) =>
                            updateRowField(idx, 'gangguanTargetSampling', e.target.value)
                          }
                          className="h-8 w-16 rounded border border-border bg-white px-2 text-right text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Target Success Call Aktivasi ${r.sbu}`}
                          value={r.aktivasiTargetSuccessCall}
                          onChange={(e) =>
                            updateRowField(idx, 'aktivasiTargetSuccessCall', e.target.value)
                          }
                          className="h-8 w-14 rounded border border-border bg-white px-2 text-right text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-2 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Target Success Call Gangguan ${r.sbu}`}
                          value={r.gangguanTargetSuccessCall}
                          onChange={(e) =>
                            updateRowField(idx, 'gangguanTargetSuccessCall', e.target.value)
                          }
                          className="h-8 w-14 rounded border border-border bg-white px-2 text-right text-xs tabular-nums"
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Target Success Call Gabungan ${r.sbu}`}
                          value={r.combinedTargetSuccessCall}
                          onChange={(e) =>
                            updateRowField(idx, 'combinedTargetSuccessCall', e.target.value)
                          }
                          className="h-8 w-14 rounded border border-border bg-white px-2 text-right text-xs tabular-nums"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot className="border-t-2 border-border bg-slate-100/80 font-bold text-text-primary tabular-nums">
                <tr>
                  <td className="px-3 py-2">Total</td>
                  <td className="px-2.5 py-2 text-right">{formatNumber(totalHc)}</td>
                  <td className="px-2.5 py-2 text-right">100%</td>
                  <td className="px-2.5 py-2 text-right">{formatNumber(totalAktSampling)}</td>
                  <td className="px-2.5 py-2 text-right">{formatNumber(totalGangSampling)}</td>
                  <td className="px-2.5 py-2 text-right">{formatNumber(totalAktSucc)}</td>
                  <td className="px-2.5 py-2 text-right">{formatNumber(totalGangSucc)}</td>
                  <td className="px-3 py-2 text-right">{formatNumber(totalCombSucc)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-lg border border-border bg-white px-4 text-xs font-medium text-text-secondary hover:bg-slate-100"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{saving ? 'Menyimpan…' : 'Simpan Target SBU'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

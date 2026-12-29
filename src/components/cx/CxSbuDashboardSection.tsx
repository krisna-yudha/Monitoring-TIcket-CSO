import { useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import type {
  CxDashboardSummary,
  CxSbuTargetConfig,
} from '../../types/spreadsheet';
import { formatNumber } from '../../utils/formatters';
import { CxSbuTargetsModal } from './CxSbuTargetsModal';

type SbuTabKey = 'combined' | 'aktivasi' | 'gangguan';

interface CxSbuDashboardSectionProps {
  summary: CxDashboardSummary;
  allowEditTargets?: boolean;
  onTargetsUpdated?: () => void;
}

const TAB_LABELS: Array<{ id: SbuTabKey; label: string; title: string }> = [
  { id: 'combined', label: 'Aktivasi & Gangguan', title: 'AKTIVASI & GANGGUAN' },
  { id: 'aktivasi', label: 'Aktivasi', title: 'AKTIVASI' },
  { id: 'gangguan', label: 'Gangguan', title: 'GANGGUAN' },
];

/**
 * Displays the SBU sampling targets (white neutral columns) alongside actual call & final-survey
 * achievement (highlighted blue columns) across Aktivasi, Gangguan, and Combined tabs.
 */
export function CxSbuDashboardSection({
  summary,
  allowEditTargets = false,
  onTargetsUpdated,
}: CxSbuDashboardSectionProps) {
  const [activeTab, setActiveTab] = useState<SbuTabKey>('combined');
  const [settingsOpen, setSettingsOpen] = useState(false);

  if (!summary.sbuReport) {
    return null;
  }

  const section = summary.sbuReport[activeTab];
  const activeMeta = TAB_LABELS.find((t) => t.id === activeTab)!;

  return (
    <section
      aria-label="Monitoring target sampling dan pencapaian per SBU"
      className="rounded-xl border border-border bg-white shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-text-primary">
              Rekap Target &amp; Pencapaian SBU — {activeMeta.title}
            </h3>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
              Target Sampling: {formatNumber(section.targetHarian)}
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
              Target Success Call: {formatNumber(section.targetSuccessCall)}
            </span>
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
              Total HC: {formatNumber(section.totalHc)}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-text-secondary">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-xs border border-slate-300 bg-white" aria-hidden="true" />
              <span>Kolom Putih: Ketentuan Target Mandatory</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-xs border border-cyan-500 bg-cyan-500/20" aria-hidden="true" />
              <span>Kolom Biru: Data Hasil Kerja Agen CX</span>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5">
            {TAB_LABELS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  activeTab === tab.id
                    ? 'bg-white text-text-primary shadow-xs'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {allowEditTargets && summary.sbuTargets ? (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 text-xs font-medium text-text-primary hover:bg-slate-50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>Atur Target SBU</span>
            </button>
          ) : null}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-border text-[11px] font-semibold">
              <th className="bg-white px-3.5 py-2.5 text-slate-700">SBU</th>
              <th className="bg-white px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                HC Januari
              </th>
              <th className="bg-white px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                Persentase HC
              </th>
              <th className="bg-white px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                Target Sampling
              </th>
              <th className="border-x border-cyan-200 bg-cyan-600/15 px-3 py-2.5 text-right text-cyan-950 whitespace-nowrap">
                Pencapaian Call
              </th>
              <th className="bg-white px-3 py-2.5 text-right text-slate-700 whitespace-nowrap">
                Target Success Call
              </th>
              <th className="border-x border-cyan-200 bg-cyan-600/15 px-3 py-2.5 text-right text-cyan-950 whitespace-nowrap">
                Pencapaian Success Call
              </th>
              <th className="bg-white px-3.5 py-2.5 text-right text-slate-700 whitespace-nowrap">
                Persentase Success Call
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {section.rows.map((row) => (
              <tr key={row.sbu} className="hover:bg-slate-50/70">
                <td className="bg-white px-3.5 py-2 font-medium text-text-primary whitespace-nowrap">
                  {row.sbu}
                </td>
                <td className="bg-white px-3 py-2 text-right text-slate-700">
                  {formatNumber(row.hcCount)}
                </td>
                <td className="bg-white px-3 py-2 text-right text-slate-700">
                  {row.hcPct}%
                </td>
                <td className="bg-white px-3 py-2 text-right font-medium text-text-primary">
                  {formatNumber(row.targetSampling)}
                </td>
                <td className="border-x border-cyan-200/80 bg-cyan-50/75 px-3 py-2 text-right font-bold text-cyan-950">
                  {formatNumber(row.pencapaianCall)}
                </td>
                <td className="bg-white px-3 py-2 text-right text-slate-700">
                  {formatNumber(row.targetSuccessCall)}
                </td>
                <td className="border-x border-cyan-200/80 bg-cyan-50/75 px-3 py-2 text-right font-bold text-cyan-950">
                  {formatNumber(row.pencapaianSuccessCall)}
                </td>
                <td className="bg-white px-3.5 py-2 text-right font-semibold text-text-primary">
                  {row.successCallPct}%
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-border font-bold tabular-nums">
            <tr>
              <td className="bg-slate-50 px-3.5 py-2.5 text-text-primary">Total</td>
              <td className="bg-slate-50 px-3 py-2.5 text-right text-text-primary">
                {formatNumber(section.totals.hcCount)}
              </td>
              <td className="bg-slate-50 px-3 py-2.5 text-right text-text-primary">
                {section.totals.hcPct}%
              </td>
              <td className="bg-slate-50 px-3 py-2.5 text-right text-text-primary">
                {formatNumber(section.totals.targetSampling)}
              </td>
              <td className="border-x border-cyan-300 bg-cyan-600/20 px-3 py-2.5 text-right text-cyan-950">
                {formatNumber(section.totals.pencapaianCall)}
              </td>
              <td className="bg-slate-50 px-3 py-2.5 text-right text-text-primary">
                {formatNumber(section.totals.targetSuccessCall)}
              </td>
              <td className="border-x border-cyan-300 bg-cyan-600/20 px-3 py-2.5 text-right text-cyan-950">
                {formatNumber(section.totals.pencapaianSuccessCall)}
              </td>
              <td className="bg-slate-50 px-3.5 py-2.5 text-right text-text-primary">
                {section.totals.successCallPct}%
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {summary.sbuTargets ? (
        <CxSbuTargetsModal
          open={settingsOpen}
          initialConfig={summary.sbuTargets}
          onClose={() => setSettingsOpen(false)}
          onSaved={(_updated: CxSbuTargetConfig) => {
            onTargetsUpdated?.();
          }}
        />
      ) : null}
    </section>
  );
}

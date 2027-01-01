import { useState } from 'react';
import type {
  CxDashboardSummary,
  CxMyIconTrendSummary,
} from '../../types/spreadsheet';
import { formatNumber } from '../../utils/formatters';

interface DonutSegment {
  id: string;
  label: string;
  value: number;
  color: string;
  badgeBg: string;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function describeArcSegment(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = Math.min(359.99, endAngle - startAngle);
  const adjustedEnd = startAngle + sweep;
  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, adjustedEnd);
  const p3 = polarToCartesian(cx, cy, rInner, adjustedEnd);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);
  const largeArc = sweep > 180 ? 1 : 0;

  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export function CxPipelineDonutChart({ summary }: { summary: CxDashboardSummary | null }) {
  const [chartMode, setChartMode] = useState<'status' | 'conformity'>('status');
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const statusSegments: DonutSegment[] = [
    {
      id: 'completed',
      label: 'Selesai Call',
      value: summary?.completedCount ?? 0,
      color: '#16A34A',
      badgeBg: 'bg-emerald-50 text-success',
    },
    {
      id: 'callback',
      label: 'Callback',
      value: summary?.callbackCount ?? 0,
      color: '#D97706',
      badgeBg: 'bg-amber-50 text-warning',
    },
    {
      id: 'disconnected',
      label: 'Tidak Terhubung',
      value: summary?.disconnectedCount ?? 0,
      color: '#E11D48',
      badgeBg: 'bg-rose-50 text-rose-700',
    },
    {
      id: 'pending',
      label: 'Belum Call',
      value: summary?.pendingCount ?? 0,
      color: '#2563EB',
      badgeBg: 'bg-blue-50 text-primary',
    },
    {
      id: 'unassigned',
      label: 'Pool Belum Bagi',
      value: summary?.totalUnassigned ?? 0,
      color: '#94A3B8',
      badgeBg: 'bg-slate-100 text-slate-600',
    },
    {
      id: 'eliminated',
      label: 'Tereliminasi',
      value: summary?.totalEliminated ?? 0,
      color: '#CBD5E1',
      badgeBg: 'bg-slate-100 text-slate-500',
    },
  ];

  const unconfirmedCount = Math.max(
    0,
    (summary?.totalDistributed ?? 0) -
      (summary?.sesuaiCount ?? 0) -
      (summary?.tidakSesuaiCount ?? 0),
  );

  const conformitySegments: DonutSegment[] = [
    {
      id: 'sesuai',
      label: 'Sesuai',
      value: summary?.sesuaiCount ?? 0,
      color: '#16A34A',
      badgeBg: 'bg-emerald-50 text-success',
    },
    {
      id: 'tidak_sesuai',
      label: 'Tidak Sesuai',
      value: summary?.tidakSesuaiCount ?? 0,
      color: '#DC2626',
      badgeBg: 'bg-red-50 text-danger',
    },
    {
      id: 'belum',
      label: 'Belum Terkonfirmasi',
      value: unconfirmedCount,
      color: '#CBD5E1',
      badgeBg: 'bg-slate-100 text-slate-600',
    },
  ];

  const segments = chartMode === 'status' ? statusSegments : conformitySegments;
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const nonZero = segments.filter((s) => s.value > 0);
  const activeSeg = nonZero.find((s) => s.id === hoveredId) ?? null;

  let currentAngle = 0;
  const arcs = nonZero.map((seg) => {
    const sliceAngle = total > 0 ? (seg.value / total) * 360 : 0;
    const path = describeArcSegment(100, 100, 84, 54, currentAngle, currentAngle + sliceAngle);
    currentAngle += sliceAngle;
    return { ...seg, path, pct: total > 0 ? Math.round((seg.value / total) * 100) : 0 };
  });

  return (
    <section
      aria-label="Diagram distribusi status CX"
      className="flex flex-col justify-between rounded-xl border border-border bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text-primary">Komposisi Tiket</h3>
        <div className="inline-flex rounded-lg border border-border bg-slate-50 p-0.5">
          <button
            type="button"
            onClick={() => {
              setChartMode('status');
              setHoveredId(null);
            }}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              chartMode === 'status'
                ? 'bg-white text-text-primary shadow-xs'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            Status Alur
          </button>
          <button
            type="button"
            onClick={() => {
              setChartMode('conformity');
              setHoveredId(null);
            }}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
              chartMode === 'conformity'
                ? 'bg-white text-text-primary shadow-xs'
                : 'text-text-secondary hover:text-text-primary'
            }`}
          >
            Kesesuaian
          </button>
        </div>
      </div>

      <div className="my-3 flex flex-col items-center gap-4 sm:flex-row">
        <div className="relative h-44 w-44 shrink-0">
          <svg viewBox="0 0 200 200" className="h-full w-full" role="img" aria-label="Donut chart status CX">
            {total === 0 ? (
              <circle
                cx="100"
                cy="100"
                r="69"
                fill="none"
                stroke="#E2E8F0"
                strokeWidth="30"
              />
            ) : (
              arcs.map((arc) => {
                const isActive = hoveredId === arc.id;
                return (
                  <path
                    key={arc.id}
                    d={arc.path}
                    fill={arc.color}
                    opacity={hoveredId && !isActive ? 0.45 : 1}
                    transform={isActive ? 'translate(100 100) scale(1.04) translate(-100 -100)' : undefined}
                    className="cursor-pointer transition-all duration-150"
                    onMouseEnter={() => setHoveredId(arc.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onClick={() => setHoveredId((prev) => (prev === arc.id ? null : arc.id))}
                  />
                );
              })
            )}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-xl font-bold text-text-primary tabular-nums">
              {activeSeg ? formatNumber(activeSeg.value) : formatNumber(total)}
            </span>
            <span className="max-w-24 truncate text-[11px] font-medium text-text-secondary">
              {activeSeg
                ? `${activeSeg.label} (${total > 0 ? Math.round((activeSeg.value / total) * 100) : 0}%)`
                : chartMode === 'status'
                  ? 'Total Tiket'
                  : 'Terdistribusi'}
            </span>
          </div>
        </div>

        <div className="w-full flex-1 space-y-1.5">
          {segments.map((seg) => {
            const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
            const isActive = hoveredId === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onMouseEnter={() => setHoveredId(seg.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => setHoveredId((prev) => (prev === seg.id ? null : seg.id))}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  isActive ? 'bg-slate-100' : 'hover:bg-slate-50'
                }`}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: seg.color }}
                    aria-hidden="true"
                  />
                  <span className="truncate font-medium text-text-primary">{seg.label}</span>
                </span>
                <span className="shrink-0 font-semibold text-text-primary tabular-nums">
                  {formatNumber(seg.value)}{' '}
                  <span className="text-[11px] font-normal text-text-secondary">({pct}%)</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function CxServiceComparisonChart({ summary }: { summary: CxDashboardSummary | null }) {
  const [hoveredKey, setHoveredKey] = useState<'keluhan' | 'new_activation' | null>(null);

  const items = [
    {
      key: 'keluhan' as const,
      label: 'Keluhan',
      total: summary?.keluhanStats.total ?? 0,
      completed: summary?.keluhanStats.completed ?? 0,
      sesuai: summary?.keluhanStats.sesuai ?? 0,
      tidakSesuai: summary?.keluhanStats.tidakSesuai ?? 0,
    },
    {
      key: 'new_activation' as const,
      label: 'New Activation',
      total: summary?.newActivationStats.total ?? 0,
      completed: summary?.newActivationStats.completed ?? 0,
      sesuai: summary?.newActivationStats.sesuai ?? 0,
      tidakSesuai: summary?.newActivationStats.tidakSesuai ?? 0,
    },
  ];

  const maxTotal = Math.max(1, ...items.map((i) => i.total));

  return (
    <section
      aria-label="Diagram perbandingan Keluhan dan New Activation"
      className="flex flex-col justify-between rounded-xl border border-border bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-text-primary">Keluhan vs New Activation</h3>
        <div className="flex items-center gap-3 text-[11px] text-text-secondary">
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />
            Sesuai
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
            Tidak Sesuai
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-full bg-slate-300" aria-hidden="true" />
            Belum
          </span>
        </div>
      </div>

      <div className="my-3 space-y-4">
        {items.map((item) => {
          const pending = Math.max(0, item.total - item.sesuai - item.tidakSesuai);
          const confirmed = item.sesuai + item.tidakSesuai;
          const sesuaiRate = confirmed > 0 ? Math.round((item.sesuai / confirmed) * 100) : 0;

          const barScale = (item.total / maxTotal) * 100;
          const sesuaiW = item.total > 0 ? (item.sesuai / item.total) * 100 : 0;
          const tidakW = item.total > 0 ? (item.tidakSesuai / item.total) * 100 : 0;
          const pendingW = Math.max(0, 100 - sesuaiW - tidakW);

          return (
            <div
              key={item.key}
              onMouseEnter={() => setHoveredKey(item.key)}
              onMouseLeave={() => setHoveredKey(null)}
              className={`rounded-lg border p-3 transition-colors ${
                hoveredKey === item.key ? 'border-primary/40 bg-primary/3' : 'border-border bg-background/50'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-text-primary">{item.label}</span>
                <div className="flex items-center gap-2 tabular-nums">
                  <span className="text-text-secondary">
                    <strong className="text-text-primary">{formatNumber(item.total)}</strong> form
                  </span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-success">
                    {sesuaiRate}% Sesuai
                  </span>
                </div>
              </div>

              <div className="mt-2.5 h-4 w-full overflow-hidden rounded-full bg-slate-100">
                {item.total > 0 ? (
                  <div
                    className="flex h-full overflow-hidden rounded-full transition-all duration-300"
                    style={{ width: `${Math.max(6, barScale)}%` }}
                  >
                    {sesuaiW > 0 ? (
                      <div
                        className="h-full bg-success"
                        style={{ width: `${sesuaiW}%` }}
                        title={`Sesuai: ${item.sesuai}`}
                      />
                    ) : null}
                    {tidakW > 0 ? (
                      <div
                        className="h-full bg-danger"
                        style={{ width: `${tidakW}%` }}
                        title={`Tidak Sesuai: ${item.tidakSesuai}`}
                      />
                    ) : null}
                    {pendingW > 0 ? (
                      <div
                        className="h-full bg-slate-300"
                        style={{ width: `${pendingW}%` }}
                        title={`Belum Terkonfirmasi: ${pending}`}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>

              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-text-secondary tabular-nums">
                <span>
                  Selesai: <strong className="text-text-primary">{formatNumber(item.completed)}</strong>
                </span>
                <span>
                  Sesuai: <strong className="text-success">{formatNumber(item.sesuai)}</strong>
                </span>
                <span>
                  Tidak Sesuai: <strong className="text-danger">{formatNumber(item.tidakSesuai)}</strong>
                </span>
                <span>
                  Belum: <strong className="text-text-primary">{formatNumber(pending)}</strong>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function CxAgentWorkloadChart({ summary }: { summary: CxDashboardSummary | null }) {
  const agents = summary?.agents ?? [];
  const [selectedAgentId, setSelectedAgentId] = useState<string>('all');
  const [barScope, setBarScope] = useState<'outcome' | 'all'>('outcome');
  const [hoveredRingId, setHoveredRingId] = useState<string | null>(null);
  const [hoveredBarId, setHoveredBarId] = useState<string | null>(null);

  if (agents.length === 0) return null;

  const effectiveSelectedId =
    agents.length === 1
      ? agents[0]!.id
      : selectedAgentId !== 'all' && agents.some((a) => a.id === selectedAgentId)
        ? selectedAgentId
        : 'all';

  const focusedAgents =
    effectiveSelectedId === 'all'
      ? agents
      : agents.filter((a) => a.id === effectiveSelectedId);

  const agg = focusedAgents.reduce(
    (acc, a) => ({
      total: acc.total + a.totalAssignedCount,
      pending: acc.pending + a.pendingCount,
      callback: acc.callback + a.callbackCount,
      disconnected: acc.disconnected + a.disconnectedCount,
      completed: acc.completed + a.completedCount,
      sesuai: acc.sesuai + a.sesuaiCount,
      tidakSesuai: acc.tidakSesuai + a.tidakSesuaiCount,
    }),
    {
      total: 0,
      pending: 0,
      callback: 0,
      disconnected: 0,
      completed: 0,
      sesuai: 0,
      tidakSesuai: 0,
    },
  );

  const focusedAgent = focusedAgents.length === 1 ? focusedAgents[0]! : null;

  // Left Radial Ring segments (mutually exclusive queue statuses summing to agg.total)
  const ringSegments: DonutSegment[] = [
    {
      id: 'completed',
      label: 'Selesai',
      value: agg.completed,
      color: '#16A34A',
      badgeBg: 'bg-emerald-50 text-success',
    },
    {
      id: 'callback',
      label: 'Callback',
      value: agg.callback,
      color: '#D97706',
      badgeBg: 'bg-amber-50 text-warning',
    },
    {
      id: 'disconnected',
      label: 'Tidak Terhubung',
      value: agg.disconnected,
      color: '#E11D48',
      badgeBg: 'bg-rose-50 text-rose-700',
    },
    {
      id: 'pending',
      label: 'Belum Call',
      value: agg.pending,
      color: '#CBD5E1',
      badgeBg: 'bg-slate-100 text-slate-700',
    },
  ];

  const ringNonZero = ringSegments.filter((s) => s.value > 0);
  let ringAngle = 0;
  const ringArcs = ringNonZero.map((seg) => {
    const sweep = agg.total > 0 ? (seg.value / agg.total) * 360 : 0;
    const path = describeArcSegment(90, 90, 74, 49, ringAngle, ringAngle + sweep);
    ringAngle += sweep;
    return {
      ...seg,
      path,
      pct: agg.total > 0 ? Math.round((seg.value / agg.total) * 100) : 0,
    };
  });
  const activeRingSeg = ringArcs.find((s) => s.id === hoveredRingId) ?? null;
  const completedPct = agg.total > 0 ? Math.round((agg.completed / agg.total) * 100) : 0;

  // Right Interactive Vertical Column Chart metrics
  const outcomeBars = [
    { id: 'completed', label: 'Selesai', value: agg.completed, color: '#16A34A' },
    { id: 'sesuai', label: 'Sesuai', value: agg.sesuai, color: '#0D9488' },
    { id: 'tidak_sesuai', label: 'Tdk Sesuai', value: agg.tidakSesuai, color: '#DC2626' },
    { id: 'callback', label: 'Callback', value: agg.callback, color: '#D97706' },
    { id: 'disconnected', label: 'Tdk Terhubung', value: agg.disconnected, color: '#E11D48' },
  ];

  const allBars = [
    { id: 'total', label: 'Bucket', value: agg.total, color: '#2563EB' },
    { id: 'pending', label: 'Belum Call', value: agg.pending, color: '#64748B' },
    { id: 'completed', label: 'Selesai', value: agg.completed, color: '#16A34A' },
    { id: 'callback', label: 'Callback', value: agg.callback, color: '#D97706' },
    { id: 'disconnected', label: 'Tdk Terhubung', value: agg.disconnected, color: '#E11D48' },
  ];

  const bars = barScope === 'outcome' ? outcomeBars : allBars;
  const maxBarVal = Math.max(1, ...bars.map((b) => b.value));
  const activeBar = bars.find((b) => b.id === hoveredBarId) ?? null;

  // SVG chart coordinates
  const svgW = 520;
  const chartTop = 24;
  const chartBottom = 162;
  const chartHeight = chartBottom - chartTop;
  const plotLeft = 40;
  const plotRight = svgW - 12;
  const plotWidth = plotRight - plotLeft;
  const colSlotW = plotWidth / bars.length;
  const colW = Math.min(48, Math.max(28, colSlotW * 0.5));

  return (
    <div className="space-y-4 p-4">
      {/* Agent Selector Pills when multiple agents exist */}
      {agents.length > 1 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setSelectedAgentId('all');
              setHoveredRingId(null);
              setHoveredBarId(null);
            }}
            className={`inline-flex h-7.5 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
              effectiveSelectedId === 'all'
                ? 'border-primary bg-primary text-white shadow-2xs'
                : 'border-border bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span>Semua Tim ({agents.length})</span>
          </button>
          {agents.map((agent) => {
            const active = effectiveSelectedId === agent.id;
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => {
                  setSelectedAgentId(agent.id);
                  setHoveredRingId(null);
                  setHoveredBarId(null);
                }}
                className={`inline-flex h-7.5 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-primary bg-primary/10 text-blue-700'
                    : 'border-border bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    agent.isOnDuty ? 'bg-success' : 'bg-slate-400'
                  }`}
                  aria-hidden="true"
                />
                <span>{agent.name}</span>
                <span className="text-[11px] font-normal opacity-80 tabular-nums">
                  ({formatNumber(agent.completedCount)}/{formatNumber(agent.totalAssignedCount)})
                </span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Dual Interactive SVG Visualization */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Interactive Radial Gauge */}
        <div className="flex flex-col justify-between rounded-xl border border-border bg-background/40 p-3.5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-text-primary">
                {focusedAgent ? focusedAgent.name : 'Ringkasan Progres Tim'}
              </p>
              <p className="text-[11px] text-text-secondary">
                Bucket: <strong className="text-text-primary">{formatNumber(agg.total)}</strong> tiket
              </p>
            </div>
            {focusedAgent ? (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                  focusedAgent.isOnDuty
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-slate-100 text-text-secondary'
                }`}
              >
                {focusedAgent.isOnDuty ? 'Ready Akun' : 'Belum Ready'}
              </span>
            ) : null}
          </div>

          <div className="my-2 flex flex-col items-center gap-3 sm:flex-row">
            <div className="relative h-40 w-40 shrink-0">
              <svg
                viewBox="0 0 180 180"
                className="h-full w-full"
                role="img"
                aria-label="Diagram donat progres antrean agent CX"
              >
                {agg.total === 0 ? (
                  <circle
                    cx="90"
                    cy="90"
                    r="61.5"
                    fill="none"
                    stroke="#E2E8F0"
                    strokeWidth="25"
                  />
                ) : (
                  ringArcs.map((arc) => {
                    const isActive = hoveredRingId === arc.id;
                    return (
                      <path
                        key={arc.id}
                        d={arc.path}
                        fill={arc.color}
                        opacity={hoveredRingId && !isActive ? 0.4 : 1}
                        transform={
                          isActive
                            ? 'translate(90 90) scale(1.04) translate(-90 -90)'
                            : undefined
                        }
                        className="cursor-pointer transition-all duration-150"
                        onMouseEnter={() => setHoveredRingId(arc.id)}
                        onMouseLeave={() => setHoveredRingId(null)}
                        onClick={() =>
                          setHoveredRingId((prev) => (prev === arc.id ? null : arc.id))
                        }
                      >
                        <title>{`${arc.label}: ${arc.value}`}</title>
                      </path>
                    );
                  })
                )}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-lg font-bold text-text-primary tabular-nums">
                  {activeRingSeg ? formatNumber(activeRingSeg.value) : `${completedPct}%`}
                </span>
                <span className="max-w-24 truncate text-[10px] font-medium text-text-secondary">
                  {activeRingSeg
                    ? `${activeRingSeg.label} (${activeRingSeg.pct}%)`
                    : `${formatNumber(agg.completed)}/${formatNumber(agg.total)} Selesai`}
                </span>
              </div>
            </div>

            <div className="w-full flex-1 space-y-1">
              {ringSegments.map((seg) => {
                const isActive = hoveredRingId === seg.id;
                const pct = agg.total > 0 ? Math.round((seg.value / agg.total) * 100) : 0;
                return (
                  <button
                    key={seg.id}
                    type="button"
                    title={`${seg.label}: ${seg.value}`}
                    onMouseEnter={() => setHoveredRingId(seg.id)}
                    onMouseLeave={() => setHoveredRingId(null)}
                    onClick={() =>
                      setHoveredRingId((prev) => (prev === seg.id ? null : seg.id))
                    }
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] transition-colors ${
                      isActive ? 'bg-white shadow-2xs ring-1 ring-border' : 'hover:bg-white/80'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: seg.color }}
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-text-primary">{seg.label}</span>
                    </span>
                    <span className="shrink-0 font-semibold text-text-primary tabular-nums">
                      {formatNumber(seg.value)}{' '}
                      <span className="font-normal text-text-secondary">({pct}%)</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Interactive Vertical SVG Column Chart */}
        <div className="flex flex-col justify-between rounded-xl border border-border bg-background/40 p-3.5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              {activeBar ? (
                <div className="flex items-center gap-1.5 text-xs">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: activeBar.color }}
                    aria-hidden="true"
                  />
                  <span className="font-bold text-text-primary">{activeBar.label}:</span>
                  <span className="font-semibold text-primary tabular-nums">
                    {formatNumber(activeBar.value)} tiket
                  </span>
                  <span className="text-[11px] text-text-secondary tabular-nums">
                    ({agg.total > 0 ? Math.round((activeBar.value / agg.total) * 100) : 0}% dari bucket)
                  </span>
                </div>
              ) : (
                <p className="text-xs font-semibold text-text-primary">
                  Grafik Kolom Aktivitas Call
                  <span className="ml-1.5 text-[11px] font-normal text-text-secondary">
                    (arahkan atau klik batang grafik)
                  </span>
                </p>
              )}
            </div>

            <div className="inline-flex rounded-lg border border-border bg-white p-0.5">
              <button
                type="button"
                onClick={() => {
                  setBarScope('outcome');
                  setHoveredBarId(null);
                }}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  barScope === 'outcome'
                    ? 'bg-primary text-white'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                Hasil Call
              </button>
              <button
                type="button"
                onClick={() => {
                  setBarScope('all');
                  setHoveredBarId(null);
                }}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                  barScope === 'all'
                    ? 'bg-primary text-white'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                Semua (+ Belum Call)
              </button>
            </div>
          </div>

          <div className="mt-2 w-full">
            <svg
              viewBox={`0 0 ${svgW} 195`}
              className="h-48 w-full select-none"
              role="img"
              aria-label="Grafik batang vertikal aktivitas call agent CX"
            >
              {/* Horizontal dashed gridlines + Y ticks */}
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = chartBottom - ratio * chartHeight;
                const tickVal = Math.round(maxBarVal * ratio);
                return (
                  <g key={ratio}>
                    <line
                      x1={plotLeft}
                      y1={y}
                      x2={plotRight}
                      y2={y}
                      stroke={ratio === 0 ? '#CBD5E1' : '#E2E8F0'}
                      strokeDasharray={ratio === 0 ? undefined : '4 4'}
                      strokeWidth="1"
                    />
                    <text
                      x={plotLeft - 6}
                      y={y + 3.5}
                      textAnchor="end"
                      fill="#64748B"
                      fontSize="10"
                    >
                      {formatNumber(tickVal)}
                    </text>
                  </g>
                );
              })}

              {/* Interactive vertical column bars */}
              {bars.map((bar, idx) => {
                const centerX = plotLeft + colSlotW * idx + colSlotW / 2;
                const barX = centerX - colW / 2;
                const rawH = maxBarVal > 0 ? (bar.value / maxBarVal) * chartHeight : 0;
                const barH = bar.value > 0 ? Math.max(8, rawH) : 2;
                const barY = chartBottom - barH;
                const isActive = hoveredBarId === bar.id;
                const isDimmed = Boolean(hoveredBarId && !isActive);

                return (
                  <g
                    key={bar.id}
                    className="cursor-pointer"
                    onMouseEnter={() => setHoveredBarId(bar.id)}
                    onMouseLeave={() => setHoveredBarId(null)}
                    onClick={() =>
                      setHoveredBarId((prev) => (prev === bar.id ? null : bar.id))
                    }
                  >
                    <title>{`${bar.label}: ${bar.value}`}</title>
                    {/* Invisible/subtle full-height interactive column track */}
                    <rect
                      x={barX - 8}
                      y={chartTop - 16}
                      width={colW + 16}
                      height={chartHeight + 36}
                      rx={8}
                      fill={isActive ? '#EFF6FF' : 'transparent'}
                    />
                    {/* Actual bar */}
                    <rect
                      x={barX}
                      y={barY}
                      width={colW}
                      height={barH}
                      rx={bar.value > 0 ? 6 : 1}
                      fill={bar.color}
                      opacity={isDimmed ? 0.4 : 1}
                      className="transition-all duration-200"
                    />
                    {/* Value label above bar */}
                    <text
                      x={centerX}
                      y={barY - 6}
                      textAnchor="middle"
                      fill={isActive ? '#1D4ED8' : '#0F172A'}
                      fontSize="11.5"
                      fontWeight="700"
                    >
                      {formatNumber(bar.value)}
                    </text>
                    {/* X-axis label */}
                    <text
                      x={centerX}
                      y={chartBottom + 18}
                      textAnchor="middle"
                      fill={isActive ? '#1D4ED8' : '#475569'}
                      fontSize="10.5"
                      fontWeight={isActive ? '700' : '600'}
                    >
                      {bar.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Dual-axis combo bar + line chart matching the MyICON+ daily & cumulative account linkage chart:
 * Blue bars (left axis) = cumulative connected accounts; Red line (right axis) = daily connected accounts.
 */
export function CxMyIconAccumulationChart({
  trend,
}: {
  trend?: CxMyIconTrendSummary;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!trend || trend.points.length === 0) {
    return null;
  }

  const points = trend.points;
  const maxCumRaw = Math.max(5, ...points.map((p) => p.cumulativeConnected));
  const rawStep = maxCumRaw / 5;
  const leftStep =
    maxCumRaw <= 10
      ? Math.max(1, Math.ceil(rawStep))
      : maxCumRaw <= 50
        ? Math.ceil(rawStep / 5) * 5
        : maxCumRaw <= 250
          ? Math.ceil(rawStep / 10) * 10
          : maxCumRaw <= 1000
            ? Math.ceil(rawStep / 50) * 50
            : Math.ceil(rawStep / 500) * 500;
  const leftMax = leftStep * 5;

  const maxDailyRaw = Math.max(5, ...points.map((p) => p.dailyConnected));
  const rightStep = Math.max(1, Math.ceil(maxDailyRaw / 5));
  const rightMax = rightStep * 5;

  const chartW = Math.max(680, points.length * 92 + 120);
  const plotLeft = 56;
  const plotRight = chartW - 48;
  const plotTop = 34;
  const chartBottom = 216;
  const chartHeight = chartBottom - plotTop;
  const plotWidth = plotRight - plotLeft;
  const slotW = plotWidth / points.length;
  const barW = Math.min(54, Math.max(24, slotW * 0.56));

  const lineCoords = points.map((pt, idx) => {
    const cx = plotLeft + slotW * idx + slotW / 2;
    const cy =
      chartBottom - (rightMax > 0 ? (pt.dailyConnected / rightMax) * chartHeight : 0);
    return { cx, cy, pt, idx };
  });

  const polylineStr = lineCoords.map((p) => `${p.cx.toFixed(1)},${p.cy.toFixed(1)}`).join(' ');
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;
  const totalCallConnected =
    trend.totalCallConnected ?? points.reduce((sum, pt) => sum + pt.dailyConnected, 0);

  return (
    <section
      aria-label="Grafik pencapaian harian dan akumulasi akun pelanggan terhubung MyICON+"
      className="rounded-xl border border-border bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-center text-sm font-bold text-text-primary sm:text-left">
            Pencapaian Harian Akun Pelanggan Berhasil vs Akumulasi Pelanggan yang Terhubung
          </h3>
          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
            Baseline awal: <strong className="text-text-primary">{formatNumber(trend.baselineConnected)}</strong>{' '}
            • Total call terhubung: <strong className="text-rose-600">{formatNumber(totalCallConnected)}</strong>{' '}
            • Terhubung MyICON+ (form): <strong className="text-primary">+{formatNumber(trend.totalNewConnected)}</strong>{' '}
            • Total akumulasi: <strong className="text-primary">{formatNumber(trend.currentAccumulation)}</strong>
          </p>
        </div>

        {activePoint ? (
          <div className="rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-text-primary tabular-nums">
            {activePoint.label} • Call Terhubung:{' '}
            <strong className="text-rose-600">{formatNumber(activePoint.dailyConnected)}</strong> •
            Akumulasi MyICON+:{' '}
            <strong className="text-primary">{formatNumber(activePoint.cumulativeConnected)}</strong>
            {activePoint.dailyMyIconAdded !== undefined
              ? ` (+${formatNumber(activePoint.dailyMyIconAdded)} form)`
              : ''}
          </div>
        ) : null}
      </div>

      <div className="mt-3 overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartW} 252`}
          className="h-60 w-full min-w-155 select-none"
          role="img"
          aria-label="Grafik kombinasi harian dan akumulasi akun MyICON+ terhubung"
        >
          {/* Horizontal gridlines + dual Y-axis ticks */}
          {[0, 1, 2, 3, 4, 5].map((stepIdx) => {
            const ratio = stepIdx / 5;
            const y = chartBottom - ratio * chartHeight;
            const leftTick = leftStep * stepIdx;
            const rightTick = rightStep * stepIdx;
            return (
              <g key={stepIdx}>
                <line
                  x1={plotLeft}
                  y1={y}
                  x2={plotRight}
                  y2={y}
                  stroke={stepIdx === 0 ? '#94A3B8' : '#E2E8F0'}
                  strokeWidth={stepIdx === 0 ? '1.2' : '1'}
                />
                <text
                  x={plotLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="10.5"
                >
                  {leftTick}
                </text>
                <text
                  x={plotRight + 8}
                  y={y + 3.5}
                  textAnchor="start"
                  fill="#64748B"
                  fontSize="10.5"
                >
                  {rightTick}
                </text>
              </g>
            );
          })}

          {/* Blue Bars: Cumulative MyICON+ accounts from forms (left Y-axis) */}
          {points.map((pt, idx) => {
            const cx = plotLeft + slotW * idx + slotW / 2;
            const barX = cx - barW / 2;
            const rawH = leftMax > 0 ? (pt.cumulativeConnected / leftMax) * chartHeight : 0;
            const barH = pt.cumulativeConnected > 0 ? Math.max(4, rawH) : 0;
            const barY = chartBottom - barH;
            const lineY = lineCoords[idx]?.cy ?? chartBottom;
            const redLabelY = Math.max(16, lineY - 10);
            const insideTallBar = barH >= 24;
            const barLabelY = insideTallBar ? barY + 15 : Math.max(14, barY - 6);
            const labelsCollide = !insideTallBar && Math.abs(barLabelY - redLabelY) < 13;
            const isHovered = hoveredIdx === idx;
            return (
              <g
                key={pt.dateKey}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <title>
                  {`${pt.label}: Call terhubung ${pt.dailyConnected} | Akumulasi MyICON+ ${pt.cumulativeConnected}`}
                </title>
                <rect
                  x={barX}
                  y={barY}
                  width={barW}
                  height={barH}
                  rx={3}
                  fill={isHovered ? '#2563EB' : '#3B82F6'}
                  opacity={hoveredIdx !== null && !isHovered ? 0.72 : 1}
                />
                <text
                  x={labelsCollide ? cx - 10 : cx}
                  y={barLabelY}
                  textAnchor="middle"
                  fill={insideTallBar ? '#FFFFFF' : '#2563EB'}
                  fontSize="11.5"
                  fontWeight="700"
                >
                  {pt.cumulativeConnected}
                </text>
                <text
                  x={cx}
                  y={chartBottom + 18}
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="11"
                  fontWeight={isHovered ? '700' : '500'}
                >
                  {pt.label}
                </text>
              </g>
            );
          })}

          {/* Red Line: Daily connected calls to customers (right Y-axis) */}
          {lineCoords.length > 1 ? (
            <polyline
              fill="none"
              stroke="#EF4444"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylineStr}
              className="pointer-events-none"
            />
          ) : null}

          {/* Red point markers & white-halo labels */}
          {lineCoords.map(({ cx, cy, pt, idx }) => {
            const rawBarH =
              leftMax > 0 && pt.cumulativeConnected > 0
                ? Math.max(4, (pt.cumulativeConnected / leftMax) * chartHeight)
                : 0;
            const barY = chartBottom - rawBarH;
            const insideTallBar = rawBarH >= 24;
            const barLabelY = insideTallBar ? barY + 15 : Math.max(14, barY - 6);
            const labelY = Math.max(16, cy - 10);
            const labelsCollide = !insideTallBar && Math.abs(barLabelY - labelY) < 13;
            return (
              <g key={`dot-${pt.dateKey}`} className="pointer-events-none">
                <circle
                  cx={cx}
                  cy={cy}
                  r={hoveredIdx === idx ? 5.5 : 4.5}
                  fill="#EF4444"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <text
                  x={labelsCollide ? cx + 10 : cx}
                  y={labelY}
                  textAnchor="middle"
                  stroke="#FFFFFF"
                  strokeWidth="3.5"
                  paintOrder="stroke"
                  fill="#DC2626"
                  fontSize="12"
                  fontWeight="800"
                >
                  {pt.dailyConnected}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-center gap-5 text-xs text-text-primary">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="h-3 w-3 rounded-full bg-red-500" aria-hidden="true" />
          <span>Jumlah Akun Pelanggan Terhubung</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="h-3 w-3 rounded-xs bg-blue-500" aria-hidden="true" />
          <span>Akumulasi Akun Pelanggan Terhubung</span>
        </span>
      </div>
    </section>
  );
}

/**
 * Grouped daily vertical bar chart derived from call & form answers:
 * Blue = Connected customer calls (`dailyConnected`), Red = Satisfied (`puasMyIcon === 'Ya'`),
 * Yellow = Unsatisfied (`puasMyIcon === 'Tidak'`).
 */
export function CxMyIconSatisfactionChart({
  trend,
}: {
  trend?: CxMyIconTrendSummary;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  if (!trend || trend.points.length === 0) {
    return null;
  }

  const points = trend.points;
  const maxValRaw = Math.max(
    5,
    ...points.flatMap((p) => [
      p.dailyConnected,
      p.myIconSatisfied ?? 0,
      p.myIconUnsatisfied ?? 0,
    ]),
  );
  const rawStep = maxValRaw / 5;
  const yStep =
    maxValRaw <= 10
      ? Math.max(1, Math.ceil(rawStep))
      : maxValRaw <= 50
        ? Math.ceil(rawStep / 5) * 5
        : Math.ceil(rawStep / 10) * 10;
  const yMax = yStep * 5;

  const chartW = Math.max(680, points.length * 98 + 90);
  const plotLeft = 48;
  const plotRight = chartW - 24;
  const plotTop = 30;
  const chartBottom = 212;
  const chartHeight = chartBottom - plotTop;
  const slotW = (plotRight - plotLeft) / points.length;
  const subBarW = Math.min(20, Math.max(10, (slotW - 22) / 3));
  const subGap = 4;
  const groupW = subBarW * 3 + subGap * 2;

  const totalConnected =
    trend.totalCallConnected ?? points.reduce((sum, p) => sum + p.dailyConnected, 0);
  const totalSatisfied =
    trend.totalSatisfied ?? points.reduce((sum, p) => sum + (p.myIconSatisfied ?? 0), 0);
  const totalUnsatisfied =
    trend.totalUnsatisfied ?? points.reduce((sum, p) => sum + (p.myIconUnsatisfied ?? 0), 0);
  const activePoint = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;

  return (
    <section
      aria-label="Grafik jumlah pelanggan terhubung vs kepuasan MyICON+"
      className="rounded-xl border border-border bg-white p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-center text-sm font-bold text-text-primary sm:text-left">
            Jumlah pelanggan yang terhubung, Puas Menggunakan MyIcon+, dan Tidak Puas Menggunakan MyIcon+
          </h3>
          <p className="mt-0.5 text-[11px] text-text-secondary tabular-nums">
            Terhubung: <strong className="text-primary">{formatNumber(totalConnected)}</strong>{' '}
            • Puas MyICON+: <strong className="text-rose-600">{formatNumber(totalSatisfied)}</strong>{' '}
            • Tidak Puas MyICON+: <strong className="text-amber-600">{formatNumber(totalUnsatisfied)}</strong>
            {(trend.ratingSurveyTotal ?? 0) > 0 || (trend.voipTotalRespondensi ?? 0) > 0 ? (
              <>
                {' • '}
                <span>
                  Rating MyICON+ &amp; VoIP:{' '}
                  <strong className="text-text-primary">
                    {formatNumber(trend.ratingSurveyTotal ?? 0)}
                  </strong>{' '}
                  call (Pengguna VoIP:{' '}
                  <strong className="text-blue-700">
                    {formatNumber(trend.voipTotalRespondensi ?? 0)}
                  </strong>{' '}
                  • Puas:{' '}
                  <strong className="text-emerald-700">
                    {formatNumber(trend.voipSatisfiedTotal ?? 0)}
                  </strong>
                  {' • '}Tidak Puas:{' '}
                  <strong className="text-rose-700">
                    {formatNumber(trend.voipUnsatisfiedTotal ?? 0)}
                  </strong>
                  )
                </span>
              </>
            ) : null}
          </p>
        </div>

        {activePoint ? (
          <div className="rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1 text-[11px] font-medium text-text-primary tabular-nums">
            {activePoint.label} • Terhubung:{' '}
            <strong className="text-primary">{formatNumber(activePoint.dailyConnected)}</strong> •
            Puas:{' '}
            <strong className="text-rose-600">
              {formatNumber(activePoint.myIconSatisfied ?? 0)}
            </strong>{' '}
            • Tidak Puas:{' '}
            <strong className="text-amber-600">
              {formatNumber(activePoint.myIconUnsatisfied ?? 0)}
            </strong>
          </div>
        ) : null}
      </div>

      <div className="mt-3 overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartW} 248`}
          className="h-60 w-full min-w-155 select-none"
          role="img"
          aria-label="Grafik batang berkelompok pelanggan terhubung, puas, dan tidak puas MyICON+"
        >
          {[0, 1, 2, 3, 4, 5].map((stepIdx) => {
            const ratio = stepIdx / 5;
            const y = chartBottom - ratio * chartHeight;
            const tick = yStep * stepIdx;
            return (
              <g key={stepIdx}>
                <line
                  x1={plotLeft}
                  y1={y}
                  x2={plotRight}
                  y2={y}
                  stroke={stepIdx === 0 ? '#94A3B8' : '#E2E8F0'}
                  strokeWidth={stepIdx === 0 ? '1.2' : '1'}
                />
                <text
                  x={plotLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fill="#64748B"
                  fontSize="10.5"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {points.map((pt, idx) => {
            const slotCenter = plotLeft + slotW * idx + slotW / 2;
            const groupStart = slotCenter - groupW / 2;
            const isHovered = hoveredIdx === idx;
            const bars = [
              {
                key: 'connected',
                value: pt.dailyConnected,
                fill: '#3B82F6',
                textFill: '#2563EB',
                x: groupStart,
              },
              {
                key: 'satisfied',
                value: pt.myIconSatisfied ?? 0,
                fill: '#EF4444',
                textFill: '#DC2626',
                x: groupStart + subBarW + subGap,
              },
              {
                key: 'unsatisfied',
                value: pt.myIconUnsatisfied ?? 0,
                fill: '#FACC15',
                textFill: '#CA8A04',
                x: groupStart + (subBarW + subGap) * 2,
              },
            ];

            return (
              <g
                key={pt.dateKey}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <title>
                  {`${pt.label}: Terhubung ${pt.dailyConnected}, Puas ${pt.myIconSatisfied ?? 0}, Tidak Puas ${pt.myIconUnsatisfied ?? 0}`}
                </title>
                <rect
                  x={groupStart - 6}
                  y={plotTop - 16}
                  width={groupW + 12}
                  height={chartHeight + 22}
                  rx={6}
                  fill={isHovered ? '#F8FAFC' : 'transparent'}
                />
                {bars.map((b) => {
                  const rawH = yMax > 0 ? (b.value / yMax) * chartHeight : 0;
                  const barH = b.value > 0 ? Math.max(4, rawH) : 0;
                  const barY = chartBottom - barH;
                  return (
                    <g key={b.key}>
                      {barH > 0 ? (
                        <rect
                          x={b.x}
                          y={barY}
                          width={subBarW}
                          height={barH}
                          rx={2}
                          fill={b.fill}
                          opacity={hoveredIdx !== null && !isHovered ? 0.65 : 1}
                        />
                      ) : null}
                      <text
                        x={b.x + subBarW / 2}
                        y={Math.max(14, barY - 5)}
                        textAnchor="middle"
                        fill={b.textFill}
                        fontSize="11"
                        fontWeight="700"
                      >
                        {b.value}
                      </text>
                    </g>
                  );
                })}
                <text
                  x={slotCenter}
                  y={chartBottom + 18}
                  textAnchor="middle"
                  fill="#0F172A"
                  fontSize="11"
                  fontWeight={isHovered ? '700' : '500'}
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-1 flex flex-wrap items-center justify-center gap-5 text-xs text-text-primary">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="h-3 w-3 rounded-xs bg-blue-500" aria-hidden="true" />
          <span>Jumlah pelanggan yang terhubung</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="h-3 w-3 rounded-xs bg-red-500" aria-hidden="true" />
          <span>Puas Menggunakan MyIcon+</span>
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="h-3 w-3 rounded-xs bg-yellow-400" aria-hidden="true" />
          <span>Tidak Puas Menggunakan MyIcon+</span>
        </span>
      </div>
    </section>
  );
}

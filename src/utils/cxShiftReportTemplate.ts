import type {
  CxMyIconContactedMetricSource,
  CxShiftReportData,
} from '../types/spreadsheet';

export interface CxShiftReportFormOverrides {
  teamLabel: string;
  includeExistingSurvey: boolean;
  includeVoipSurvey: boolean;
  includeMyIconLinkage: boolean;
  includeMyIconSatisfaction: boolean;
  includeVoipDailySatisfaction: boolean;
  includeNotes: boolean;
  myIconContactedSource: CxMyIconContactedMetricSource;
  voipDailySuccess: number;
  voipDailyTotal: number;
  voipSinceDateLabel: string;
  voipCumulativeSuccess: number;
  voipCumulativeTotal: number;
  voipDailyOverrides: Record<string, { satisfied: number; unsatisfied: number }>;
  officerCount: number;
  notes: string[];
}

export const CX_SHIFT_NOTE_PRESETS = [
  'Pencapaian tidak maksimal karena adanya perbantuan inbound',
  'Pencapaian sesuai target shift tanpa kendala',
  'Kendala teknis sistem / jaringan saat jam operasional',
] as const;

export function formatIndoNumber(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return new Intl.NumberFormat('id-ID').format(safe);
}

export function getTodayWibDateKey(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const y = wib.getUTCFullYear();
  const m = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const d = String(wib.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createInitialOverridesFromReport(
  report: CxShiftReportData,
): CxShiftReportFormOverrides {
  const cfg = report.templateConfig;
  const voipDailyOverrides: Record<string, { satisfied: number; unsatisfied: number }> = {};
  for (const pt of report.dailyPoints) {
    if ((pt.voipSatisfiedCount ?? 0) > 0 || (pt.voipUnsatisfiedCount ?? 0) > 0) {
      voipDailyOverrides[pt.dateKey] = {
        satisfied: pt.voipSatisfiedCount ?? 0,
        unsatisfied: pt.voipUnsatisfiedCount ?? 0,
      };
    }
  }
  return {
    teamLabel: cfg.teamLabel || 'Tim Customer Experience CC ICONNET',
    includeExistingSurvey: cfg.includeExistingSurvey,
    includeVoipSurvey: cfg.includeVoipSurvey,
    includeMyIconLinkage: cfg.includeMyIconLinkage,
    includeMyIconSatisfaction: cfg.includeMyIconSatisfaction,
    includeVoipDailySatisfaction: cfg.includeVoipDailySatisfaction,
    includeNotes: cfg.includeNotes,
    myIconContactedSource: cfg.myIconContactedSource,
    voipDailySuccess: report.voipSurvey?.dailySuccess ?? 0,
    voipDailyTotal: report.voipSurvey?.dailyTotal ?? 0,
    voipSinceDateLabel: cfg.voipSinceDateLabel || '13 November 2024',
    voipCumulativeSuccess:
      (cfg.voipCumulativeSuccess ?? 0) + (report.voipSurvey?.cumulativeSuccess ?? 0),
    voipCumulativeTotal:
      (cfg.voipCumulativeTotal ?? 0) + (report.voipSurvey?.cumulativeTotal ?? 0),
    voipDailyOverrides,
    officerCount: report.officerCount,
    notes: [...(cfg.defaultNotes ?? [])],
  };
}

function formatDailyLines(
  points: CxShiftReportData['dailyPoints'],
  picker: (pt: CxShiftReportData['dailyPoints'][number]) => number,
): string[] {
  return points.map((pt) => `${pt.label} : ${formatIndoNumber(picker(pt))}`);
}

export function buildCxShiftReportText(
  report: CxShiftReportData,
  overrides: CxShiftReportFormOverrides,
): string {
  const blocks: string[] = [];
  const ex = report.existingSurvey;
  const scopeTag =
    report.scope === 'agent' && report.agentName ? ` (${report.agentName})` : '';

  if (overrides.includeExistingSurvey) {
    blocks.push(
      [
        `Berikut hasil Survei Kepuasan Pelanggan Existing${scopeTag} pada tanggal ${report.reportDateLabel}.`,
        '',
        `Success Call Aktivasi ${formatIndoNumber(ex.aktivasiSuccess)} dari ${formatIndoNumber(ex.aktivasiRespondensi)} respondensi.`,
        `Success Call Gangguan ${formatIndoNumber(ex.gangguanSuccess)} dari ${formatIndoNumber(ex.gangguanRespondensi)} Respondensi.`,
        `Hari ini total Success Call Aktivasi dan Gangguan ${formatIndoNumber(ex.totalSuccess)} dari ${formatIndoNumber(ex.totalRespondensi)} respondensi.`,
      ].join('\n'),
    );
  }

  if (overrides.includeVoipSurvey) {
    blocks.push(
      [
        `Berikut hasil Survei Kepuasan Pelanggan Survei MyICON+ mengenai kepuasan kualitas suara telepon digital (VoIP) pada tanggal ${report.reportDateLabel}.`,
        '',
        `Success Call VoIP ${formatIndoNumber(overrides.voipDailySuccess)} dari ${formatIndoNumber(overrides.voipDailyTotal)} respondensi`,
        `Total Success Call VoIP sejak ${overrides.voipSinceDateLabel || '13 November 2024'} sebanyak ${formatIndoNumber(overrides.voipCumulativeSuccess)} dari ${formatIndoNumber(overrides.voipCumulativeTotal)} respondensi.`,
      ].join('\n'),
    );
  }

  if (overrides.includeMyIconLinkage) {
    const teamName = overrides.teamLabel.trim() || 'Tim Customer Experience CC ICONNET';
    blocks.push(
      [
        `Berikut data untuk keberhasilan ${teamName}${scopeTag} yang memandu dan berhasil menghubungkan MyICON+ :`,
        '',
        ...formatDailyLines(report.dailyPoints, (pt) => pt.myIconLinkedCount),
      ].join('\n'),
    );
  }

  if (overrides.includeMyIconSatisfaction) {
    const pickContacted = (pt: CxShiftReportData['dailyPoints'][number]) =>
      overrides.myIconContactedSource === 'myicon_users'
        ? pt.myIconUserCount
        : pt.connectedCallCount;

    blocks.push(
      [
        `Berikut hasil survei kepuasan pelanggan MyICON+${scopeTag} pada tanggal ${report.reportDateLabel}.`,
        '',
        'Data Pelanggan yang menggunakan aplikasi MyICON+ yang telah dihubungi:',
        '',
        ...formatDailyLines(report.dailyPoints, pickContacted),
        '',
        'Data Pelanggan yang menggunakan aplikasi MyICON+ dan Menyatakan Puas:',
        '',
        ...formatDailyLines(report.dailyPoints, (pt) => pt.myIconSatisfiedCount),
        '',
        'Data Pelanggan yang menggunakan aplikasi MyICON+ dan Menyatakan Tidak Puas:',
        '',
        ...formatDailyLines(report.dailyPoints, (pt) => pt.myIconUnsatisfiedCount),
      ].join('\n'),
    );
  }

  if (overrides.includeVoipDailySatisfaction) {
    blocks.push(
      [
        'Data pelanggan yang menyatakan puas dengan kualitas suara (VoIP) MyICON+:',
        '',
        ...formatDailyLines(
          report.dailyPoints,
          (pt) =>
            overrides.voipDailyOverrides[pt.dateKey]?.satisfied ??
            pt.voipSatisfiedCount ??
            0,
        ),
        '',
        'Data pelanggan yang menyatakan tidak puas dengan kualitas suara (VoIP) :',
        '',
        ...formatDailyLines(
          report.dailyPoints,
          (pt) =>
            overrides.voipDailyOverrides[pt.dateKey]?.unsatisfied ??
            pt.voipUnsatisfiedCount ??
            0,
        ),
      ].join('\n'),
    );
  }

  if (overrides.includeNotes) {
    const noteLines: string[] = [];
    if (report.scope === 'agent' && report.agentName) {
      noteLines.push(
        `Note : Pada tanggal ${report.reportDateLabel}. Laporan Agent CX: ${report.agentName} (Tim terdapat ${formatIndoNumber(overrides.officerCount)} Customer Service Officer).`,
      );
    } else {
      noteLines.push(
        `Note : Pada tanggal ${report.reportDateLabel}. Tim CX terdapat ${formatIndoNumber(overrides.officerCount)} Customer Service Officer.`,
      );
    }
    for (const rawNote of overrides.notes) {
      const cleaned = rawNote.trim();
      if (!cleaned) continue;
      noteLines.push(
        /^note\s*:/i.test(cleaned) ? cleaned : `Note : ${cleaned}`,
      );
    }
    blocks.push(noteLines.join('\n\n'));
  }

  return blocks.join('\n\n');
}

export function buildShiftReportExportPayload(
  report: CxShiftReportData,
  overrides: CxShiftReportFormOverrides,
  renderedText: string,
) {
  const dailyRows = report.dailyPoints.map((pt) => {
    const contactedCount =
      overrides.myIconContactedSource === 'myicon_users'
        ? pt.myIconUserCount
        : pt.connectedCallCount;
    const voipDay = overrides.voipDailyOverrides[pt.dateKey];
    return {
      label: pt.label,
      myIconLinkedCount: pt.myIconLinkedCount,
      contactedCount,
      myIconSatisfiedCount: pt.myIconSatisfiedCount,
      myIconUnsatisfiedCount: pt.myIconUnsatisfiedCount,
      voipSatisfiedCount: voipDay?.satisfied ?? pt.voipSatisfiedCount ?? 0,
      voipUnsatisfiedCount: voipDay?.unsatisfied ?? pt.voipUnsatisfiedCount ?? 0,
    };
  });

  const firstLabel = report.dailyPoints[0]?.label ?? report.trendStartDate;
  const lastLabel =
    report.dailyPoints[report.dailyPoints.length - 1]?.label ?? report.trendEndDate;

  return {
    reportDateLabel: report.reportDateLabel,
    trendStartLabel: firstLabel,
    trendEndLabel: lastLabel,
    scopeLabel:
      report.scope === 'agent' && report.agentName
        ? `Agent: ${report.agentName}`
        : 'Tim CX (Gabungan)',
    teamLabel: overrides.teamLabel,
    officerCount: overrides.officerCount,
    existingSurvey: report.existingSurvey,
    voip: {
      enabled: overrides.includeVoipSurvey,
      dailySuccess: overrides.voipDailySuccess,
      dailyTotal: overrides.voipDailyTotal,
      sinceDateLabel: overrides.voipSinceDateLabel,
      cumulativeSuccess: overrides.voipCumulativeSuccess,
      cumulativeTotal: overrides.voipCumulativeTotal,
    },
    includeMyIconLinkage: overrides.includeMyIconLinkage,
    includeMyIconSatisfaction: overrides.includeMyIconSatisfaction,
    includeVoipDaily: overrides.includeVoipDailySatisfaction,
    myIconContactedSource: overrides.myIconContactedSource,
    dailyRows,
    notes: overrides.notes.map((n) => n.trim()).filter(Boolean),
    renderedText,
  };
}

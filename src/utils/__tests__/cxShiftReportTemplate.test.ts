import { describe, expect, it } from 'vitest';
import type { CxShiftReportData } from '../../types/spreadsheet';
import {
  buildCxShiftReportText,
  buildShiftReportExportPayload,
  createInitialOverridesFromReport,
  formatIndoNumber,
} from '../cxShiftReportTemplate';

const sampleReport: CxShiftReportData = {
  reportDate: '2026-12-27',
  reportDateLabel: '27 Desember 2026',
  trendStartDate: '2026-12-21',
  trendEndDate: '2026-12-27',
  scope: 'team',
  agentId: null,
  agentName: null,
  batchId: null,
  existingSurvey: {
    aktivasiSuccess: 20,
    aktivasiRespondensi: 61,
    gangguanSuccess: 16,
    gangguanRespondensi: 118,
    totalSuccess: 36,
    totalRespondensi: 179,
  },
  officerCount: 2,
  officerNames: ['Rina CX', 'Budi CX'],
  dailyPoints: [
    { dateKey: '2026-12-21', label: '21/12/2026', myIconLinkedCount: 0, connectedCallCount: 157, myIconUserCount: 40, myIconSatisfiedCount: 16, myIconUnsatisfiedCount: 0 },
    { dateKey: '2026-12-22', label: '22/12/2026', myIconLinkedCount: 0, connectedCallCount: 88, myIconUserCount: 25, myIconSatisfiedCount: 13, myIconUnsatisfiedCount: 0 },
    { dateKey: '2026-12-23', label: '23/12/2026', myIconLinkedCount: 1, connectedCallCount: 218, myIconUserCount: 55, myIconSatisfiedCount: 15, myIconUnsatisfiedCount: 0 },
    { dateKey: '2026-12-24', label: '24/12/2026', myIconLinkedCount: 4, connectedCallCount: 179, myIconUserCount: 42, myIconSatisfiedCount: 16, myIconUnsatisfiedCount: 0 },
    { dateKey: '2026-12-25', label: '2026-12-25'.slice(8) + '/12/2026', myIconLinkedCount: 0, connectedCallCount: 167, myIconUserCount: 38, myIconSatisfiedCount: 12, myIconUnsatisfiedCount: 1 },
    { dateKey: '2026-12-26', label: '26/12/2026', myIconLinkedCount: 0, connectedCallCount: 32, myIconUserCount: 10, myIconSatisfiedCount: 3, myIconUnsatisfiedCount: 0 },
    { dateKey: '2026-12-27', label: '27/12/2026', myIconLinkedCount: 1, connectedCallCount: 147, myIconUserCount: 35, myIconSatisfiedCount: 23, myIconUnsatisfiedCount: 0 },
  ],
  templateConfig: {
    teamLabel: 'Tim Customer Experience CC ICONNET',
    includeExistingSurvey: true,
    includeVoipSurvey: true,
    includeMyIconLinkage: true,
    includeMyIconSatisfaction: true,
    includeVoipDailySatisfaction: true,
    includeNotes: true,
    trendDays: 7,
    myIconContactedSource: 'connected_calls',
    voipSinceDateLabel: '13 November 2024',
    voipCumulativeSuccess: 7843,
    voipCumulativeTotal: 46167,
    defaultNotes: ['Pencapaian tidak maksimal karena adanya perbantuan inbound'],
  },
};

describe('cxShiftReportTemplate', () => {
  it('formats numbers with Indonesian thousands separators', () => {
    expect(formatIndoNumber(7843)).toBe('7.843');
    expect(formatIndoNumber(46167)).toBe('46.167');
    expect(formatIndoNumber(0)).toBe('0');
  });

  it('builds complete structured Off-Duty report text matching template format', () => {
    const overrides = createInitialOverridesFromReport(sampleReport);
    const text = buildCxShiftReportText(sampleReport, overrides);

    expect(text).toContain(
      'Berikut hasil Survei Kepuasan Pelanggan Existing pada tanggal 27 Desember 2026.',
    );
    expect(text).toContain('Success Call Aktivasi 20 dari 61 respondensi.');
    expect(text).toContain('Success Call Gangguan 16 dari 118 Respondensi.');
    expect(text).toContain('Hari ini total Success Call Aktivasi dan Gangguan 36 dari 179 respondensi.');
    expect(text).toContain(
      'Total Success Call VoIP sejak 13 November 2024 sebanyak 7.843 dari 46.167 respondensi.',
    );
    expect(text).toContain('24/12/2026 : 4');
    expect(text).toContain('27/12/2026 : 147');
    expect(text).toContain('27/12/2026 : 23');
    expect(text).toContain('25/12/2026 : 1');
    expect(text).toContain(
      'Note : Pada tanggal 27 Desember 2026. Tim CX terdapat 2 Customer Service Officer.',
    );
    expect(text).toContain('Note : Pencapaian tidak maksimal karena adanya perbantuan inbound');
  });

  it('supports hiding VoIP blocks, switching MyICON metric source, and building Excel payload', () => {
    const overrides = createInitialOverridesFromReport(sampleReport);
    overrides.includeVoipSurvey = false;
    overrides.includeVoipDailySatisfaction = false;
    overrides.myIconContactedSource = 'myicon_users';
    overrides.officerCount = 3;

    const text = buildCxShiftReportText(sampleReport, overrides);
    expect(text).not.toContain('VoIP');
    expect(text).toContain('27/12/2026 : 35');
    expect(text).toContain('Tim CX terdapat 3 Customer Service Officer.');

    const payload = buildShiftReportExportPayload(sampleReport, overrides, text);
    expect(payload.officerCount).toBe(3);
    expect(payload.voip.enabled).toBe(false);
    expect(payload.includeVoipDaily).toBe(false);
    expect(payload.dailyRows[6]?.contactedCount).toBe(35);
    expect(payload.notes).toEqual([
      'Pencapaian tidak maksimal karena adanya perbantuan inbound',
    ]);
  });
});

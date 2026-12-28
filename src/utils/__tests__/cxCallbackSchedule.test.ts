import { describe, expect, it } from 'vitest';
import {
  extractDateOnlyFromCallback,
  formatCallbackInputDisplay,
  formatCallbackReadablePreview,
  formatCallbackTypingInput,
  getCallbackPresetValue,
  mergePickedDateWithTime,
  normalizeCallbackForPayload,
  parseCallbackScheduleInput,
  validateCallbackScheduleInput,
} from '../cxCallbackSchedule';

describe('cxCallbackSchedule utilities', () => {
  const refNow = new Date(2026, 11, 28, 10, 35, 0, 0); // 28 Dec 2026 10:35

  it('parses keyboard-entered Indonesian, compact digit, short date, and canonical ISO formats', () => {
    expect(parseCallbackScheduleInput('28/12/2026 14:30')).toBe('2026-12-28T14:30');
    expect(parseCallbackScheduleInput('5-1-2027 9.05')).toBe('2027-01-05T09:05');
    expect(parseCallbackScheduleInput('281220261430')).toBe('2026-12-28T14:30');
    expect(parseCallbackScheduleInput('29/12 16:45', refNow)).toBe('2026-12-29T16:45');
    expect(parseCallbackScheduleInput('2026-12-30T08:15')).toBe('2026-12-30T08:15');

    // Rejects invalid calendar days and impossible hours
    expect(parseCallbackScheduleInput('31/02/2026 10:00')).toBeNull();
    expect(parseCallbackScheduleInput('28/12/2026 25:00')).toBeNull();
    expect(parseCallbackScheduleInput('28/12/2026')).toBeNull();
    expect(parseCallbackScheduleInput('')).toBeNull();
  });

  it('progressively formats numeric typing without blocking Backspace or short manual dates', () => {
    let val = '';
    for (const ch of '281220261430') {
      val = formatCallbackTypingInput(val + ch, val);
    }
    expect(val).toBe('28/12/2026 14:30');

    // Deleting characters with Backspace is never trapped on slashes or colons
    expect(formatCallbackTypingInput('28/12/2026 14:', '28/12/2026 14:3')).toBe('28/12/2026 14:');
    expect(formatCallbackTypingInput('28/12/2026 14', '28/12/2026 14:')).toBe('28/12/2026 14');
    expect(formatCallbackTypingInput('28/', '28/1')).toBe('28/');
    expect(formatCallbackTypingInput('28', '28/')).toBe('28');

    // Selecting all & replacing/pasting 12 digits formats even when shorter than previous formatted text
    expect(formatCallbackTypingInput('301220261545', '29/12/2026 14:30')).toBe('30/12/2026 15:45');

    // Manual single-digit date remains intact
    expect(formatCallbackTypingInput('2/1', '2/')).toBe('2/1');
    expect(formatCallbackTypingInput('2/1/2027 9:30', '2/1/2027 9:3')).toBe('2/1/2027 9:30');
  });

  it('generates quick presets, merges optional date picker selection, and formats display', () => {
    expect(getCallbackPresetValue('plus_1h', refNow)).toBe('2026-12-28T11:35');
    expect(getCallbackPresetValue('plus_2h', refNow)).toBe('2026-12-28T12:35');
    expect(getCallbackPresetValue('tomorrow_09', refNow)).toBe('2026-12-29T09:00');
    expect(getCallbackPresetValue('tomorrow_14', refNow)).toBe('2026-12-29T14:00');

    expect(formatCallbackInputDisplay('2026-12-29T14:00')).toBe('29/12/2026 14:00');
    expect(formatCallbackReadablePreview('2026-12-29T14:00')).toContain('14:00');

    expect(extractDateOnlyFromCallback('29/12/2026 14:00')).toBe('2026-12-29');
    expect(mergePickedDateWithTime('2027-01-03', '29/12/2026 14:30')).toBe('2027-01-03T14:30');
    expect(mergePickedDateWithTime('2027-01-03', '')).toBe('2027-01-03T09:00');

    expect(validateCallbackScheduleInput('')).toBeNull();
    expect(validateCallbackScheduleInput('28/12/2026 14:30')).toBeNull();
    expect(validateCallbackScheduleInput('28/12')).toMatch(/dd\/mm\/yyyy hh:mm/i);
    expect(normalizeCallbackForPayload('28/12/2026 14:30')).toBe('2026-12-28T14:30');
    expect(normalizeCallbackForPayload('   ')).toBeNull();
  });
});

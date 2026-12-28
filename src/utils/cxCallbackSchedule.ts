const INDONESIAN_DATE_TIME_RE =
  /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})(?:[,\s@]+(\d{1,2})[:.](\d{2}))$/;

const INDONESIAN_SHORT_DATE_TIME_RE =
  /^(\d{1,2})[/.\-](\d{1,2})[,\s@]+(\d{1,2})[:.](\d{2})$/;

const CANONICAL_LOCAL_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}):(\d{2})(?::\d{2})?)?$/;

const COMPACT_DIGITS_RE = /^(\d{2})(\d{2})(\d{4})\s*(\d{2})(\d{2})$/;

export type CallbackPresetKey = 'plus_1h' | 'plus_2h' | 'tomorrow_09' | 'tomorrow_14';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function buildCanonicalCallbackValue(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
): string | null {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute)
  ) {
    return null;
  }
  if (year < 2000 || year > 2099 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }
  const d = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day ||
    d.getHours() !== hour ||
    d.getMinutes() !== minute
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
}

/**
 * Parses typed Indonesian/ISO callback date-time text into canonical `YYYY-MM-DDTHH:mm`.
 * Returns null if blank, incomplete, or representing an invalid calendar date/time.
 */
export function parseCallbackScheduleInput(
  raw: string | null | undefined,
  referenceDate = new Date(),
): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;

  const isoMatch = CANONICAL_LOCAL_RE.exec(trimmed);
  if (isoMatch && isoMatch[4] !== undefined && isoMatch[5] !== undefined) {
    return buildCanonicalCallbackValue(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3]),
      Number(isoMatch[4]),
      Number(isoMatch[5]),
    );
  }

  const idMatch = INDONESIAN_DATE_TIME_RE.exec(trimmed);
  if (idMatch) {
    return buildCanonicalCallbackValue(
      Number(idMatch[3]),
      Number(idMatch[2]),
      Number(idMatch[1]),
      Number(idMatch[4]),
      Number(idMatch[5]),
    );
  }

  const shortMatch = INDONESIAN_SHORT_DATE_TIME_RE.exec(trimmed);
  if (shortMatch) {
    return buildCanonicalCallbackValue(
      referenceDate.getFullYear(),
      Number(shortMatch[2]),
      Number(shortMatch[1]),
      Number(shortMatch[3]),
      Number(shortMatch[4]),
    );
  }

  const compactMatch = COMPACT_DIGITS_RE.exec(trimmed);
  if (compactMatch) {
    return buildCanonicalCallbackValue(
      Number(compactMatch[3]),
      Number(compactMatch[2]),
      Number(compactMatch[1]),
      Number(compactMatch[4]),
      Number(compactMatch[5]),
    );
  }

  if (/[TZ+\-]\d/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return buildCanonicalCallbackValue(
        parsed.getFullYear(),
        parsed.getMonth() + 1,
        parsed.getDate(),
        parsed.getHours(),
        parsed.getMinutes(),
      );
    }
  }

  return null;
}

/**
 * Formats canonical `YYYY-MM-DDTHH:mm` (or ISO) into keyboard-friendly `DD/MM/YYYY HH:mm`.
 * Preserves non-canonical partial text so unfinished drafts stay editable.
 */
export function formatCallbackInputDisplay(rawOrCanonical: string | null | undefined): string {
  const trimmed = (rawOrCanonical ?? '').trim();
  if (!trimmed) return '';
  const canonical = parseCallbackScheduleInput(trimmed);
  if (!canonical) return rawOrCanonical ?? '';
  const m = CANONICAL_LOCAL_RE.exec(canonical);
  if (!m) return rawOrCanonical ?? '';
  return `${m[3]}/${m[2]}/${m[1]} ${m[4] ?? '09'}:${m[5] ?? '00'}`;
}

/**
 * Progressively formats numeric typing (`281220261430` -> `28/12/2026 14:30`)
 * while never blocking Backspace deletion or manual `/`, `.`, or short-date entry.
 */
export function formatCallbackTypingInput(nextRaw: string, prevRaw: string): string {
  const isPureMultiDigitReplace = /^\d{3,12}$/.test(nextRaw);
  if (nextRaw.length <= prevRaw.length && !isPureMultiDigitReplace) {
    return nextRaw;
  }
  if (!/^[\d/:\s]+$/.test(nextRaw)) {
    return nextRaw;
  }
  // Preserve explicit single-digit day/month separators typed manually (e.g. "2/1/2026 9:30").
  if (/^\d\/|\/\d\//.test(nextRaw)) {
    return nextRaw;
  }

  const digits = nextRaw.replace(/\D/g, '').slice(0, 12);
  if (!digits) return '';

  const trailingChar = nextRaw.slice(-1);
  if (
    (digits.length === 2 && trailingChar === '/') ||
    (digits.length === 4 && trailingChar === '/') ||
    (digits.length === 8 && trailingChar === ' ') ||
    (digits.length === 10 && trailingChar === ':')
  ) {
    if (digits.length === 2) return `${digits}/`;
    if (digits.length === 4) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/`;
    if (digits.length === 8) return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)} `;
    if (digits.length === 10) {
      return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4, 8)} ${digits.slice(8, 10)}:`;
    }
  }

  let formatted = digits.slice(0, 2);
  if (digits.length > 2) {
    formatted += `/${digits.slice(2, 4)}`;
  }
  if (digits.length > 4) {
    formatted += `/${digits.slice(4, 8)}`;
  }
  if (digits.length > 8) {
    formatted += ` ${digits.slice(8, 10)}`;
  }
  if (digits.length > 10) {
    formatted += `:${digits.slice(10, 12)}`;
  }
  return formatted;
}

/**
 * Generates canonical `YYYY-MM-DDTHH:mm` for quick callback preset chips.
 */
export function getCallbackPresetValue(
  preset: CallbackPresetKey,
  now = new Date(),
): string {
  let target: Date;
  if (preset === 'plus_1h') {
    target = new Date(now.getTime() + 60 * 60_000);
  } else if (preset === 'plus_2h') {
    target = new Date(now.getTime() + 2 * 60 * 60_000);
  } else {
    const hour = preset === 'tomorrow_09' ? 9 : 14;
    target = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
      hour,
      0,
      0,
      0,
    );
  }
  return `${target.getFullYear()}-${pad2(target.getMonth() + 1)}-${pad2(target.getDate())}T${pad2(target.getHours())}:${pad2(target.getMinutes())}`;
}

/**
 * Extracts `YYYY-MM-DD` if a valid date portion exists, for syncing the optional calendar picker.
 */
export function extractDateOnlyFromCallback(raw: string | null | undefined): string {
  const canonical = parseCallbackScheduleInput(raw);
  if (canonical) return canonical.slice(0, 10);
  const trimmed = (raw ?? '').trim();
  const idDateOnly = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})/.exec(trimmed);
  if (idDateOnly) {
    const valid = buildCanonicalCallbackValue(
      Number(idDateOnly[3]),
      Number(idDateOnly[2]),
      Number(idDateOnly[1]),
      9,
      0,
    );
    return valid ? valid.slice(0, 10) : '';
  }
  return '';
}

/**
 * Merges a picked `YYYY-MM-DD` date with the currently typed `HH:mm` (defaulting to `09:00`).
 */
export function mergePickedDateWithTime(
  pickedYyyyMmDd: string,
  currentRaw: string | null | undefined,
): string | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(pickedYyyyMmDd.trim());
  if (!dateMatch) return null;

  const existingCanonical = parseCallbackScheduleInput(currentRaw);
  let hour = 9;
  let minute = 0;

  if (existingCanonical) {
    const timePart = existingCanonical.slice(11, 16).split(':');
    hour = Number(timePart[0] ?? 9);
    minute = Number(timePart[1] ?? 0);
  } else {
    const trailingTime = /(\d{1,2})[:.](\d{2})\s*$/.exec(currentRaw ?? '');
    if (trailingTime) {
      const h = Number(trailingTime[1]);
      const m = Number(trailingTime[2]);
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        hour = h;
        minute = m;
      }
    }
  }

  return buildCanonicalCallbackValue(
    Number(dateMatch[1]),
    Number(dateMatch[2]),
    Number(dateMatch[3]),
    hour,
    minute,
  );
}

/**
 * Formats a valid callback input into a concise Indonesian preview string (e.g. `Sen, 28 Des 2026 • 14.30`).
 */
export function formatCallbackReadablePreview(raw: string | null | undefined): string | null {
  const canonical = parseCallbackScheduleInput(raw);
  if (!canonical) return null;
  const m = CANONICAL_LOCAL_RE.exec(canonical);
  if (!m) return null;
  const d = new Date(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4] ?? 0),
    Number(m[5] ?? 0),
  );
  if (Number.isNaN(d.getTime())) return null;
  const datePart = new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
  return `${datePart} • ${m[4]}:${m[5]}`;
}

/**
 * Validates optional callback schedule input; empty is valid, partial/invalid returns an Indonesian hint.
 */
export function validateCallbackScheduleInput(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  if (parseCallbackScheduleInput(trimmed)) return null;
  return 'Format jadwal callback belum lengkap. Ketik dd/mm/yyyy hh:mm (contoh: 28/12/2026 14:30) atau pilih preset cepat.';
}

/**
 * Normalizes callback string before sending to API (`YYYY-MM-DDTHH:mm` when parseable, null when empty).
 */
export function normalizeCallbackForPayload(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return null;
  return parseCallbackScheduleInput(trimmed) ?? trimmed;
}

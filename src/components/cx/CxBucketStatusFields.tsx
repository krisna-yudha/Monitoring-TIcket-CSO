import { useEffect, useRef, useState } from 'react';
import { Calendar, CheckCircle2, Clock, X } from 'lucide-react';
import type { CxCallStatus } from '../../types/spreadsheet';
import {
  extractDateOnlyFromCallback,
  formatCallbackInputDisplay,
  formatCallbackReadablePreview,
  formatCallbackTypingInput,
  getCallbackPresetValue,
  mergePickedDateWithTime,
  parseCallbackScheduleInput,
  type CallbackPresetKey,
} from '../../utils/cxCallbackSchedule';

interface CxBucketStatusFieldsProps {
  callStatusId: string;
  callbackId: string;
  callStatus: CxCallStatus;
  onCallStatusChange: (status: CxCallStatus) => void;
  callbackAt: string;
  onCallbackAtChange: (value: string) => void;
  disabled?: boolean;
}

const PRESET_OPTIONS: Array<{ key: CallbackPresetKey; label: string }> = [
  { key: 'plus_1h', label: '+1 Jam' },
  { key: 'plus_2h', label: '+2 Jam' },
  { key: 'tomorrow_09', label: 'Besok 09:00' },
  { key: 'tomorrow_14', label: 'Besok 14:00' },
];

/**
 * Shared Status Antrean Bucket & keyboard-first Jadwal Follow-Up / Callback fields
 * for CX confirmation wizards, replacing clunky browser datetime-local popups.
 */
export function CxBucketStatusFields({
  callStatusId,
  callbackId,
  callStatus,
  onCallStatusChange,
  callbackAt,
  onCallbackAtChange,
  disabled = false,
}: CxBucketStatusFieldsProps) {
  const [displayText, setDisplayText] = useState<string>(() =>
    formatCallbackInputDisplay(callbackAt),
  );
  const lastEmittedRef = useRef<string>(callbackAt);
  const datePickerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (callbackAt === lastEmittedRef.current) {
      return;
    }
    lastEmittedRef.current = callbackAt;
    setDisplayText(formatCallbackInputDisplay(callbackAt));
  }, [callbackAt]);

  const commitText = (nextText: string, forceCanonicalDisplay = false) => {
    const trimmed = nextText.trim();
    if (!trimmed) {
      setDisplayText('');
      lastEmittedRef.current = '';
      onCallbackAtChange('');
      return;
    }

    const parsed = parseCallbackScheduleInput(trimmed);
    const nextEmitted = parsed ?? trimmed;
    lastEmittedRef.current = nextEmitted;
    setDisplayText(
      forceCanonicalDisplay && parsed ? formatCallbackInputDisplay(parsed) : nextText,
    );
    onCallbackAtChange(nextEmitted);
  };

  const handleTypingChange = (rawNext: string) => {
    const formatted = formatCallbackTypingInput(rawNext, displayText);
    commitText(formatted);
  };

  const handlePresetClick = (preset: CallbackPresetKey) => {
    const canonical = getCallbackPresetValue(preset);
    lastEmittedRef.current = canonical;
    setDisplayText(formatCallbackInputDisplay(canonical));
    onCallbackAtChange(canonical);
  };

  const handleOpenDatePicker = () => {
    const el = datePickerRef.current as (HTMLInputElement & { showPicker?: () => void }) | null;
    if (!el) return;
    if (typeof el.showPicker === 'function') {
      try {
        el.showPicker();
        return;
      } catch {
        // Fallback when showPicker requires direct gesture or is unsupported
      }
    }
    el.focus();
    el.click();
  };

  const handleDatePicked = (pickedIsoDate: string) => {
    if (!pickedIsoDate) return;
    const merged = mergePickedDateWithTime(pickedIsoDate, displayText || callbackAt);
    if (!merged) return;
    lastEmittedRef.current = merged;
    setDisplayText(formatCallbackInputDisplay(merged));
    onCallbackAtChange(merged);
  };

  const previewText = formatCallbackReadablePreview(displayText || callbackAt);
  const hasPartialError = Boolean(displayText.trim()) && !previewText;
  const datePickerValue = extractDateOnlyFromCallback(displayText || callbackAt);

  return (
    <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
      <div>
        <label
          htmlFor={callStatusId}
          className="mb-1 block text-xs font-medium text-slate-600"
        >
          Status Antrean Bucket *
        </label>
        <select
          id={callStatusId}
          disabled={disabled}
          value={callStatus}
          onChange={(e) => onCallStatusChange(e.target.value as CxCallStatus)}
          className="h-9.5 w-full rounded-lg border border-border bg-white px-2.5 text-xs text-text-primary focus:border-primary focus:outline-hidden disabled:bg-slate-100"
        >
          <option value="completed">Selesai</option>
          <option value="callback">Callback / Hubungi Ulang</option>
          <option value="disconnected">Tidak Terhubung (Rekap Tidak Terhubung)</option>
        </select>
      </div>

      {callStatus === 'callback' ? (
        <>
          <div className="relative">
            <label
              htmlFor={callbackId}
              className="mb-1 block text-xs font-medium text-slate-600"
            >
              Jadwal Follow-Up / Callback (Opsional)
            </label>
            <div className="relative flex items-center">
              <input
                id={callbackId}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                disabled={disabled}
                value={displayText}
                onChange={(e) => handleTypingChange(e.target.value)}
                onBlur={() => {
                  if (displayText.trim() && parseCallbackScheduleInput(displayText)) {
                    commitText(displayText, true);
                  }
                }}
                placeholder="28/12/2026 14:30"
                className={`h-9.5 w-full rounded-lg border bg-white pl-3 pr-16 text-xs tabular-nums text-text-primary focus:outline-hidden disabled:bg-slate-100 ${
                  hasPartialError
                    ? 'border-amber-400 focus:border-amber-500'
                    : 'border-border focus:border-primary'
                }`}
              />
              <div className="absolute right-1.5 flex items-center gap-0.5">
                {displayText && !disabled ? (
                  <button
                    type="button"
                    onClick={() => commitText('')}
                    aria-label="Hapus jadwal callback"
                    title="Hapus jadwal callback"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleOpenDatePicker}
                  aria-label="Pilih tanggal dari kalender"
                  title="Pilih tanggal dari kalender (opsional)"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-primary disabled:opacity-50"
                >
                  <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <input
                ref={datePickerRef}
                type="date"
                tabIndex={-1}
                aria-label="Kalender tanggal callback"
                disabled={disabled}
                value={datePickerValue}
                onChange={(e) => handleDatePicked(e.target.value)}
                className="pointer-events-none absolute right-2 bottom-0 h-0 w-0 opacity-0"
              />
            </div>
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Clock className="h-3 w-3" aria-hidden="true" />
                <span>Cepat:</span>
              </span>
              {PRESET_OPTIONS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => handlePresetClick(preset.key)}
                  className="inline-flex h-6.5 items-center rounded-md border border-border bg-white px-2 text-[11px] font-medium text-slate-700 transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {previewText ? (
              <p className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{previewText}</span>
              </p>
            ) : hasPartialError ? (
              <p className="text-[11px] font-medium text-amber-700">
                Lengkapi format dd/mm/yyyy hh:mm (mis. 28/12/2026 14:30)
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">
                Ketik langsung <span className="font-mono text-slate-700">dd/mm/yyyy hh:mm</span>
              </p>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}

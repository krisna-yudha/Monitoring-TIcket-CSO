import type {
  CxCallOutcome,
  CxCallStatus,
  CxGangguanFormAnswers,
  CxServiceType,
} from '../types/spreadsheet';

export const CX_FORM_DRAFT_PREFIX = 'eskal_cx_form_draft_v1:';

export interface CxFormDraft<TSection extends string = string> {
  ticketId: string;
  serviceType: CxServiceType;
  branch: 'connected' | 'disconnected';
  currentSection: TSection;
  answers: CxGangguanFormAnswers;
  disconnectedOutcome: Exclude<CxCallOutcome, 'tersambung'>;
  callStatus: CxCallStatus;
  callbackAt: string;
  updatedAt: string;
}

export function buildCxFormDraftKey(
  ticketId: string,
  serviceType: CxServiceType,
  branch: 'connected' | 'disconnected',
): string {
  return `${CX_FORM_DRAFT_PREFIX}${ticketId}:${serviceType}:${branch}`;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return null;
}

export function loadCxFormDraft<TSection extends string>(
  ticketId: string,
  serviceType: CxServiceType,
  branch: 'connected' | 'disconnected',
  serverTimestamp?: string | null,
): CxFormDraft<TSection> | null {
  const storage = getSafeStorage();
  if (!storage || !ticketId) return null;

  const key = buildCxFormDraftKey(ticketId, serviceType, branch);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CxFormDraft<TSection>> | null;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.ticketId !== ticketId ||
      parsed.serviceType !== serviceType ||
      parsed.branch !== branch ||
      typeof parsed.currentSection !== 'string' ||
      !parsed.answers ||
      typeof parsed.answers !== 'object'
    ) {
      storage.removeItem(key);
      return null;
    }

    const serverMs = serverTimestamp ? Date.parse(serverTimestamp) : NaN;
    const draftMs = parsed.updatedAt ? Date.parse(parsed.updatedAt) : NaN;
    if (Number.isFinite(serverMs) && Number.isFinite(draftMs) && serverMs > draftMs) {
      storage.removeItem(key);
      return null;
    }

    return parsed as CxFormDraft<TSection>;
  } catch {
    return null;
  }
}

export function saveCxFormDraft<TSection extends string>(
  draft: Omit<CxFormDraft<TSection>, 'updatedAt'>,
): string | null {
  const storage = getSafeStorage();
  if (!storage || !draft.ticketId) return null;

  const updatedAt = new Date().toISOString();
  const payload: CxFormDraft<TSection> = {
    ...draft,
    updatedAt,
  };
  try {
    storage.setItem(
      buildCxFormDraftKey(draft.ticketId, draft.serviceType, draft.branch),
      JSON.stringify(payload),
    );
    return updatedAt;
  } catch {
    return null;
  }
}

export function clearCxFormDraft(
  ticketId: string,
  serviceType: CxServiceType,
  branch: 'connected' | 'disconnected',
): void {
  const storage = getSafeStorage();
  if (!storage || !ticketId) return;
  try {
    storage.removeItem(buildCxFormDraftKey(ticketId, serviceType, branch));
  } catch {
    // Ignore storage removal errors
  }
}

export function clearAllCxFormDraftsForTicket(ticketId: string): void {
  const storage = getSafeStorage();
  if (!storage || !ticketId) return;
  const ticketPrefix = `${CX_FORM_DRAFT_PREFIX}${ticketId}:`;
  try {
    const matchingKeys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(ticketPrefix)) {
        matchingKeys.push(k);
      }
    }
    for (const k of matchingKeys) {
      storage.removeItem(k);
    }
  } catch {
    // Ignore storage iteration errors
  }
}

export function hasCxFormDraftForTicket(ticketId: string): boolean {
  const storage = getSafeStorage();
  if (!storage || !ticketId) return false;
  const ticketPrefix = `${CX_FORM_DRAFT_PREFIX}${ticketId}:`;
  try {
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(ticketPrefix)) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function formatCxDraftTime(isoTimestamp?: string | null): string {
  if (!isoTimestamp) return '';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).formatToParts(date);
  const hh = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const mm = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hh}:${mm}`;
}

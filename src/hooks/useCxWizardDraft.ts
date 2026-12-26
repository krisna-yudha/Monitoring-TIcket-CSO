import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CxCallOutcome,
  CxCallStatus,
  CxGangguanFormAnswers,
  CxServiceType,
  CxTicketRecord,
  SpreadsheetColumn,
} from '../types/spreadsheet';
import {
  clearAllCxFormDraftsForTicket,
  clearCxFormDraft,
  loadCxFormDraft,
  saveCxFormDraft,
} from '../utils/cxFormDraft';

interface UseCxWizardDraftParams<TSection extends string> {
  ticket: CxTicketRecord;
  columns: SpreadsheetColumn[];
  agentName: string;
  serviceType: CxServiceType;
  connectionBranch: 'connected' | 'disconnected';
  canEdit: boolean;
  buildInitialAnswers: (
    ticket: CxTicketRecord,
    columns: SpreadsheetColumn[],
    agentName: string,
    branch: 'connected' | 'disconnected',
  ) => CxGangguanFormAnswers;
  getStartSection: (branch: 'connected' | 'disconnected') => TSection;
  buildPath: (
    branch: 'connected' | 'disconnected',
    answers: CxGangguanFormAnswers,
  ) => TSection[];
  validateSection1: (answers: CxGangguanFormAnswers) => string | null;
}

interface SnapshotData<TSection extends string> {
  answers: CxGangguanFormAnswers;
  currentSection: TSection;
  disconnectedOutcome: Exclude<CxCallOutcome, 'tersambung'>;
  callStatus: CxCallStatus;
  callbackAt: string;
}

function serializeDraftSnapshot<TSection extends string>(snap: SnapshotData<TSection>): string {
  return JSON.stringify({
    currentSection: snap.currentSection,
    answers: snap.answers,
    disconnectedOutcome: snap.disconnectedOutcome,
    callStatus: snap.callStatus,
    callbackAt: snap.callbackAt,
  });
}

function resolveBaseState<TSection extends string>({
  ticket,
  columns,
  agentName,
  connectionBranch,
  buildInitialAnswers,
  getStartSection,
}: Omit<
  UseCxWizardDraftParams<TSection>,
  'serviceType' | 'canEdit' | 'buildPath' | 'validateSection1'
>): SnapshotData<TSection> {
  const answers = buildInitialAnswers(ticket, columns, agentName, connectionBranch);
  const currentSection = getStartSection(connectionBranch);
  const disconnectedOutcome: Exclude<CxCallOutcome, 'tersambung'> =
    ticket.callOutcome && ticket.callOutcome !== 'tersambung'
      ? ticket.callOutcome
      : 'tidak_diangkat';
  const callStatus: CxCallStatus =
    ticket.formSubmittedAt &&
    (connectionBranch === 'connected'
      ? ticket.callOutcome === 'tersambung'
      : ticket.callOutcome !== 'tersambung')
      ? ticket.callStatus
      : connectionBranch === 'disconnected'
        ? 'disconnected'
        : 'completed';
  const callbackAt = ticket.callbackAt ?? '';

  return {
    answers,
    currentSection,
    disconnectedOutcome,
    callStatus,
    callbackAt,
  };
}

function resolveInitialDraftOrBase<TSection extends string>(
  params: UseCxWizardDraftParams<TSection>,
): {
  initial: SnapshotData<TSection>;
  baseJson: string;
  restoredDraftAt: string | null;
} {
  const base = resolveBaseState(params);
  const baseJson = serializeDraftSnapshot(base);

  const saved = params.canEdit
    ? loadCxFormDraft<TSection>(
        params.ticket.id,
        params.serviceType,
        params.connectionBranch,
        params.ticket.formUpdatedAt || params.ticket.formSubmittedAt,
      )
    : null;

  if (!saved) {
    return { initial: base, baseJson, restoredDraftAt: null };
  }

  const mergedAnswers: CxGangguanFormAnswers = {
    ...base.answers,
    ...saved.answers,
    berhasilTerhubung: params.connectionBranch === 'disconnected' ? 'Tidak' : 'Ya',
  };
  const validPath = params.buildPath(params.connectionBranch, mergedAnswers);
  const restoredSection = validPath.includes(saved.currentSection)
    ? saved.currentSection
    : base.currentSection;

  return {
    initial: {
      answers: mergedAnswers,
      currentSection: restoredSection,
      disconnectedOutcome: saved.disconnectedOutcome || base.disconnectedOutcome,
      callStatus: saved.callStatus || base.callStatus,
      callbackAt: saved.callbackAt ?? base.callbackAt,
    },
    baseJson,
    restoredDraftAt: saved.updatedAt,
  };
}

/**
 * Persists CX wizard answers and slide progress per ticket so agents can safely close,
 * switch tasks, or recover from interruptions and resume at the exact same slide.
 */
export function useCxWizardDraft<TSection extends string>(
  params: UseCxWizardDraftParams<TSection>,
) {
  const initialResolutionRef = useRef<ReturnType<typeof resolveInitialDraftOrBase<TSection>> | null>(
    null,
  );
  if (!initialResolutionRef.current) {
    initialResolutionRef.current = resolveInitialDraftOrBase(params);
  }
  const boot = initialResolutionRef.current;

  const [answers, setAnswers] = useState<CxGangguanFormAnswers>(() => boot.initial.answers);
  const [currentSection, setCurrentSection] = useState<TSection>(
    () => boot.initial.currentSection,
  );
  const [showRespondentEditor, setShowRespondentEditor] = useState<boolean>(() =>
    Boolean(params.validateSection1(boot.initial.answers)),
  );
  const [disconnectedOutcome, setDisconnectedOutcome] = useState<
    Exclude<CxCallOutcome, 'tersambung'>
  >(() => boot.initial.disconnectedOutcome);
  const [callStatus, setCallStatus] = useState<CxCallStatus>(() => boot.initial.callStatus);
  const [callbackAt, setCallbackAt] = useState<string>(() => boot.initial.callbackAt);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(() => boot.restoredDraftAt);

  const baselineJsonRef = useRef<string>(boot.baseJson);
  const lastSavedJsonRef = useRef<string | null>(
    boot.restoredDraftAt ? serializeDraftSnapshot(boot.initial) : null,
  );
  const hadDraftRef = useRef<boolean>(Boolean(boot.restoredDraftAt));
  const contextKeyRef = useRef<string>(
    `${params.ticket.id}:${params.serviceType}:${params.connectionBranch}`,
  );
  const submittedRef = useRef<boolean>(false);

  const currentContextKey = `${params.ticket.id}:${params.serviceType}:${params.connectionBranch}`;

  useEffect(() => {
    if (contextKeyRef.current === currentContextKey) return;
    contextKeyRef.current = currentContextKey;
    submittedRef.current = false;

    const resolved = resolveInitialDraftOrBase(params);
    baselineJsonRef.current = resolved.baseJson;
    hadDraftRef.current = Boolean(resolved.restoredDraftAt);
    lastSavedJsonRef.current = resolved.restoredDraftAt
      ? serializeDraftSnapshot(resolved.initial)
      : null;

    setAnswers(resolved.initial.answers);
    setCurrentSection(resolved.initial.currentSection);
    setShowRespondentEditor(Boolean(params.validateSection1(resolved.initial.answers)));
    setDisconnectedOutcome(resolved.initial.disconnectedOutcome);
    setCallStatus(resolved.initial.callStatus);
    setCallbackAt(resolved.initial.callbackAt);
    setDraftSavedAt(resolved.restoredDraftAt);
  }, [
    currentContextKey,
    params,
  ]);

  useEffect(() => {
    if (!params.canEdit || submittedRef.current) return;
    const currentSnapshot: SnapshotData<TSection> = {
      answers,
      currentSection,
      disconnectedOutcome,
      callStatus,
      callbackAt,
    };
    const serialized = serializeDraftSnapshot(currentSnapshot);
    const hasEdits = serialized !== baselineJsonRef.current;

    if (!hadDraftRef.current && !hasEdits) {
      return;
    }
    if (lastSavedJsonRef.current === serialized) {
      return;
    }

    const updatedAt = saveCxFormDraft<TSection>({
      ticketId: params.ticket.id,
      serviceType: params.serviceType,
      branch: params.connectionBranch,
      ...currentSnapshot,
    });
    if (updatedAt) {
      hadDraftRef.current = true;
      lastSavedJsonRef.current = serialized;
      setDraftSavedAt(updatedAt);
    }
  }, [
    params.canEdit,
    params.ticket.id,
    params.serviceType,
    params.connectionBranch,
    answers,
    currentSection,
    disconnectedOutcome,
    callStatus,
    callbackAt,
  ]);

  const resetDraft = useCallback(() => {
    clearCxFormDraft(params.ticket.id, params.serviceType, params.connectionBranch);
    const fresh = resolveBaseState(params);
    baselineJsonRef.current = serializeDraftSnapshot(fresh);
    hadDraftRef.current = false;
    lastSavedJsonRef.current = null;
    submittedRef.current = false;

    setAnswers(fresh.answers);
    setCurrentSection(fresh.currentSection);
    setShowRespondentEditor(Boolean(params.validateSection1(fresh.answers)));
    setDisconnectedOutcome(fresh.disconnectedOutcome);
    setCallStatus(fresh.callStatus);
    setCallbackAt(fresh.callbackAt);
    setDraftSavedAt(null);
  }, [params]);

  const clearDraftOnSubmit = useCallback(() => {
    submittedRef.current = true;
    hadDraftRef.current = false;
    lastSavedJsonRef.current = null;
    clearAllCxFormDraftsForTicket(params.ticket.id);
    setDraftSavedAt(null);
  }, [params.ticket.id]);

  return {
    answers,
    setAnswers,
    currentSection,
    setCurrentSection,
    showRespondentEditor,
    setShowRespondentEditor,
    disconnectedOutcome,
    setDisconnectedOutcome,
    callStatus,
    setCallStatus,
    callbackAt,
    setCallbackAt,
    draftSavedAt,
    resetDraft,
    clearDraftOnSubmit,
  };
}

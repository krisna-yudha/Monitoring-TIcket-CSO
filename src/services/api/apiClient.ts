import type {
  AuthUser,
  CsvTransportMode,
  CxAgentActivityEventType,
  CxAgentActivityLog,
  CxAgentActivityTodayStats,
  CxAgentShiftSession,
  CxAgentStatus,
  CxBatchRecord,
  CxCallOutcome,
  CxCallStatus,
  CxColumnMapping,
  CxConformityStatus,
  CxDashboardSummary,
  CxDistributionMode,
  CxEliminationConfig,
  CxEliminationPreset,
  CxGangguanFormAnswers,
  CxMyIconVoipFormAnswers,
  CxMyIconVoipSatisfactionStatus,
  CxMyIconVoipSurveyRecord,
  CxMyIconVoipSurveyStats,
  CxNsFollowupCounts,
  CxNsFollowupFilter,
  CxReassignMode,
  CxSamplingSummary,
  CxSbuTargetConfig,
  CxServiceType,
  CxShiftReportData,
  CxShiftReportScope,
  CxShiftReportTemplateConfig,
  CxTicketRecord,
  DashboardMonitoringConfig,
  FilterOperator,
  ParsedSpreadsheetData,
  SpreadsheetColumn,
  SpreadsheetConnection,
  SpreadsheetErrorDetails,
  SpreadsheetRow,
  SyncLogEntry,
  UserRole,
  WorksheetTab,
} from '../../types/spreadsheet';

const TOKEN_STORAGE_KEY = 'eskal.auth.token.v1';

export class ApiClientError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: string;

  constructor(status: number, code: string, message: string, details?: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredAuthToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction errors.
  }
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = getStoredAuthToken();
  const headers = new Headers(init.headers);
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  if (!headers.has('Content-Type') && init.body && !isFormData) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      cache: 'no-store',
    });
  } catch {
    throw new ApiClientError(
      0,
      'BACKEND_UNREACHABLE',
      'Tidak dapat terhubung ke backend API server.',
      'Pastikan server Express API berjalan pada port 3001 (jalankan run.bat).',
    );
  }

  const text = await response.text();
  let json: Record<string, unknown> = {};
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      json = {};
    }
  }

  if (!response.ok) {
    const errObj = (json.error ?? {}) as {
      code?: string;
      message?: string;
      details?: string;
    };
    const errCode =
      errObj.code ?? (response.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'HTTP_ERROR');
    const errMsg =
      errObj.message ??
      (response.status === 413
        ? 'Ukuran file melebihi batas upload server/proxy (HTTP 413). Pastikan client_max_body_size Nginx/proxy cukup besar.'
        : `Permintaan gagal (HTTP ${response.status}).`);

    if (
      token &&
      path !== '/api/auth/login' &&
      (response.status === 401 || (response.status === 403 && errCode === 'ACCOUNT_DISABLED'))
    ) {
      setStoredAuthToken(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('eskal:unauthorized', { detail: errMsg }));
      }
    }

    throw new ApiClientError(response.status, errCode, errMsg, errObj.details);
  }

  return json as T;
}

export interface CxUploadPreviewResponse {
  fileName: string;
  files?: Array<{
    fileName: string;
    sheetNames: string[];
    activeSheetName: string;
    rowCount: number;
    columnCount: number;
  }>;
  sheetNames: string[];
  activeSheetName: string;
  columns: SpreadsheetColumn[];
  suggestedMapping: CxColumnMapping;
  suggestedEliminationConfig?: CxEliminationConfig;
  suggestedEliminationSummary?: {
    totalRows: number;
    eligibleCount: number;
    eliminatedCount: number;
    autoEliminatedRedundantCount?: number;
  };
  samplingSummary?: CxSamplingSummary;
  totalRows: number;
  previewRows: Array<{ rowNumber: number; cells: Record<string, string> }>;
  uniqueValues: Record<string, string[]>;
}

export interface CxTicketQueryParams {
  batchId?: string;
  scope?: 'all' | 'eligible' | 'eliminated' | 'unassigned' | 'assigned' | 'bucket' | 'results';
  assignedTo?: 'me';
  assignedToUserId?: string;
  callStatus?: CxCallStatus;
  serviceType?: CxServiceType;
  callOutcome?: CxCallOutcome;
  conformityStatus?: CxConformityStatus;
  nsFollowup?: CxNsFollowupFilter;
  category?: string;
  dateFrom?: string;
  dateTo?: string;
  q?: string;
  page?: number;
  pageSize?: number;
}

export interface CxTicketQueryResponse {
  items: CxTicketRecord[];
  totalItems: number;
  page: number;
  pageSize: number;
  totalPages: number;
  statusCounts?: {
    pending: number;
    callback: number;
    completed: number;
    disconnected: number;
  };
  nsCounts?: CxNsFollowupCounts;
}

function buildCxTicketQueryString(params: CxTicketQueryParams = {}): string {
  const query = new URLSearchParams();
  if (params.batchId) query.set('batchId', params.batchId);
  if (params.scope) query.set('scope', params.scope);
  if (params.assignedTo) query.set('assignedTo', params.assignedTo);
  if (params.assignedToUserId) query.set('assignedToUserId', params.assignedToUserId);
  if (params.callStatus) query.set('callStatus', params.callStatus);
  if (params.serviceType) query.set('serviceType', params.serviceType);
  if (params.callOutcome) query.set('callOutcome', params.callOutcome);
  if (params.conformityStatus) query.set('conformityStatus', params.conformityStatus);
  if (params.nsFollowup) query.set('nsFollowup', params.nsFollowup);
  if (params.category) query.set('category', params.category);
  if (params.dateFrom) query.set('dateFrom', params.dateFrom);
  if (params.dateTo) query.set('dateTo', params.dateTo);
  if (params.q) query.set('q', params.q);
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  return query.toString();
}

async function requestBlob(path: string, init: RequestInit = {}): Promise<Blob> {
  const token = getStoredAuthToken();
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(path, { ...init, headers, cache: 'no-store' });
  if (!response.ok) {
    let errMsg = `Gagal mengunduh file (HTTP ${response.status}).`;
    try {
      const json = (await response.json()) as { error?: { message?: string } };
      if (json.error?.message) errMsg = json.error.message;
    } catch {
      // ignore json parse error
    }
    throw new ApiClientError(response.status, 'EXPORT_ERROR', errMsg);
  }
  return response.blob();
}

export interface ServerWorksheetDataResponse {
  spreadsheet: SpreadsheetConnection;
  worksheet: WorksheetTab;
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
  totalItems: number;
  rawRowCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  dateColumnKey: string | null;
  sortBy: string | null;
  sortDir: 'asc' | 'desc' | null;
  fetchedAt: string | null;
  sourceUrl: string | null;
  usedFallback: boolean;
  columnSuggestions: Record<string, string[]>;
}

export const apiClient = {
  // Auth
  login(username: string, password: string) {
    return requestJson<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  me() {
    return requestJson<{ user: AuthUser }>('/api/auth/me');
  },
  logout() {
    return requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },

  // Users (Admin)
  listUsers() {
    return requestJson<{ users: AuthUser[] }>('/api/users');
  },
  createUser(payload: {
    name: string;
    username: string;
    password: string;
    role: UserRole;
    subRole?: string | null;
  }) {
    return requestJson<{ user: AuthUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateUser(
    id: string,
    payload: {
      name?: string;
      password?: string;
      role?: UserRole;
      subRole?: string | null;
      isActive?: boolean;
    },
  ) {
    return requestJson<{ user: AuthUser }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  deleteUser(id: string) {
    return requestJson<{ ok: boolean }>(`/api/users/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // Spreadsheets
  listSpreadsheets() {
    return requestJson<{ spreadsheets: SpreadsheetConnection[] }>('/api/spreadsheets');
  },
  connectSpreadsheet(payload: {
    url: string;
    syncIntervalSeconds: number;
    autoSyncEnabled: boolean;
    preferredTransport: CsvTransportMode;
  }) {
    return requestJson<{ spreadsheet: SpreadsheetConnection }>('/api/spreadsheets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateSpreadsheet(
    id: string,
    payload: {
      title?: string;
      activeWorksheetId?: string;
      syncIntervalSeconds?: number;
      autoSyncEnabled?: boolean;
      preferredTransport?: CsvTransportMode;
    },
  ) {
    return requestJson<{ spreadsheet: SpreadsheetConnection }>(
      `/api/spreadsheets/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },
  addWorksheet(
    id: string,
    payload: { mode: 'gid' | 'name' | 'url'; gid?: string; sheetName?: string; tabUrl?: string; title?: string },
  ) {
    return requestJson<{
      spreadsheet: SpreadsheetConnection;
      worksheet: WorksheetTab;
      error: SpreadsheetErrorDetails | null;
    }>(`/api/spreadsheets/${encodeURIComponent(id)}/worksheets`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  removeWorksheet(id: string, worksheetKey: string) {
    return requestJson<{ spreadsheet: SpreadsheetConnection }>(
      `/api/spreadsheets/${encodeURIComponent(id)}/worksheets/${encodeURIComponent(worksheetKey)}`,
      { method: 'DELETE' },
    );
  },
  discoverWorksheets(id: string) {
    return requestJson<{ spreadsheet: SpreadsheetConnection }>(
      `/api/spreadsheets/${encodeURIComponent(id)}/discover`,
      { method: 'POST' },
    );
  },
  syncSpreadsheet(
    id: string,
    payload?: { worksheetId?: string; trigger?: 'manual' | 'worksheet_change'; updateActiveWorksheet?: boolean },
  ) {
    return requestJson<{
      ok: boolean;
      spreadsheet: SpreadsheetConnection;
      error: SpreadsheetErrorDetails | null;
    }>(`/api/spreadsheets/${encodeURIComponent(id)}/sync`, {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    });
  },
  deleteSpreadsheet(id: string) {
    return requestJson<{ ok: boolean }>(`/api/spreadsheets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  queryWorksheetData(
    id: string,
    params: {
      worksheetId?: string;
      q?: string;
      operator?: FilterOperator;
      column?: string;
      columnFilters?: Array<{ columnKey: string; value: string }>;
      dateFilter?: 'all' | 'today';
      sortBy?: string;
      sortDir?: 'asc' | 'desc';
      page?: number;
      pageSize?: number;
    } = {},
  ) {
    const query = new URLSearchParams();
    if (params.worksheetId) query.set('worksheetId', params.worksheetId);
    if (params.q) query.set('q', params.q);
    if (params.operator) query.set('operator', params.operator);
    if (params.column) query.set('column', params.column);
    if (params.columnFilters && params.columnFilters.length > 0) {
      query.set('columnFilters', JSON.stringify(params.columnFilters));
    }
    if (params.dateFilter) query.set('dateFilter', params.dateFilter);
    if (params.sortBy) query.set('sortBy', params.sortBy);
    if (params.sortDir) query.set('sortDir', params.sortDir);
    if (params.page) query.set('page', String(params.page));
    if (params.pageSize) query.set('pageSize', String(params.pageSize));

    const qs = query.toString();
    return requestJson<ServerWorksheetDataResponse>(
      `/api/spreadsheets/${encodeURIComponent(id)}/data${qs ? `?${qs}` : ''}`,
    );
  },

  // Dashboard & Sync Logs
  getDashboardConfig() {
    return requestJson<{ config: DashboardMonitoringConfig }>('/api/dashboard/config');
  },
  saveDashboardConfig(config: DashboardMonitoringConfig) {
    return requestJson<{ config: DashboardMonitoringConfig }>('/api/dashboard/config', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  },
  listSyncLogs(limit = 50) {
    return requestJson<{ logs: SyncLogEntry[] }>(`/api/sync-logs?limit=${limit}`);
  },
  clearSyncLogs() {
    return requestJson<{ ok: boolean }>('/api/sync-logs', { method: 'DELETE' });
  },

  // Customer Experience (CX)
  cxGetAgents(batchId?: string) {
    const qs = batchId ? `?batchId=${encodeURIComponent(batchId)}` : '';
    return requestJson<{ agents: CxAgentStatus[] }>(`/api/cx/agents${qs}`);
  },
  cxToggleDuty(isOnDuty: boolean) {
    return requestJson<{ user: AuthUser }>('/api/cx/duty', {
      method: 'PATCH',
      body: JSON.stringify({ isOnDuty }),
    });
  },
  cxSetAgentDuty(agentId: string, isOnDuty: boolean) {
    return requestJson<{ user: AuthUser }>(`/api/cx/agents/${encodeURIComponent(agentId)}/duty`, {
      method: 'PATCH',
      body: JSON.stringify({ isOnDuty }),
    });
  },
  cxPreviewUpload(
    files: File | File[],
    sheetNames?: string[],
    eliminationConfig?: CxEliminationConfig,
  ) {
    const form = new FormData();
    const fileList = Array.isArray(files) ? files : [files];
    for (const file of fileList) {
      form.append('files', file);
    }
    if (sheetNames && sheetNames.length > 0) {
      form.append('sheetNames', JSON.stringify(sheetNames));
    }
    if (eliminationConfig) {
      form.append('eliminationConfig', JSON.stringify(eliminationConfig));
    }
    return requestJson<CxUploadPreviewResponse>('/api/cx/upload/preview', {
      method: 'POST',
      body: form,
    });
  },
  cxCreateBatch(payload: {
    file?: File;
    files?: File[];
    batchName?: string;
    sheetName?: string;
    sheetNames?: string[];
    columnMapping?: CxColumnMapping;
    eliminationConfig?: CxEliminationConfig;
  }) {
    const form = new FormData();
    const fileList = payload.files ?? (payload.file ? [payload.file] : []);
    for (const file of fileList) {
      form.append('files', file);
    }
    if (payload.batchName) form.append('batchName', payload.batchName);
    if (payload.sheetName) form.append('sheetName', payload.sheetName);
    if (payload.sheetNames && payload.sheetNames.length > 0) {
      form.append('sheetNames', JSON.stringify(payload.sheetNames));
    }
    if (payload.columnMapping) form.append('columnMapping', JSON.stringify(payload.columnMapping));
    if (payload.eliminationConfig) {
      form.append('eliminationConfig', JSON.stringify(payload.eliminationConfig));
    }
    return requestJson<{ batch: CxBatchRecord }>('/api/cx/batches', {
      method: 'POST',
      body: form,
    });
  },
  cxListBatches() {
    return requestJson<{ batches: CxBatchRecord[] }>('/api/cx/batches');
  },
  cxGetBatch(batchId: string) {
    return requestJson<{ batch: CxBatchRecord; uniqueValues: Record<string, string[]> }>(
      `/api/cx/batches/${encodeURIComponent(batchId)}`,
    );
  },
  cxApplyElimination(
    batchId: string,
    payload: { columnMapping?: CxColumnMapping; eliminationConfig: CxEliminationConfig },
  ) {
    return requestJson<{ batch: CxBatchRecord }>(
      `/api/cx/batches/${encodeURIComponent(batchId)}/eliminate`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },
  cxDeleteBatch(batchId: string) {
    return requestJson<{ ok: boolean }>(`/api/cx/batches/${encodeURIComponent(batchId)}`, {
      method: 'DELETE',
    });
  },
  cxListPresets() {
    return requestJson<{ presets: CxEliminationPreset[] }>('/api/cx/presets');
  },
  cxCreatePreset(name: string, config: CxEliminationConfig) {
    return requestJson<{ preset: CxEliminationPreset }>('/api/cx/presets', {
      method: 'POST',
      body: JSON.stringify({ name, config }),
    });
  },
  cxDeletePreset(presetId: string) {
    return requestJson<{ ok: boolean }>(`/api/cx/presets/${encodeURIComponent(presetId)}`, {
      method: 'DELETE',
    });
  },
  cxDistributeBatch(
    batchId: string,
    payload: {
      mode: CxDistributionMode;
      agentIds?: string[];
      globalQuota?: number;
      perAgentQuotas?: Record<string, number>;
    },
  ) {
    return requestJson<{
      batch: CxBatchRecord;
      assignedCount: number;
      remainingUnassignedCount: number;
      autoEliminatedCount?: number;
      breakdown: Array<{ agentId: string; agentName: string; count: number }>;
    }>(`/api/cx/batches/${encodeURIComponent(batchId)}/distribute`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  cxDeleteTicket(ticketId: string) {
    return requestJson<{ deletedCount: number; deletedIds: string[] }>(
      `/api/cx/tickets/${encodeURIComponent(ticketId)}`,
      { method: 'DELETE' },
    );
  },
  cxBulkDeleteTickets(ticketIds: string[]) {
    return requestJson<{ deletedCount: number; deletedIds: string[] }>(
      '/api/cx/tickets/bulk-delete',
      {
        method: 'POST',
        body: JSON.stringify({ ticketIds }),
      },
    );
  },
  cxReassignTicket(
    ticketId: string,
    payload: string | { mode: CxReassignMode; toAgentId?: string },
  ) {
    const body =
      typeof payload === 'string'
        ? { mode: 'manual' as CxReassignMode, toAgentId: payload }
        : payload;
    return requestJson<{ ticket: CxTicketRecord }>(
      `/api/cx/tickets/${encodeURIComponent(ticketId)}/reassign`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    );
  },
  cxQueryTickets(params: CxTicketQueryParams = {}) {
    const qs = buildCxTicketQueryString(params);
    return requestJson<CxTicketQueryResponse>(`/api/cx/tickets${qs ? `?${qs}` : ''}`);
  },
  cxSubmitTicketForm(
    ticketId: string,
    payload: {
      serviceType: CxServiceType;
      callOutcome: CxCallOutcome;
      conformityStatus: CxConformityStatus;
      callStatus?: CxCallStatus;
      discrepancyReason?: string | null;
      agentNotes?: string | null;
      callbackAt?: string | null;
      formAnswers?: CxGangguanFormAnswers | null;
    },
  ) {
    return requestJson<{ ticket: CxTicketRecord }>(
      `/api/cx/tickets/${encodeURIComponent(ticketId)}/form`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },
  cxGetDashboard(params?: { batchId?: string; dateFrom?: string; dateTo?: string }) {
    const query = new URLSearchParams();
    if (params?.batchId) query.set('batchId', params.batchId);
    if (params?.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params?.dateTo) query.set('dateTo', params.dateTo);
    const qs = query.toString();
    return requestJson<{ summary: CxDashboardSummary }>(
      `/api/cx/dashboard${qs ? `?${qs}` : ''}`,
    );
  },
  cxGetSbuTargets() {
    return requestJson<{ config: CxSbuTargetConfig }>('/api/cx/sbu-targets');
  },
  cxUpdateSbuTargets(config: CxSbuTargetConfig) {
    return requestJson<{ config: CxSbuTargetConfig }>('/api/cx/sbu-targets', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  },
  cxListAgentLogs(params?: {
    agentUserId?: string;
    eventType?: CxAgentActivityEventType;
    dateFrom?: string;
    dateTo?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.agentUserId) query.set('agentUserId', params.agentUserId);
    if (params?.eventType) query.set('eventType', params.eventType);
    if (params?.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params?.dateTo) query.set('dateTo', params.dateTo);
    if (params?.q) query.set('q', params.q);
    if (params?.page) query.set('page', String(params.page));
    if (params?.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();
    return requestJson<{
      items: CxAgentActivityLog[];
      totalItems: number;
      page: number;
      pageSize: number;
      totalPages: number;
      todayStats: CxAgentActivityTodayStats;
      shifts?: CxAgentShiftSession[];
      shiftsTotalItems?: number;
      shiftsTotalPages?: number;
    }>(`/api/cx/agent-logs${qs ? `?${qs}` : ''}`);
  },
  cxExportResults(format: 'xlsx' | 'csv', params: CxTicketQueryParams = {}) {
    const query = new URLSearchParams(buildCxTicketQueryString(params));
    query.set('format', format);
    return requestBlob(`/api/cx/results/export?${query.toString()}`);
  },
  cxGetShiftReport(params?: {
    reportDate?: string;
    trendDays?: number;
    dateFrom?: string;
    dateTo?: string;
    scope?: CxShiftReportScope;
    agentId?: string;
    batchId?: string;
  }) {
    const query = new URLSearchParams();
    if (params?.reportDate) query.set('reportDate', params.reportDate);
    if (params?.trendDays !== undefined) query.set('trendDays', String(params.trendDays));
    if (params?.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params?.dateTo) query.set('dateTo', params.dateTo);
    if (params?.scope) query.set('scope', params.scope);
    if (params?.agentId) query.set('agentId', params.agentId);
    if (params?.batchId) query.set('batchId', params.batchId);
    const qs = query.toString();
    return requestJson<{ report: CxShiftReportData }>(
      `/api/cx/shift-report${qs ? `?${qs}` : ''}`,
    );
  },
  cxGetReportTemplate() {
    return requestJson<{ config: CxShiftReportTemplateConfig }>('/api/cx/report-template');
  },
  cxUpdateReportTemplate(config: CxShiftReportTemplateConfig) {
    return requestJson<{ config: CxShiftReportTemplateConfig }>('/api/cx/report-template', {
      method: 'PUT',
      body: JSON.stringify(config),
    });
  },
  cxExportShiftReport(payload: {
    reportDateLabel: string;
    trendStartLabel: string;
    trendEndLabel: string;
    scopeLabel: string;
    teamLabel: string;
    officerCount: number;
    existingSurvey: {
      aktivasiSuccess: number;
      aktivasiRespondensi: number;
      gangguanSuccess: number;
      gangguanRespondensi: number;
      totalSuccess: number;
      totalRespondensi: number;
    };
    voip?: {
      enabled: boolean;
      dailySuccess: number;
      dailyTotal: number;
      sinceDateLabel: string;
      cumulativeSuccess: number;
      cumulativeTotal: number;
    };
    includeMyIconLinkage: boolean;
    includeMyIconSatisfaction: boolean;
    includeVoipDaily: boolean;
    myIconContactedSource: 'connected_calls' | 'myicon_users';
    dailyRows: Array<{
      label: string;
      myIconLinkedCount: number;
      contactedCount: number;
      myIconSatisfiedCount: number;
      myIconUnsatisfiedCount: number;
      voipSatisfiedCount: number;
      voipUnsatisfiedCount: number;
    }>;
    notes: string[];
    renderedText: string;
  }) {
    return requestBlob('/api/cx/shift-report/export', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  cxListMyIconVoipSurveys(params?: {
    assignedTo?: 'me';
    agentUserId?: string;
    callStatus?: CxCallStatus;
    myIconSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    voipSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
    dateFrom?: string;
    dateTo?: string;
    q?: string;
    page?: number;
    pageSize?: number;
  }) {
    const query = new URLSearchParams();
    if (params?.assignedTo) query.set('assignedTo', params.assignedTo);
    if (params?.agentUserId) query.set('agentUserId', params.agentUserId);
    if (params?.callStatus) query.set('callStatus', params.callStatus);
    if (params?.myIconSatisfaction) query.set('myIconSatisfaction', params.myIconSatisfaction);
    if (params?.voipSatisfaction) query.set('voipSatisfaction', params.voipSatisfaction);
    if (params?.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params?.dateTo) query.set('dateTo', params.dateTo);
    if (params?.q) query.set('q', params.q);
    if (params?.page) query.set('page', String(params.page));
    if (params?.pageSize) query.set('pageSize', String(params.pageSize));
    const qs = query.toString();
    return requestJson<{
      items: CxMyIconVoipSurveyRecord[];
      totalItems: number;
      page: number;
      pageSize: number;
      totalPages: number;
      stats: CxMyIconVoipSurveyStats;
    }>(`/api/cx/myicon-voip-surveys${qs ? `?${qs}` : ''}`);
  },
  cxCreateMyIconVoipSurvey(payload: {
    customerName: string;
    customerPhone: string;
    idPelanggan: string;
    idPermohonan: string;
    sbu: string;
    callStatus?: CxCallStatus;
    callOutcome: CxCallOutcome;
    agentNotes?: string | null;
    callbackAt?: string | null;
    formAnswers: CxMyIconVoipFormAnswers;
  }) {
    return requestJson<{ survey: CxMyIconVoipSurveyRecord }>('/api/cx/myicon-voip-surveys', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  cxUpdateMyIconVoipSurvey(
    id: string,
    payload: {
      customerName: string;
      customerPhone: string;
      idPelanggan: string;
      idPermohonan: string;
      sbu: string;
      callStatus?: CxCallStatus;
      callOutcome: CxCallOutcome;
      agentNotes?: string | null;
      callbackAt?: string | null;
      formAnswers: CxMyIconVoipFormAnswers;
    },
  ) {
    return requestJson<{ survey: CxMyIconVoipSurveyRecord }>(
      `/api/cx/myicon-voip-surveys/${encodeURIComponent(id)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },
  cxDeleteMyIconVoipSurvey(id: string) {
    return requestJson<{ deletedCount: number; deletedIds: string[] }>(
      `/api/cx/myicon-voip-surveys/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    );
  },
  cxBulkDeleteMyIconVoipSurveys(surveyIds: string[]) {
    return requestJson<{ deletedCount: number; deletedIds: string[] }>(
      '/api/cx/myicon-voip-surveys/bulk-delete',
      {
        method: 'POST',
        body: JSON.stringify({ surveyIds }),
      },
    );
  },
  cxExportMyIconVoipSurveys(
    format: 'xlsx' | 'csv',
    params?: {
      assignedTo?: 'me';
      agentUserId?: string;
      callStatus?: CxCallStatus;
      myIconSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
      voipSatisfaction?: CxMyIconVoipSatisfactionStatus | 'none';
      dateFrom?: string;
      dateTo?: string;
      q?: string;
    },
  ) {
    const query = new URLSearchParams();
    query.set('format', format);
    if (params?.assignedTo) query.set('assignedTo', params.assignedTo);
    if (params?.agentUserId) query.set('agentUserId', params.agentUserId);
    if (params?.callStatus) query.set('callStatus', params.callStatus);
    if (params?.myIconSatisfaction) query.set('myIconSatisfaction', params.myIconSatisfaction);
    if (params?.voipSatisfaction) query.set('voipSatisfaction', params.voipSatisfaction);
    if (params?.dateFrom) query.set('dateFrom', params.dateFrom);
    if (params?.dateTo) query.set('dateTo', params.dateTo);
    if (params?.q) query.set('q', params.q);
    return requestBlob(`/api/cx/myicon-voip-surveys/export?${query.toString()}`);
  },
};

export function toParsedDataFromServer(res: ServerWorksheetDataResponse): ParsedSpreadsheetData {
  return {
    columns: res.columns,
    rows: res.rows,
    warnings: [],
    rawRowCount: res.rawRowCount,
  };
}

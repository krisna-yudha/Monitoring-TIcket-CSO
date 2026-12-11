export type UserRole = 'admin' | 'cso';

export interface UserRecord {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AuthTokenPayload {
  sub: string;
  username: string;
  name: string;
  role: UserRole;
  iat: number;
  exp: number;
}

export type CsvTransportMode = 'export' | 'gviz';
export type ConnectionStatus = 'idle' | 'connecting' | 'connected' | 'syncing' | 'error' | 'disconnected';
export type FilterOperator = 'contains' | 'equals' | 'starts_with' | 'not_contains';

export type SpreadsheetErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_HOST'
  | 'MISSING_SPREADSHEET_ID'
  | 'SPREADSHEET_NOT_FOUND'
  | 'SPREADSHEET_INACCESSIBLE'
  | 'WORKSHEET_NOT_FOUND'
  | 'CORS_OR_NETWORK_ERROR'
  | 'CSV_PARSE_ERROR'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'HTTP_ERROR';

export interface SpreadsheetErrorDetails {
  code: SpreadsheetErrorCode;
  message: string;
  details: string;
  corsSuspected: boolean;
  httpStatus?: number;
  retryable: boolean;
  timestamp: string;
}

export interface WorksheetTab {
  id: string;
  gid?: string;
  sheetName?: string;
  title: string;
  source: 'discovered' | 'url' | 'manual';
}

export interface SpreadsheetColumn {
  key: string;
  label: string;
  rawLabel: string;
  index: number;
  isUnnamed: boolean;
}

export interface SpreadsheetRow {
  __rowId: string;
  __rowNumber: number;
  __timestampMs?: number | null;
  cells: Record<string, string>;
}

export interface ParsedSpreadsheetData {
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
  warnings: string[];
  rawRowCount: number;
  dateColumnKey: string | null;
}

export interface SpreadsheetConnection {
  id: string;
  spreadsheetId: string;
  isPublished: boolean;
  title: string;
  originalUrl: string;
  activeWorksheetId: string;
  worksheets: WorksheetTab[];
  syncIntervalSeconds: number;
  autoSyncEnabled: boolean;
  preferredTransport: CsvTransportMode;
  status: ConnectionStatus;
  lastSyncedAt: string | null;
  lastAttemptAt: string | null;
  lastRecordCount: number;
  lastError: SpreadsheetErrorDetails | null;
  metadataCorsRestricted: boolean;
  metadataNote?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SyncLogEntry {
  id: string;
  connectionId: string;
  spreadsheetTitle: string;
  worksheetTitle: string;
  status: 'success' | 'error';
  recordsCount: number;
  trigger: 'initial' | 'auto' | 'manual' | 'worksheet_change';
  durationMs: number;
  errorCode?: SpreadsheetErrorCode;
  errorMessage?: string;
  synchronizedAt: string;
}

export interface MonitoringPanelConfig {
  id: 'left' | 'right';
  title: string;
  connectionId: string | null;
  worksheetId: string | null;
  pageSize: number;
}

export interface DashboardMonitoringConfig {
  title: string;
  subtitle: string;
  layoutMode: 'split' | 'single';
  panels: [MonitoringPanelConfig, MonitoringPanelConfig];
}

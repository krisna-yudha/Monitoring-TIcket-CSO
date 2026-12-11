export type CsvTransportMode = 'export' | 'gviz';

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'syncing'
  | 'error'
  | 'disconnected';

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
  cells: Record<string, string>;
}

export interface ParsedSpreadsheetData {
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
  warnings: string[];
  rawRowCount: number;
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

export type TableDensity = 'comfortable' | 'compact';

export interface AppSettings {
  defaultSyncIntervalSeconds: number;
  autoSyncByDefault: boolean;
  defaultPageSize: number;
  tableDensity: TableDensity;
  showRowNumbers: boolean;
  wrapCellText: boolean;
  preferredTransport: CsvTransportMode;
  confirmBeforeDisconnect: boolean;
}

export interface ParsedGoogleSheetUrl {
  normalizedUrl: string;
  spreadsheetId: string;
  isPublished: boolean;
  gid: string;
  sheetName?: string;
  csvExportUrl: string;
  gvizCsvUrl: string;
  metadataUrl: string | null;
}

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastNotification {
  id: string;
  title: string;
  description?: string;
  tone: ToastTone;
}

export type FilterOperator = 'contains' | 'equals' | 'starts_with' | 'not_contains';

export type UserRole = 'admin' | 'cso';

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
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


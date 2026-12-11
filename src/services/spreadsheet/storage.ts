import type {
  AppSettings,
  DashboardMonitoringConfig,
  SpreadsheetConnection,
  SyncLogEntry,
} from '../../types/spreadsheet';

const STORAGE_KEYS = {
  connections: 'eskal.sheets.connections.v1',
  activeConnectionId: 'eskal.sheets.activeConnectionId.v1',
  settings: 'eskal.sheets.settings.v1',
  syncLogs: 'eskal.sheets.syncLogs.v1',
  dashboardConfig: 'eskal.sheets.dashboardConfig.v1',
} as const;

export const DEFAULT_DASHBOARD_CONFIG: DashboardMonitoringConfig = {
  title: 'MONITORING TIKET ESKALASI DAN MUTASI - 2026',
  subtitle: 'Pemantauan live Google Spreadsheet • Sinkronisasi otomatis berkala',
  layoutMode: 'split',
  panels: [
    {
      id: 'left',
      title: 'TIKET ESKALASI',
      connectionId: null,
      worksheetId: null,
      pageSize: 10,
    },
    {
      id: 'right',
      title: 'TIKET MUTASI',
      connectionId: null,
      worksheetId: null,
      pageSize: 10,
    },
  ],
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultSyncIntervalSeconds: 15,
  autoSyncByDefault: true,
  defaultPageSize: 25,
  tableDensity: 'comfortable',
  showRowNumbers: true,
  wrapCellText: false,
  preferredTransport: 'export',
  confirmBeforeDisconnect: true,
};

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota or storage restriction errors cleanly in browser sandboxes.
  }
}

export function loadConnections(): SpreadsheetConnection[] {
  const stored = safeReadJson<SpreadsheetConnection[]>(STORAGE_KEYS.connections, []);
  if (!Array.isArray(stored)) {
    return [];
  }
  return stored.map((item) => ({
    ...item,
    status: item.status === 'syncing' || item.status === 'connecting' ? 'idle' : item.status,
  }));
}

export function saveConnections(connections: SpreadsheetConnection[]): void {
  safeWriteJson(STORAGE_KEYS.connections, connections);
}

export function loadActiveConnectionId(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    return window.localStorage.getItem(STORAGE_KEYS.activeConnectionId);
  } catch {
    return null;
  }
}

export function saveActiveConnectionId(connectionId: string | null): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    if (connectionId) {
      window.localStorage.setItem(STORAGE_KEYS.activeConnectionId, connectionId);
    } else {
      window.localStorage.removeItem(STORAGE_KEYS.activeConnectionId);
    }
  } catch {
    // Ignore storage restriction errors.
  }
}

export function loadAppSettings(): AppSettings {
  const stored = safeReadJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {});
  return {
    ...DEFAULT_APP_SETTINGS,
    ...stored,
    defaultSyncIntervalSeconds: Math.max(
      5,
      Number(stored.defaultSyncIntervalSeconds ?? DEFAULT_APP_SETTINGS.defaultSyncIntervalSeconds),
    ),
    defaultPageSize: [10, 25, 50, 100].includes(Number(stored.defaultPageSize))
      ? Number(stored.defaultPageSize)
      : DEFAULT_APP_SETTINGS.defaultPageSize,
  };
}

export function saveAppSettings(settings: AppSettings): void {
  safeWriteJson(STORAGE_KEYS.settings, settings);
}

export function loadSyncLogs(): SyncLogEntry[] {
  const stored = safeReadJson<SyncLogEntry[]>(STORAGE_KEYS.syncLogs, []);
  return Array.isArray(stored) ? stored.slice(0, 50) : [];
}

export function saveSyncLogs(logs: SyncLogEntry[]): void {
  safeWriteJson(STORAGE_KEYS.syncLogs, logs.slice(0, 50));
}

export function loadDashboardConfig(): DashboardMonitoringConfig {
  const stored = safeReadJson<Partial<DashboardMonitoringConfig>>(
    STORAGE_KEYS.dashboardConfig,
    {},
  );
  const panels = Array.isArray(stored.panels) && stored.panels.length === 2
    ? [
        { ...DEFAULT_DASHBOARD_CONFIG.panels[0], ...stored.panels[0], id: 'left' as const },
        { ...DEFAULT_DASHBOARD_CONFIG.panels[1], ...stored.panels[1], id: 'right' as const },
      ] as DashboardMonitoringConfig['panels']
    : DEFAULT_DASHBOARD_CONFIG.panels;

  return {
    title: stored.title?.trim() || DEFAULT_DASHBOARD_CONFIG.title,
    subtitle: stored.subtitle?.trim() || DEFAULT_DASHBOARD_CONFIG.subtitle,
    layoutMode: stored.layoutMode === 'single' ? 'single' : 'split',
    panels,
  };
}

export function saveDashboardConfig(config: DashboardMonitoringConfig): void {
  safeWriteJson(STORAGE_KEYS.dashboardConfig, config);
}

export function clearAllPersistedWorkspaceData(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    Object.values(STORAGE_KEYS).forEach((key) => window.localStorage.removeItem(key));
  } catch {
    // Ignore storage errors.
  }
}

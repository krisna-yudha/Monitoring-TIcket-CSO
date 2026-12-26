import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { UNSAFE_LocationContext } from 'react-router-dom';
import {
  apiClient,
  ApiClientError,
  toParsedDataFromServer,
  type ServerWorksheetDataResponse,
} from '../services/api/apiClient';
import {
  clearAllPersistedWorkspaceData,
  DEFAULT_APP_SETTINGS,
  DEFAULT_DASHBOARD_CONFIG,
  isAbortError,
  loadActiveConnectionId,
  loadAppSettings,
  loadConnections,
  loadDashboardConfig,
  loadSyncLogs,
  parseGoogleSpreadsheetUrl,
  saveActiveConnectionId,
  saveAppSettings,
  saveConnections,
  saveDashboardConfig,
  saveSyncLogs,
  SpreadsheetClientError,
  UrlValidationError,
  type SpreadsheetDataSource,
} from '../services/spreadsheet';
import type {
  AppSettings,
  DashboardMonitoringConfig,
  FilterOperator,
  MonitoringPanelConfig,
  ParsedSpreadsheetData,
  SpreadsheetConnection,
  SpreadsheetErrorDetails,
  SyncLogEntry,
  WorksheetTab,
} from '../types/spreadsheet';
import { isCxMenuPath } from '../utils/cxLabels';
import { useOptionalAuth } from './AuthContext';
import { useToast } from './ToastContext';

export interface CachedWorksheetDataset {
  worksheetId: string;
  data: ParsedSpreadsheetData;
  sourceUrl: string;
  usedFallback: boolean;
  fetchedAt: string;
}

export interface AddWorksheetInput {
  mode: 'gid' | 'name' | 'url';
  gid?: string;
  sheetName?: string;
  title?: string;
  tabUrl?: string;
}

export interface ResolvedPanelTarget {
  config: MonitoringPanelConfig;
  connection: SpreadsheetConnection | null;
  worksheet: WorksheetTab | null;
  dataset: CachedWorksheetDataset | null;
  isLoading: boolean;
}

export interface BatchConnectItemResult {
  url: string;
  ok: boolean;
  connection?: SpreadsheetConnection;
  worksheetId?: string;
  recordCount?: number;
  error?: SpreadsheetErrorDetails;
}

export interface BatchConnectResult {
  results: BatchConnectItemResult[];
  successCount: number;
  failureCount: number;
}

export function makeDatasetKey(connectionId: string, worksheetId: string): string {
  return `${connectionId}::${worksheetId}`;
}

interface SpreadsheetContextValue {
  isBackendMode: boolean;
  syncRevision: number;
  connections: SpreadsheetConnection[];
  activeConnectionId: string | null;
  activeConnection: SpreadsheetConnection | null;
  activeDataset: CachedWorksheetDataset | null;
  datasetsByKey: Record<string, CachedWorksheetDataset>;
  settings: AppSettings;
  dashboardConfig: DashboardMonitoringConfig;
  syncLogs: SyncLogEntry[];
  isConnecting: boolean;
  isSyncing: boolean;
  syncingKeys: string[];
  nextSyncInSeconds: number | null;
  connectError: SpreadsheetErrorDetails | null;
  clearConnectError: () => void;
  getDataset: (connectionId: string, worksheetId: string) => CachedWorksheetDataset | null;
  resolvePanelTarget: (panelIndex: 0 | 1) => ResolvedPanelTarget;
  queryServerData: (
    connectionId: string,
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
    },
  ) => Promise<ServerWorksheetDataResponse>;
  connectSpreadsheet: (url: string, options?: { syncIntervalSeconds?: number }) => Promise<boolean>;
  connectMultipleSpreadsheets: (
    urls: string[],
    options?: { syncIntervalSeconds?: number; assignToDualPanels?: boolean },
  ) => Promise<BatchConnectResult>;
  selectConnection: (connectionId: string) => void;
  syncConnectionNow: (
    connectionId?: string,
    trigger?: SyncLogEntry['trigger'],
  ) => Promise<boolean>;
  syncWorksheet: (
    connectionId: string,
    worksheetId: string,
    trigger?: SyncLogEntry['trigger'],
  ) => Promise<boolean>;
  syncAllDashboardTargets: (trigger?: SyncLogEntry['trigger']) => Promise<void>;
  selectWorksheet: (connectionId: string, worksheetId: string) => Promise<boolean>;
  addWorksheet: (connectionId: string, input: AddWorksheetInput) => Promise<boolean>;
  removeWorksheet: (connectionId: string, worksheetId: string) => Promise<void>;
  refreshWorksheetDiscovery: (connectionId: string) => Promise<void>;
  updateConnectionSyncConfig: (
    connectionId: string,
    updates: { syncIntervalSeconds?: number; autoSyncEnabled?: boolean },
  ) => Promise<void>;
  disconnectSpreadsheet: (connectionId: string) => Promise<void>;
  updateSettings: (updates: Partial<AppSettings>) => void;
  updateDashboardConfig: (updates: Partial<DashboardMonitoringConfig>) => Promise<void>;
  updateDashboardPanel: (
    panelIndex: 0 | 1,
    updates: Partial<MonitoringPanelConfig>,
  ) => Promise<void>;
  clearSyncLogs: () => Promise<void>;
  resetWorkspace: () => void;
}

const SpreadsheetContext = createContext<SpreadsheetContextValue | null>(null);

function toStructuredError(error: unknown): SpreadsheetErrorDetails {
  if (error instanceof SpreadsheetClientError) {
    return error.toErrorDetails();
  }
  if (error instanceof UrlValidationError) {
    return {
      code: error.code,
      message: error.message,
      details: error.details,
      corsSuspected: false,
      retryable: false,
      timestamp: new Date().toISOString(),
    };
  }
  if (error instanceof ApiClientError) {
    return {
      code: 'HTTP_ERROR',
      message: error.message,
      details: error.details ?? 'Periksa server backend atau URL spreadsheet.',
      corsSuspected: false,
      httpStatus: error.status || undefined,
      retryable: error.status >= 500 || error.status === 0,
      timestamp: new Date().toISOString(),
    };
  }
  return {
    code: 'HTTP_ERROR',
    message: error instanceof Error ? error.message : 'Terjadi kesalahan saat menyinkronkan data.',
    details: 'Periksa kembali tautan Google Spreadsheet dan koneksi internet Anda.',
    corsSuspected: false,
    retryable: true,
    timestamp: new Date().toISOString(),
  };
}

export function SpreadsheetProvider({
  children,
  dataSource: injectedDataSource,
}: {
  children: ReactNode;
  dataSource?: SpreadsheetDataSource;
}) {
  const { showToast } = useToast();
  const auth = useOptionalAuth();
  const locationContext = useContext(UNSAFE_LocationContext);
  const currentPathname = locationContext?.location?.pathname ?? '';
  const isBackendMode = !injectedDataSource;
  const currentUser = auth?.user ?? null;
  const isCxRole =
    currentUser?.role === 'agent' || currentUser?.role === 'team_leader';
  const isCxWorkspaceActive = isCxRole || isCxMenuPath(currentPathname);
  const isCxWorkspaceActiveRef = useRef(isCxWorkspaceActive);
  isCxWorkspaceActiveRef.current = isCxWorkspaceActive;
  const bootstrappedUserIdRef = useRef<string | null>(null);

  const [connections, setConnections] = useState<SpreadsheetConnection[]>(() =>
    isBackendMode ? [] : loadConnections(),
  );
  const [activeConnectionId, setActiveConnectionId] = useState<string | null>(() => {
    if (isBackendMode) return loadActiveConnectionId();
    const storedActive = loadActiveConnectionId();
    const storedConns = loadConnections();
    if (storedActive && storedConns.some((c) => c.id === storedActive)) {
      return storedActive;
    }
    return storedConns[0]?.id ?? null;
  });
  const [datasetsByKey, setDatasetsByKey] = useState<Record<string, CachedWorksheetDataset>>({});
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [dashboardConfig, setDashboardConfig] = useState<DashboardMonitoringConfig>(() =>
    isBackendMode ? DEFAULT_DASHBOARD_CONFIG : loadDashboardConfig(),
  );
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>(() =>
    isBackendMode ? [] : loadSyncLogs(),
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [syncingKeys, setSyncingKeys] = useState<string[]>([]);
  const [nextSyncInSeconds, setNextSyncInSeconds] = useState<number | null>(null);
  const [connectError, setConnectError] = useState<SpreadsheetErrorDetails | null>(null);
  const [syncRevision, setSyncRevision] = useState(0);

  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const dashboardConfigRef = useRef(dashboardConfig);
  dashboardConfigRef.current = dashboardConfig;

  const activeConnectionIdRef = useRef(activeConnectionId);
  activeConnectionIdRef.current = activeConnectionId;

  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());
  const autoAbortControllersRef = useRef<Set<AbortController>>(new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const hydratedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isBackendMode) saveConnections(connections);
  }, [connections, isBackendMode]);

  useEffect(() => {
    saveActiveConnectionId(activeConnectionId);
  }, [activeConnectionId]);

  useEffect(() => {
    saveAppSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (!isBackendMode) saveDashboardConfig(dashboardConfig);
  }, [dashboardConfig, isBackendMode]);

  useEffect(() => {
    if (!isBackendMode) saveSyncLogs(syncLogs);
  }, [syncLogs, isBackendMode]);

  const loadBackendBootstrap = useCallback(async () => {
    if (
      !isBackendMode ||
      !currentUser ||
      currentUser.role === 'agent' ||
      currentUser.role === 'team_leader' ||
      isCxWorkspaceActiveRef.current
    ) {
      return;
    }
    try {
      const [sheetsRes, dashRes, logsRes] = await Promise.all([
        apiClient.listSpreadsheets(),
        apiClient.getDashboardConfig(),
        currentUser.role === 'admin' ? apiClient.listSyncLogs(50) : Promise.resolve({ logs: [] }),
      ]);
      if (isCxWorkspaceActiveRef.current) return;
      bootstrappedUserIdRef.current = currentUser.id;
      setConnections(sheetsRes.spreadsheets);
      setDashboardConfig(dashRes.config);
      setSyncLogs(logsRes.logs);
      setActiveConnectionId((prev) => {
        if (prev && sheetsRes.spreadsheets.some((c) => c.id === prev)) return prev;
        return sheetsRes.spreadsheets[0]?.id ?? null;
      });
      setSyncRevision((r) => r + 1);
    } catch {
      // Errors handled gracefully per request.
    }
  }, [isBackendMode, currentUser]);

  // Clear or hydrate workspace when auth user / route changes in Backend mode.
  // Skip loading & syncing when operating inside Menu CX (/agent/*, /cx-monitoring, agent, or team_leader).
  useEffect(() => {
    if (!isBackendMode) return;
    if (
      !currentUser ||
      currentUser.role === 'agent' ||
      currentUser.role === 'team_leader'
    ) {
      bootstrappedUserIdRef.current = null;
      setConnections([]);
      setDatasetsByKey({});
      setSyncLogs([]);
      setConnectError(null);
      return;
    }
    if (isCxWorkspaceActive) return;
    if (bootstrappedUserIdRef.current === currentUser.id) return;
    void loadBackendBootstrap();
  }, [isBackendMode, currentUser, isCxWorkspaceActive, loadBackendBootstrap]);

  const activeConnection = useMemo(
    () => connections.find((conn) => conn.id === activeConnectionId) ?? null,
    [connections, activeConnectionId],
  );

  const getDataset = useCallback(
    (connectionId: string, worksheetId: string): CachedWorksheetDataset | null => {
      return datasetsByKey[makeDatasetKey(connectionId, worksheetId)] ?? null;
    },
    [datasetsByKey],
  );

  const activeDataset = useMemo(() => {
    if (!activeConnection) {
      return null;
    }
    return datasetsByKey[makeDatasetKey(activeConnection.id, activeConnection.activeWorksheetId)] ?? null;
  }, [activeConnection, datasetsByKey]);

  const isSyncing = syncingKeys.length > 0;

  const resolvePanelTargetFromState = useCallback(
    (
      panelIndex: 0 | 1,
      conns: SpreadsheetConnection[],
      activeConnId: string | null,
      dashCfg: DashboardMonitoringConfig,
    ): {
      config: MonitoringPanelConfig;
      connection: SpreadsheetConnection | null;
      worksheet: WorksheetTab | null;
    } => {
      const panelCfg = dashCfg.panels[panelIndex];
      const fallbackConn = conns.find((c) => c.id === activeConnId) ?? conns[0] ?? null;

      const selectedConn =
        (panelCfg.connectionId
          ? conns.find((c) => c.id === panelCfg.connectionId)
          : undefined) ??
        (panelIndex === 1 &&
        !panelCfg.connectionId &&
        conns.length > 1 &&
        (!fallbackConn || fallbackConn.worksheets.length < 2)
          ? (conns.find((c) => c.id !== fallbackConn?.id) ?? fallbackConn)
          : fallbackConn);

      if (!selectedConn) {
        return { config: panelCfg, connection: null, worksheet: null };
      }

      let selectedWorksheet = panelCfg.worksheetId
        ? selectedConn.worksheets.find((w) => w.id === panelCfg.worksheetId)
        : undefined;

      if (!selectedWorksheet) {
        if (panelIndex === 0) {
          selectedWorksheet =
            selectedConn.worksheets.find((w) => w.id === selectedConn.activeWorksheetId) ??
            selectedConn.worksheets[0];
        } else {
          const leftPanelCfg = dashCfg.panels[0];
          const leftConnId = leftPanelCfg.connectionId ?? fallbackConn?.id ?? null;
          const leftWsId =
            leftPanelCfg.worksheetId ??
            fallbackConn?.activeWorksheetId ??
            fallbackConn?.worksheets[0]?.id ??
            null;

          if (selectedConn.id === leftConnId && selectedConn.worksheets.length > 1) {
            selectedWorksheet =
              selectedConn.worksheets.find((w) => w.id !== leftWsId) ??
              selectedConn.worksheets[1] ??
              selectedConn.worksheets[0];
          } else {
            selectedWorksheet =
              selectedConn.worksheets.find((w) => w.id === selectedConn.activeWorksheetId) ??
              selectedConn.worksheets[0];
          }
        }
      }

      return {
        config: panelCfg,
        connection: selectedConn,
        worksheet: selectedWorksheet ?? null,
      };
    },
    [],
  );

  const resolvePanelTarget = useCallback(
    (panelIndex: 0 | 1): ResolvedPanelTarget => {
      const { config, connection, worksheet } = resolvePanelTargetFromState(
        panelIndex,
        connections,
        activeConnectionId,
        dashboardConfig,
      );
      if (!connection || !worksheet) {
        return { config, connection, worksheet, dataset: null, isLoading: false };
      }
      const key = makeDatasetKey(connection.id, worksheet.id);
      return {
        config,
        connection,
        worksheet,
        dataset: datasetsByKey[key] ?? null,
        isLoading: syncingKeys.includes(key),
      };
    },
    [
      activeConnectionId,
      connections,
      dashboardConfig,
      datasetsByKey,
      resolvePanelTargetFromState,
      syncingKeys,
    ],
  );

  const appendSyncLog = useCallback((entry: Omit<SyncLogEntry, 'id'>) => {
    const fullEntry: SyncLogEntry = {
      ...entry,
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    };
    setSyncLogs((prev) => [fullEntry, ...prev].slice(0, 50));
  }, []);

  const clearConnectError = useCallback(() => {
    setConnectError(null);
  }, []);

  const queryServerData = useCallback(
    async (
      connectionId: string,
      params: Parameters<typeof apiClient.queryWorksheetData>[1] = {},
    ) => {
      return apiClient.queryWorksheetData(connectionId, params);
    },
    [],
  );

  const performSync = useCallback(
    async (
      connectionId: string,
      worksheetOverride?: WorksheetTab,
      trigger: SyncLogEntry['trigger'] = 'manual',
      options?: { updateActiveWorksheet?: boolean; silentToast?: boolean },
    ): Promise<boolean> => {
      if (trigger === 'auto' && isCxWorkspaceActiveRef.current) {
        return false;
      }

      const targetConnection = connectionsRef.current.find((c) => c.id === connectionId);
      if (!targetConnection || targetConnection.status === 'disconnected') {
        return false;
      }

      const targetWorksheet =
        worksheetOverride ??
        targetConnection.worksheets.find((w) => w.id === targetConnection.activeWorksheetId) ??
        targetConnection.worksheets[0];

      if (!targetWorksheet) {
        return false;
      }

      const key = makeDatasetKey(connectionId, targetWorksheet.id);
      if (trigger === 'auto' && inFlightKeysRef.current.has(key)) {
        return false;
      }

      // Backend REST API sync branch
      if (isBackendMode) {
        inFlightKeysRef.current.add(key);
        setSyncingKeys(Array.from(inFlightKeysRef.current));
        try {
          const syncRes = await apiClient.syncSpreadsheet(connectionId, {
            worksheetId: targetWorksheet.id,
            trigger: trigger === 'worksheet_change' ? 'worksheet_change' : 'manual',
            updateActiveWorksheet: options?.updateActiveWorksheet,
          });
          setConnections((prev) =>
            prev.map((c) => (c.id === connectionId ? syncRes.spreadsheet : c)),
          );
          if (currentUser?.role === 'admin') {
            const logsRes = await apiClient.listSyncLogs(50);
            setSyncLogs(logsRes.logs);
          }
          setSyncRevision((r) => r + 1);

          if (syncRes.ok && trigger === 'manual' && !options?.silentToast) {
            showToast({
              title: 'Sinkronisasi berhasil',
              description: `${syncRes.spreadsheet.lastRecordCount} baris disinkronkan.`,
              tone: 'success',
            });
          } else if (!syncRes.ok && syncRes.error && trigger !== 'auto' && !options?.silentToast) {
            showToast({
              title: 'Sinkronisasi gagal',
              description: syncRes.error.message,
              tone: 'error',
            });
          }
          return syncRes.ok;
        } catch (err) {
          const structured = toStructuredError(err);
          if (trigger !== 'auto' && !options?.silentToast) {
            showToast({
              title: 'Sinkronisasi gagal',
              description: structured.message,
              tone: 'error',
            });
          }
          return false;
        } finally {
          inFlightKeysRef.current.delete(key);
          setSyncingKeys(Array.from(inFlightKeysRef.current));
        }
      }

      // Direct injectedDataSource branch (used in unit/integration tests)
      abortControllersRef.current.get(key)?.abort();
      const controller = new AbortController();
      abortControllersRef.current.set(key, controller);
      if (trigger === 'auto') {
        autoAbortControllersRef.current.add(controller);
      }
      inFlightKeysRef.current.add(key);
      setSyncingKeys(Array.from(inFlightKeysRef.current));

      const startedAt = performance.now();
      setConnections((prev) =>
        prev.map((conn) =>
          conn.id === connectionId
            ? { ...conn, status: 'syncing', updatedAt: new Date().toISOString() }
            : conn,
        ),
      );

      try {
        const result = await injectedDataSource!.fetchWorksheetData({
          connection: targetConnection,
          worksheet: targetWorksheet,
          preferredTransport: settingsRef.current.preferredTransport,
          signal: controller.signal,
        });

        if (
          controller.signal.aborted ||
          (trigger === 'auto' && isCxWorkspaceActiveRef.current)
        ) {
          return false;
        }

        const now = new Date().toISOString();
        setDatasetsByKey((prev) => ({
          ...prev,
          [key]: {
            worksheetId: targetWorksheet.id,
            data: result.data,
            sourceUrl: result.sourceUrl,
            usedFallback: result.usedFallback,
            fetchedAt: now,
          },
        }));

        setConnections((prev) =>
          prev.map((conn) =>
            conn.id === connectionId
              ? {
                  ...conn,
                  activeWorksheetId:
                    options?.updateActiveWorksheet === false
                      ? conn.activeWorksheetId
                      : targetWorksheet.id,
                  status: 'connected',
                  lastSyncedAt: now,
                  lastAttemptAt: now,
                  lastRecordCount:
                    options?.updateActiveWorksheet === false &&
                    conn.activeWorksheetId !== targetWorksheet.id
                      ? conn.lastRecordCount
                      : result.data.rawRowCount,
                  lastError: null,
                  updatedAt: now,
                }
              : conn,
          ),
        );

        appendSyncLog({
          connectionId,
          spreadsheetTitle: targetConnection.title,
          worksheetTitle: targetWorksheet.title,
          status: 'success',
          recordsCount: result.data.rawRowCount,
          trigger,
          durationMs: result.durationMs,
          synchronizedAt: now,
        });

        setSyncRevision((r) => r + 1);

        if (trigger === 'manual' && !options?.silentToast) {
          showToast({
            title: 'Sinkronisasi berhasil',
            description: `${result.data.rawRowCount} baris dimuat dari "${targetWorksheet.title}".`,
            tone: 'success',
          });
        }

        return true;
      } catch (error) {
        if (
          (isAbortError(error) && controller.signal.aborted) ||
          (trigger === 'auto' && isCxWorkspaceActiveRef.current)
        ) {
          return false;
        }

        const structured = toStructuredError(error);
        const now = new Date().toISOString();
        const durationMs = Math.round(performance.now() - startedAt);

        setConnections((prev) =>
          prev.map((conn) =>
            conn.id === connectionId
              ? {
                  ...conn,
                  status: 'error',
                  lastAttemptAt: now,
                  lastError: structured,
                  updatedAt: now,
                }
              : conn,
          ),
        );

        appendSyncLog({
          connectionId,
          spreadsheetTitle: targetConnection.title,
          worksheetTitle: targetWorksheet.title,
          status: 'error',
          recordsCount: targetConnection.lastRecordCount,
          trigger,
          durationMs,
          errorCode: structured.code,
          errorMessage: structured.message,
          synchronizedAt: now,
        });

        if (trigger !== 'auto' && !options?.silentToast) {
          showToast({
            title: 'Sinkronisasi gagal',
            description: structured.message,
            tone: 'error',
          });
        }

        return false;
      } finally {
        autoAbortControllersRef.current.delete(controller);
        if (abortControllersRef.current.get(key) === controller) {
          abortControllersRef.current.delete(key);
          inFlightKeysRef.current.delete(key);
          setSyncingKeys(Array.from(inFlightKeysRef.current));
        }
      }
    },
    [appendSyncLog, currentUser?.role, injectedDataSource, isBackendMode, showToast],
  );

  const connectSingleInternal = useCallback(
    async (
      url: string,
      interval: number,
    ): Promise<
      | {
          ok: true;
          connection: SpreadsheetConnection;
          worksheetId: string;
          recordCount: number;
        }
      | { ok: false; error: SpreadsheetErrorDetails }
    > => {
      try {
        if (isBackendMode) {
          const res = await apiClient.connectSpreadsheet({
            url,
            syncIntervalSeconds: interval,
            autoSyncEnabled: settingsRef.current.autoSyncByDefault,
            preferredTransport: settingsRef.current.preferredTransport,
          });

          const conn = res.spreadsheet;
          const nextConns = [
            conn,
            ...connectionsRef.current.filter((item) => item.id !== conn.id),
          ];
          connectionsRef.current = nextConns;
          setConnections(nextConns);
          setActiveConnectionId(conn.id);
          return {
            ok: true,
            connection: conn,
            worksheetId: conn.activeWorksheetId,
            recordCount: conn.lastRecordCount,
          };
        }

        const result = await injectedDataSource!.connectSpreadsheet({
          url,
          syncIntervalSeconds: interval,
          autoSyncEnabled: settingsRef.current.autoSyncByDefault,
          preferredTransport: settingsRef.current.preferredTransport,
        });

        const existing = connectionsRef.current.find(
          (item) => item.spreadsheetId === result.connection.spreadsheetId,
        );

        const finalConnection: SpreadsheetConnection = existing
          ? {
              ...result.connection,
              id: existing.id,
              createdAt: existing.createdAt,
              worksheets: [
                ...result.connection.worksheets,
                ...existing.worksheets.filter(
                  (oldTab) =>
                    !result.connection.worksheets.some((newTab) => newTab.id === oldTab.id),
                ),
              ],
            }
          : result.connection;

        const activeTab =
          finalConnection.worksheets.find(
            (w) => w.id === finalConnection.activeWorksheetId,
          ) ?? finalConnection.worksheets[0];

        const nextConns = [
          finalConnection,
          ...connectionsRef.current.filter((item) => item.id !== finalConnection.id),
        ];
        connectionsRef.current = nextConns;
        setConnections(nextConns);

        const initialKey = makeDatasetKey(
          finalConnection.id,
          finalConnection.activeWorksheetId,
        );
        setDatasetsByKey((prev) => ({
          ...prev,
          [initialKey]: {
            worksheetId: finalConnection.activeWorksheetId,
            data: result.data,
            sourceUrl: result.sourceUrl,
            usedFallback: result.usedFallback,
            fetchedAt: finalConnection.lastSyncedAt ?? new Date().toISOString(),
          },
        }));

        hydratedKeysRef.current.add(initialKey);
        setActiveConnectionId(finalConnection.id);

        appendSyncLog({
          connectionId: finalConnection.id,
          spreadsheetTitle: finalConnection.title,
          worksheetTitle: activeTab?.title ?? 'Sheet 1',
          status: 'success',
          recordsCount: result.data.rawRowCount,
          trigger: 'initial',
          durationMs: result.durationMs,
          synchronizedAt: finalConnection.lastSyncedAt ?? new Date().toISOString(),
        });

        return {
          ok: true,
          connection: finalConnection,
          worksheetId: finalConnection.activeWorksheetId,
          recordCount: result.data.rawRowCount,
        };
      } catch (error) {
        return { ok: false, error: toStructuredError(error) };
      }
    },
    [appendSyncLog, injectedDataSource, isBackendMode],
  );

  const connectSpreadsheet = useCallback(
    async (url: string, options?: { syncIntervalSeconds?: number }): Promise<boolean> => {
      setIsConnecting(true);
      setConnectError(null);

      try {
        const interval = Math.max(
          5,
          options?.syncIntervalSeconds ?? settingsRef.current.defaultSyncIntervalSeconds,
        );
        const outcome = await connectSingleInternal(url, interval);
        if (!outcome.ok) {
          setConnectError(outcome.error);
          showToast({
            title: 'Koneksi gagal',
            description: outcome.error.message,
            tone: 'error',
          });
          return false;
        }

        if (isBackendMode) {
          try {
            const logsRes = await apiClient.listSyncLogs(50);
            setSyncLogs(logsRes.logs);
          } catch {
            // Keep UI responsive even if sync log refresh transiently fails.
          }
        }

        setSyncRevision((r) => r + 1);
        showToast({
          title: 'Google Spreadsheet terhubung',
          description: `${outcome.connection.title} (${outcome.recordCount} baris).`,
          tone: 'success',
        });
        return true;
      } finally {
        setIsConnecting(false);
      }
    },
    [connectSingleInternal, isBackendMode, showToast],
  );

  const connectMultipleSpreadsheets = useCallback(
    async (
      rawUrls: string[],
      options?: { syncIntervalSeconds?: number; assignToDualPanels?: boolean },
    ): Promise<BatchConnectResult> => {
      const cleanedUrls: string[] = [];
      const seenNormalized = new Set<string>();
      for (const raw of rawUrls) {
        const trimmed = raw.trim();
        if (!trimmed) continue;
        if (!seenNormalized.has(trimmed)) {
          seenNormalized.add(trimmed);
          cleanedUrls.push(trimmed);
        }
      }

      if (cleanedUrls.length === 0) {
        const emptyErr: SpreadsheetErrorDetails = {
          code: 'INVALID_URL',
          message: 'Masukkan minimal 1 URL Google Spreadsheet yang valid.',
          details: 'Tempel tautan Google Spreadsheet pada kolom Link 1 atau Link 2.',
          corsSuspected: false,
          retryable: false,
          timestamp: new Date().toISOString(),
        };
        setConnectError(emptyErr);
        return { results: [], successCount: 0, failureCount: 0 };
      }

      setIsConnecting(true);
      setConnectError(null);

      try {
        const interval = Math.max(
          5,
          options?.syncIntervalSeconds ?? settingsRef.current.defaultSyncIntervalSeconds,
        );

        const results: BatchConnectItemResult[] = [];
        const succeededTargets: Array<{
          connection: SpreadsheetConnection;
          worksheetId: string;
        }> = [];

        for (const url of cleanedUrls) {
          const outcome = await connectSingleInternal(url, interval);
          if (outcome.ok) {
            results.push({
              url,
              ok: true,
              connection: outcome.connection,
              worksheetId: outcome.worksheetId,
              recordCount: outcome.recordCount,
            });
            succeededTargets.push({
              connection: outcome.connection,
              worksheetId: outcome.worksheetId,
            });
          } else {
            results.push({
              url,
              ok: false,
              error: outcome.error,
            });
          }
        }

        const successCount = succeededTargets.length;
        const failureCount = results.length - successCount;

        if (successCount > 0) {
          const latestById = new Map<string, SpreadsheetConnection>();
          const orderedIds: string[] = [];
          for (const target of succeededTargets) {
            latestById.set(target.connection.id, target.connection);
            if (!orderedIds.includes(target.connection.id)) {
              orderedIds.push(target.connection.id);
            }
          }
          const batchConns = orderedIds
            .map((id) => latestById.get(id))
            .filter((c): c is SpreadsheetConnection => Boolean(c));
          const otherConns = connectionsRef.current.filter((c) => !latestById.has(c.id));
          const nextConns = [...batchConns, ...otherConns];
          connectionsRef.current = nextConns;
          setConnections(nextConns);
          setActiveConnectionId(succeededTargets[0].connection.id);

          if (options?.assignToDualPanels && succeededTargets.length >= 2) {
            const prevDash = dashboardConfigRef.current;
            const nextDash: DashboardMonitoringConfig = {
              ...prevDash,
              layoutMode: 'split',
              panels: [
                {
                  ...prevDash.panels[0],
                  id: 'left',
                  connectionId: succeededTargets[0].connection.id,
                  worksheetId: succeededTargets[0].worksheetId,
                },
                {
                  ...prevDash.panels[1],
                  id: 'right',
                  connectionId: succeededTargets[1].connection.id,
                  worksheetId: succeededTargets[1].worksheetId,
                },
              ],
            };
            setDashboardConfig(nextDash);
            if (isBackendMode && currentUser?.role === 'admin') {
              try {
                const dashRes = await apiClient.saveDashboardConfig(nextDash);
                setDashboardConfig(dashRes.config);
              } catch {
                // Keep local state update if save fails transiently.
              }
            }
          }

          if (isBackendMode) {
            try {
              const logsRes = await apiClient.listSyncLogs(50);
              setSyncLogs(logsRes.logs);
            } catch {
              // Keep UI responsive even if sync log refresh transiently fails.
            }
          }

          setSyncRevision((r) => r + 1);
        }

        const firstFailure = results.find((r) => !r.ok && r.error)?.error ?? null;
        if (firstFailure) {
          setConnectError(firstFailure);
        }

        if (failureCount === 0) {
          showToast({
            title:
              successCount === 1
                ? 'Google Spreadsheet terhubung'
                : `${successCount} link spreadsheet terhubung`,
            description: results
              .filter((r) => r.ok && r.connection)
              .map((r) => r.connection!.title)
              .join(' • '),
            tone: 'success',
          });
        } else if (successCount > 0) {
          showToast({
            title: `${successCount} link terhubung, ${failureCount} link gagal`,
            description: firstFailure?.message,
            tone: 'warning',
          });
        } else {
          showToast({
            title: 'Semua koneksi gagal',
            description: firstFailure?.message ?? 'Periksa kembali URL Google Spreadsheet.',
            tone: 'error',
          });
        }

        return { results, successCount, failureCount };
      } finally {
        setIsConnecting(false);
      }
    },
    [connectSingleInternal, currentUser?.role, isBackendMode, showToast],
  );

  const selectConnection = useCallback((connectionId: string) => {
    setActiveConnectionId(connectionId);
  }, []);

  const syncWorksheet = useCallback(
    async (
      connectionId: string,
      worksheetId: string,
      trigger: SyncLogEntry['trigger'] = 'manual',
    ): Promise<boolean> => {
      const conn = connectionsRef.current.find((c) => c.id === connectionId);
      const tab = conn?.worksheets.find((w) => w.id === worksheetId);
      if (!conn || !tab) {
        return false;
      }
      return performSync(connectionId, tab, trigger, {
        updateActiveWorksheet: conn.activeWorksheetId === worksheetId,
      });
    },
    [performSync],
  );

  const syncAllDashboardTargets = useCallback(
    async (trigger: SyncLogEntry['trigger'] = 'manual'): Promise<void> => {
      if (trigger === 'auto' && isCxWorkspaceActiveRef.current) {
        return;
      }
      const conns = connectionsRef.current;
      if (conns.length === 0) return;

      if (isBackendMode && trigger === 'auto') {
        await loadBackendBootstrap();
        return;
      }

      const targets = new Map<string, { connectionId: string; worksheet: WorksheetTab }>();
      const activeConn = conns.find((c) => c.id === activeConnectionIdRef.current) ?? conns[0];
      if (activeConn && activeConn.status !== 'disconnected') {
        const activeTab =
          activeConn.worksheets.find((w) => w.id === activeConn.activeWorksheetId) ??
          activeConn.worksheets[0];
        if (activeTab) {
          targets.set(makeDatasetKey(activeConn.id, activeTab.id), {
            connectionId: activeConn.id,
            worksheet: activeTab,
          });
        }
      }

      for (const idx of [0, 1] as const) {
        const resolved = resolvePanelTargetFromState(
          idx,
          conns,
          activeConnectionIdRef.current,
          dashboardConfigRef.current,
        );
        if (resolved.connection && resolved.worksheet && resolved.connection.status !== 'disconnected') {
          const key = makeDatasetKey(resolved.connection.id, resolved.worksheet.id);
          if (!targets.has(key)) {
            targets.set(key, {
              connectionId: resolved.connection.id,
              worksheet: resolved.worksheet,
            });
          }
        }
      }

      await Promise.all(
        Array.from(targets.values()).map((target) =>
          performSync(target.connectionId, target.worksheet, trigger, {
            updateActiveWorksheet: false,
            silentToast: trigger === 'auto' || targets.size > 1,
          }),
        ),
      );

      if (trigger === 'manual' && targets.size > 1) {
        showToast({
          title: 'Sinkronisasi dashboard selesai',
          description: `${targets.size} worksheet telah diperbarui.`,
          tone: 'success',
        });
      }
    },
    [isBackendMode, loadBackendBootstrap, performSync, resolvePanelTargetFromState, showToast],
  );

  const syncConnectionNow = useCallback(
    async (connectionId?: string, trigger: SyncLogEntry['trigger'] = 'manual') => {
      const targetId = connectionId ?? activeConnectionId;
      if (!targetId) return false;
      return performSync(targetId, undefined, trigger);
    },
    [activeConnectionId, performSync],
  );

  const selectWorksheet = useCallback(
    async (connectionId: string, worksheetId: string): Promise<boolean> => {
      const conn = connectionsRef.current.find((c) => c.id === connectionId);
      const tab = conn?.worksheets.find((w) => w.id === worksheetId);
      if (!conn || !tab) return false;

      setConnections((prev) =>
        prev.map((item) =>
          item.id === connectionId
            ? { ...item, activeWorksheetId: worksheetId, updatedAt: new Date().toISOString() }
            : item,
        ),
      );

      if (isBackendMode) {
        try {
          if (currentUser?.role === 'admin') {
            await apiClient.updateSpreadsheet(connectionId, { activeWorksheetId: worksheetId });
          }
          const res = await apiClient.queryWorksheetData(connectionId, {
            worksheetId,
            page: 1,
            pageSize: 50,
          });
          setDatasetsByKey((prev) => ({
            ...prev,
            [makeDatasetKey(connectionId, worksheetId)]: {
              worksheetId,
              data: toParsedDataFromServer(res),
              sourceUrl: res.sourceUrl ?? '',
              usedFallback: res.usedFallback,
              fetchedAt: res.fetchedAt ?? new Date().toISOString(),
            },
          }));
          setSyncRevision((r) => r + 1);
          return true;
        } catch {
          return false;
        }
      }

      return performSync(connectionId, tab, 'worksheet_change');
    },
    [currentUser?.role, isBackendMode, performSync],
  );

  const addWorksheet = useCallback(
    async (connectionId: string, input: AddWorksheetInput): Promise<boolean> => {
      if (isBackendMode) {
        try {
          const res = await apiClient.addWorksheet(connectionId, input);
          setConnections((prev) =>
            prev.map((c) => (c.id === connectionId ? res.spreadsheet : c)),
          );
          setSyncRevision((r) => r + 1);
          showToast({
            title: 'Worksheet ditambahkan',
            description: res.worksheet.title,
            tone: 'success',
          });
          return true;
        } catch (err) {
          const structured = toStructuredError(err);
          showToast({
            title: 'Gagal menambah worksheet',
            description: structured.message,
            tone: 'error',
          });
          return false;
        }
      }

      const conn = connectionsRef.current.find((c) => c.id === connectionId);
      if (!conn) return false;

      let newTab: WorksheetTab | null = null;
      if (input.mode === 'url') {
        try {
          const parsed = parseGoogleSpreadsheetUrl(input.tabUrl ?? '');
          if (parsed.spreadsheetId !== conn.spreadsheetId) {
            showToast({
              title: 'Spreadsheet ID berbeda',
              description: 'URL tab berasal dari spreadsheet yang berbeda.',
              tone: 'warning',
            });
            return false;
          }
          const tabId =
            parsed.sheetName && !parsed.gid
              ? `sheet:${parsed.sheetName}`
              : `gid:${parsed.gid}`;
          newTab = {
            id: tabId,
            gid: parsed.gid || undefined,
            sheetName: parsed.sheetName,
            title: input.title?.trim() || parsed.sheetName || `Worksheet (GID ${parsed.gid})`,
            source: 'manual',
          };
        } catch (err) {
          const structured = toStructuredError(err);
          showToast({
            title: 'URL worksheet tidak valid',
            description: structured.message,
            tone: 'error',
          });
          return false;
        }
      } else if (input.mode === 'gid') {
        const cleanGid = (input.gid ?? '').trim();
        if (!/^-?\d+$/.test(cleanGid)) {
          showToast({
            title: 'GID tidak valid',
            description: 'GID harus berupa angka.',
            tone: 'error',
          });
          return false;
        }
        newTab = {
          id: `gid:${cleanGid}`,
          gid: cleanGid,
          title: input.title?.trim() || `Worksheet (GID ${cleanGid})`,
          source: 'manual',
        };
      } else {
        const cleanName = (input.sheetName ?? '').trim();
        if (!cleanName) {
          showToast({
            title: 'Nama worksheet wajib diisi',
            description: 'Masukkan nama tab worksheet.',
            tone: 'error',
          });
          return false;
        }
        newTab = {
          id: `sheet:${cleanName}`,
          sheetName: cleanName,
          title: input.title?.trim() || cleanName,
          source: 'manual',
        };
      }

      setConnections((prev) =>
        prev.map((item) => {
          if (item.id !== connectionId) return item;
          const exists = item.worksheets.some((w) => w.id === newTab.id);
          const nextWorksheets = exists
            ? item.worksheets.map((w) => (w.id === newTab.id ? { ...w, title: newTab.title } : w))
            : [...item.worksheets, newTab];
          return {
            ...item,
            worksheets: nextWorksheets,
            activeWorksheetId: newTab.id,
            updatedAt: new Date().toISOString(),
          };
        }),
      );

      return performSync(connectionId, newTab, 'worksheet_change');
    },
    [isBackendMode, performSync, showToast],
  );

  const removeWorksheet = useCallback(
    async (connectionId: string, worksheetId: string) => {
      if (isBackendMode) {
        try {
          const res = await apiClient.removeWorksheet(connectionId, worksheetId);
          setConnections((prev) =>
            prev.map((c) => (c.id === connectionId ? res.spreadsheet : c)),
          );
          setSyncRevision((r) => r + 1);
          showToast({ title: 'Worksheet dihapus', tone: 'info' });
        } catch (err) {
          const structured = toStructuredError(err);
          showToast({ title: 'Gagal menghapus tab', description: structured.message, tone: 'error' });
        }
        return;
      }

      const conn = connectionsRef.current.find((c) => c.id === connectionId);
      if (!conn || conn.worksheets.length <= 1) return;

      const remaining = conn.worksheets.filter((w) => w.id !== worksheetId);
      const nextActiveId =
        conn.activeWorksheetId === worksheetId
          ? (remaining[0]?.id ?? conn.activeWorksheetId)
          : conn.activeWorksheetId;

      setConnections((prev) =>
        prev.map((item) =>
          item.id === connectionId
            ? {
                ...item,
                worksheets: remaining,
                activeWorksheetId: nextActiveId,
                updatedAt: new Date().toISOString(),
              }
            : item,
        ),
      );

      if (conn.activeWorksheetId === worksheetId && remaining[0]) {
        void performSync(connectionId, remaining[0], 'worksheet_change');
      }
    },
    [isBackendMode, performSync, showToast],
  );

  const refreshWorksheetDiscovery = useCallback(
    async (connectionId: string) => {
      if (isBackendMode) {
        try {
          const res = await apiClient.discoverWorksheets(connectionId);
          setConnections((prev) =>
            prev.map((c) => (c.id === connectionId ? res.spreadsheet : c)),
          );
          showToast({
            title: 'Daftar worksheet diperbarui',
            description: `Total ${res.spreadsheet.worksheets.length} tab terdaftar.`,
            tone: 'success',
          });
        } catch (err) {
          const structured = toStructuredError(err);
          showToast({ title: 'Gagal memuat daftar tab', description: structured.message, tone: 'warning' });
        }
        return;
      }

      const conn = connectionsRef.current.find((c) => c.id === connectionId);
      if (!conn) return;
      try {
        const result = await injectedDataSource!.discoverWorksheets(conn.spreadsheetId, conn.isPublished);
        setConnections((prev) =>
          prev.map((item) => {
            if (item.id !== connectionId) return item;
            const merged = new Map<string, WorksheetTab>();
            result.worksheets.forEach((tab) => merged.set(tab.id, tab));
            item.worksheets.forEach((tab) => {
              if (!merged.has(tab.id)) merged.set(tab.id, tab);
            });
            return {
              ...item,
              title: result.title || item.title,
              worksheets: Array.from(merged.values()),
              metadataCorsRestricted: result.corsRestricted,
              metadataNote: result.note,
              updatedAt: new Date().toISOString(),
            };
          }),
        );
      } catch {
        showToast({ title: 'Gagal memuat daftar tab', tone: 'warning' });
      }
    },
    [injectedDataSource, isBackendMode, showToast],
  );

  const updateConnectionSyncConfig = useCallback(
    async (
      connectionId: string,
      updates: { syncIntervalSeconds?: number; autoSyncEnabled?: boolean },
    ) => {
      if (isBackendMode) {
        try {
          const res = await apiClient.updateSpreadsheet(connectionId, updates);
          setConnections((prev) =>
            prev.map((c) => (c.id === connectionId ? res.spreadsheet : c)),
          );
        } catch (err) {
          const structured = toStructuredError(err);
          showToast({ title: 'Gagal memperbarui pengaturan sync', description: structured.message, tone: 'error' });
        }
        return;
      }

      setConnections((prev) =>
        prev.map((item) =>
          item.id === connectionId
            ? {
                ...item,
                syncIntervalSeconds:
                  updates.syncIntervalSeconds !== undefined
                    ? Math.max(5, updates.syncIntervalSeconds)
                    : item.syncIntervalSeconds,
                autoSyncEnabled:
                  updates.autoSyncEnabled !== undefined
                    ? updates.autoSyncEnabled
                    : item.autoSyncEnabled,
                updatedAt: new Date().toISOString(),
              }
            : item,
        ),
      );
    },
    [isBackendMode, showToast],
  );

  const disconnectSpreadsheet = useCallback(
    async (connectionId: string) => {
      if (isBackendMode) {
        try {
          await apiClient.deleteSpreadsheet(connectionId);
          const remaining = connectionsRef.current.filter((c) => c.id !== connectionId);
          setConnections(remaining);
          if (activeConnectionId === connectionId) {
            setActiveConnectionId(remaining[0]?.id ?? null);
          }
          setSyncRevision((r) => r + 1);
          showToast({ title: 'Spreadsheet dihapus dari database', tone: 'info' });
        } catch (err) {
          const structured = toStructuredError(err);
          showToast({ title: 'Gagal memutus koneksi', description: structured.message, tone: 'error' });
        }
        return;
      }

      for (const [key, controller] of abortControllersRef.current.entries()) {
        if (key.startsWith(`${connectionId}::`)) {
          controller.abort();
          abortControllersRef.current.delete(key);
          inFlightKeysRef.current.delete(key);
        }
      }
      setSyncingKeys(Array.from(inFlightKeysRef.current));

      const target = connectionsRef.current.find((c) => c.id === connectionId);
      const remaining = connectionsRef.current.filter((c) => c.id !== connectionId);
      setConnections(remaining);
      setDatasetsByKey((prev) => {
        const next: Record<string, CachedWorksheetDataset> = {};
        for (const [key, val] of Object.entries(prev)) {
          if (!key.startsWith(`${connectionId}::`)) next[key] = val;
        }
        return next;
      });
      if (activeConnectionId === connectionId) {
        setActiveConnectionId(remaining[0]?.id ?? null);
      }

      showToast({
        title: 'Koneksi diputus',
        description: target ? `${target.title} telah dihapus dari sesi aktif.` : undefined,
        tone: 'info',
      });
    },
    [activeConnectionId, isBackendMode, showToast],
  );

  const updateSettings = useCallback((updates: Partial<AppSettings>) => {
    setSettings((prev) => ({
      ...prev,
      ...updates,
      defaultSyncIntervalSeconds: Math.max(
        5,
        updates.defaultSyncIntervalSeconds ?? prev.defaultSyncIntervalSeconds,
      ),
    }));
  }, []);

  const updateDashboardConfig = useCallback(
    async (updates: Partial<DashboardMonitoringConfig>) => {
      const next = { ...dashboardConfigRef.current, ...updates };
      setDashboardConfig(next);
      if (isBackendMode && currentUser?.role === 'admin') {
        try {
          const res = await apiClient.saveDashboardConfig(next);
          setDashboardConfig(res.config);
        } catch {
          // Ignore transient errors
        }
      }
    },
    [currentUser?.role, isBackendMode],
  );

  const updateDashboardPanel = useCallback(
    async (panelIndex: 0 | 1, updates: Partial<MonitoringPanelConfig>) => {
      const prev = dashboardConfigRef.current;
      const nextPanels: DashboardMonitoringConfig['panels'] = [
        panelIndex === 0 ? { ...prev.panels[0], ...updates, id: 'left' } : prev.panels[0],
        panelIndex === 1 ? { ...prev.panels[1], ...updates, id: 'right' } : prev.panels[1],
      ];
      const next: DashboardMonitoringConfig = { ...prev, panels: nextPanels };
      setDashboardConfig(next);

      if (isBackendMode && currentUser?.role === 'admin') {
        try {
          const res = await apiClient.saveDashboardConfig(next);
          setDashboardConfig(res.config);
        } catch {
          // Ignore transient errors
        }
      }
    },
    [currentUser?.role, isBackendMode],
  );

  const clearSyncLogs = useCallback(async () => {
    if (isBackendMode) {
      try {
        await apiClient.clearSyncLogs();
        setSyncLogs([]);
        showToast({ title: 'Riwayat sinkronisasi dibersihkan', tone: 'info' });
      } catch {
        showToast({ title: 'Gagal menghapus log', tone: 'error' });
      }
      return;
    }
    setSyncLogs([]);
    showToast({ title: 'Riwayat sinkronisasi dibersihkan', tone: 'info' });
  }, [isBackendMode, showToast]);

  const resetWorkspace = useCallback(() => {
    abortControllersRef.current.forEach((ctrl) => ctrl.abort());
    abortControllersRef.current.clear();
    inFlightKeysRef.current.clear();
    setSyncingKeys([]);
    clearAllPersistedWorkspaceData();
    hydratedKeysRef.current.clear();
    if (!isBackendMode) {
      setConnections([]);
      setActiveConnectionId(null);
      setDatasetsByKey({});
      setSyncLogs([]);
      setDashboardConfig(DEFAULT_DASHBOARD_CONFIG);
    }
    setSettings(DEFAULT_APP_SETTINGS);
    setConnectError(null);
    showToast({
      title: 'Preferensi tampilan direset',
      tone: 'info',
    });
  }, [isBackendMode, showToast]);

  // Abort any in-flight auto-sync requests as soon as the user switches into Menu CX.
  useEffect(() => {
    if (!isCxWorkspaceActive) return;
    autoAbortControllersRef.current.forEach((ctrl) => ctrl.abort());
    autoAbortControllersRef.current.clear();
  }, [isCxWorkspaceActive]);

  // In unit test mode (injectedDataSource), hydrate active & panel tabs on mount.
  useEffect(() => {
    if (isBackendMode || isCxWorkspaceActive || connections.length === 0) return;

    const candidates: Array<{ connection: SpreadsheetConnection; worksheet: WorksheetTab; updateActive: boolean }> = [];
    if (activeConnection && activeConnection.status !== 'disconnected') {
      const ws =
        activeConnection.worksheets.find((w) => w.id === activeConnection.activeWorksheetId) ??
        activeConnection.worksheets[0];
      if (ws) candidates.push({ connection: activeConnection, worksheet: ws, updateActive: true });
    }
    for (const idx of [0, 1] as const) {
      const resolved = resolvePanelTargetFromState(
        idx,
        connections,
        activeConnectionId,
        dashboardConfig,
      );
      if (resolved.connection && resolved.worksheet && resolved.connection.status !== 'disconnected') {
        candidates.push({
          connection: resolved.connection,
          worksheet: resolved.worksheet,
          updateActive: false,
        });
      }
    }
    const seen = new Set<string>();
    for (const item of candidates) {
      const key = makeDatasetKey(item.connection.id, item.worksheet.id);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!datasetsByKey[key] && !hydratedKeysRef.current.has(key)) {
        hydratedKeysRef.current.add(key);
        void performSync(item.connection.id, item.worksheet, 'initial', {
          updateActiveWorksheet: item.updateActive,
          silentToast: true,
        });
      }
    }
  }, [
    activeConnection,
    activeConnectionId,
    connections,
    dashboardConfig,
    datasetsByKey,
    isBackendMode,
    isCxWorkspaceActive,
    performSync,
    resolvePanelTargetFromState,
  ]);

  // Auto-sync countdown & polling loop (15s default).
  // Completely paused inside Menu CX (/agent/*, /cx-monitoring, or agent role) so CX bucket work is uninterrupted.
  useEffect(() => {
    if (
      isCxWorkspaceActive ||
      !activeConnection ||
      !activeConnection.autoSyncEnabled ||
      activeConnection.status === 'disconnected'
    ) {
      setNextSyncInSeconds(null);
      return;
    }

    const intervalSeconds = Math.max(5, activeConnection.syncIntervalSeconds);
    let remaining = intervalSeconds;
    setNextSyncInSeconds(remaining);

    const ticker = setInterval(() => {
      if (isCxWorkspaceActiveRef.current) return;
      remaining -= 1;
      if (remaining <= 0) {
        remaining = intervalSeconds;
        setNextSyncInSeconds(remaining);
        void syncAllDashboardTargets('auto');
      } else {
        setNextSyncInSeconds(remaining);
      }
    }, 1000);

    return () => clearInterval(ticker);
  }, [
    isCxWorkspaceActive,
    activeConnection?.id,
    activeConnection?.autoSyncEnabled,
    activeConnection?.syncIntervalSeconds,
    activeConnection?.status,
    syncAllDashboardTargets,
  ]);

  useEffect(() => {
    const controllers = abortControllersRef.current;
    return () => {
      controllers.forEach((ctrl) => ctrl.abort());
    };
  }, []);

  const value = useMemo<SpreadsheetContextValue>(
    () => ({
      isBackendMode,
      syncRevision,
      connections,
      activeConnectionId,
      activeConnection,
      activeDataset,
      datasetsByKey,
      settings,
      dashboardConfig,
      syncLogs,
      isConnecting,
      isSyncing,
      syncingKeys,
      nextSyncInSeconds,
      connectError,
      clearConnectError,
      getDataset,
      resolvePanelTarget,
      queryServerData,
      connectSpreadsheet,
      connectMultipleSpreadsheets,
      selectConnection,
      syncConnectionNow,
      syncWorksheet,
      syncAllDashboardTargets,
      selectWorksheet,
      addWorksheet,
      removeWorksheet,
      refreshWorksheetDiscovery,
      updateConnectionSyncConfig,
      disconnectSpreadsheet,
      updateSettings,
      updateDashboardConfig,
      updateDashboardPanel,
      clearSyncLogs,
      resetWorkspace,
    }),
    [
      isBackendMode,
      syncRevision,
      connections,
      activeConnectionId,
      activeConnection,
      activeDataset,
      datasetsByKey,
      settings,
      dashboardConfig,
      syncLogs,
      isConnecting,
      isSyncing,
      syncingKeys,
      nextSyncInSeconds,
      connectError,
      clearConnectError,
      getDataset,
      resolvePanelTarget,
      queryServerData,
      connectSpreadsheet,
      connectMultipleSpreadsheets,
      selectConnection,
      syncConnectionNow,
      syncWorksheet,
      syncAllDashboardTargets,
      selectWorksheet,
      addWorksheet,
      removeWorksheet,
      refreshWorksheetDiscovery,
      updateConnectionSyncConfig,
      disconnectSpreadsheet,
      updateSettings,
      updateDashboardConfig,
      updateDashboardPanel,
      clearSyncLogs,
      resetWorkspace,
    ],
  );

  return <SpreadsheetContext.Provider value={value}>{children}</SpreadsheetContext.Provider>;
}

export function useSpreadsheet(): SpreadsheetContextValue {
  const ctx = useContext(SpreadsheetContext);
  if (!ctx) {
    throw new Error('useSpreadsheet must be used within SpreadsheetProvider');
  }
  return ctx;
}

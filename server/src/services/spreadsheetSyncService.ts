import crypto from 'node:crypto';
import type { SpreadsheetRepository } from '../repositories/spreadsheetRepository.js';
import type {
  CsvTransportMode,
  FilterOperator,
  ParsedSpreadsheetData,
  SpreadsheetColumn,
  SpreadsheetConnection,
  SpreadsheetErrorDetails,
  SpreadsheetRow,
  SyncLogEntry,
  WorksheetTab,
} from '../types/domain.js';
import type { WorksheetCacheService } from './cacheService.js';
import {
  discoverGoogleWorksheets,
  fetchGoogleWorksheetCsv,
  inferSlashDateOrder,
  parseGoogleSpreadsheetUrl,
  parseSpreadsheetDate,
  SpreadsheetBackendError,
} from './googleSheetsService.js';

const PURE_NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/;
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareValues(aRaw: string, bRaw: string): number {
  const a = aRaw.trim();
  const b = bRaw.trim();
  if (!a && !b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  if (PURE_NUMBER_PATTERN.test(a) && PURE_NUMBER_PATTERN.test(b)) {
    return Number(a) - Number(b);
  }
  return collator.compare(a, b);
}

function matchesOperator(value: string, query: string, operator: FilterOperator): boolean {
  const v = value.trim().toLowerCase();
  const q = query.trim().toLowerCase();
  if (!q) return true;
  switch (operator) {
    case 'contains':
      return v.includes(q);
    case 'equals':
      return v === q;
    case 'starts_with':
      return v.startsWith(q);
    case 'not_contains':
      return !v.includes(q);
  }
}

function mergeWorksheets(
  discovered: WorksheetTab[],
  existing: WorksheetTab[],
  initialGid: string,
  initialSheetName?: string,
): { worksheets: WorksheetTab[]; activeWorksheetId: string } {
  const map = new Map<string, WorksheetTab>();
  for (const tab of discovered) map.set(tab.id, tab);
  for (const tab of existing) {
    if (!map.has(tab.id)) map.set(tab.id, tab);
  }

  if (initialSheetName) {
    const matched = Array.from(map.values()).find(
      (t) => t.title.toLowerCase() === initialSheetName.toLowerCase(),
    );
    if (matched) {
      return { worksheets: Array.from(map.values()), activeWorksheetId: matched.id };
    }
  }

  const initialId = initialSheetName && !initialGid ? `sheet:${initialSheetName}` : `gid:${initialGid}`;
  if (!map.has(initialId)) {
    map.set(initialId, {
      id: initialId,
      gid: initialGid || undefined,
      sheetName: initialSheetName,
      title: initialSheetName || (initialGid === '0' ? 'Sheet 1 (GID 0)' : `Worksheet (GID ${initialGid})`),
      source: 'url',
    });
  }

  const worksheets = Array.from(map.values());
  return {
    worksheets,
    activeWorksheetId: map.has(initialId) ? initialId : (worksheets[0]?.id ?? initialId),
  };
}

export interface QueryDataParams {
  spreadsheetId: string;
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
}

export interface QueryDataResult {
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

export class SpreadsheetSyncService {
  private readonly inFlightKeys = new Set<string>();
  private schedulerTimer: ReturnType<typeof setInterval> | null = null;
  private isSchedulerRunning = false;
  private readonly lastScheduledAt = new Map<string, number>();

  constructor(
    private readonly repo: SpreadsheetRepository,
    private readonly cache: WorksheetCacheService,
  ) {}

  async registerSpreadsheet(input: {
    url: string;
    syncIntervalSeconds?: number;
    autoSyncEnabled?: boolean;
    preferredTransport?: CsvTransportMode;
  }): Promise<SpreadsheetConnection> {
    const parsedUrl = parseGoogleSpreadsheetUrl(input.url);
    const transport: CsvTransportMode = input.preferredTransport === 'gviz' ? 'gviz' : 'export';

    const [csvResult, metadata] = await Promise.all([
      fetchGoogleWorksheetCsv({
        spreadsheetId: parsedUrl.spreadsheetId,
        isPublished: parsedUrl.isPublished,
        gid: parsedUrl.gid,
        sheetName: parsedUrl.sheetName,
        mode: transport,
      }),
      discoverGoogleWorksheets(parsedUrl.spreadsheetId, parsedUrl.isPublished),
    ]);

    const existing = await this.repo.findByGoogleSpreadsheetId(parsedUrl.spreadsheetId);
    const { worksheets, activeWorksheetId } = mergeWorksheets(
      metadata.worksheets,
      existing?.worksheets ?? [],
      parsedUrl.gid,
      parsedUrl.sheetName,
    );

    const now = new Date().toISOString();
    const id = existing?.id ?? `conn_${crypto.randomBytes(6).toString('hex')}`;
    const shortId = parsedUrl.spreadsheetId.slice(0, 12);

    const conn: SpreadsheetConnection = {
      id,
      spreadsheetId: parsedUrl.spreadsheetId,
      isPublished: parsedUrl.isPublished,
      title: metadata.title || existing?.title || `Google Sheet (${shortId}…)`,
      originalUrl: parsedUrl.normalizedUrl,
      activeWorksheetId,
      worksheets,
      syncIntervalSeconds: Math.max(5, input.syncIntervalSeconds ?? existing?.syncIntervalSeconds ?? 15),
      autoSyncEnabled: input.autoSyncEnabled ?? existing?.autoSyncEnabled ?? true,
      preferredTransport: transport,
      status: 'connected',
      lastSyncedAt: now,
      lastAttemptAt: now,
      lastRecordCount: csvResult.data.rawRowCount,
      lastError: null,
      metadataCorsRestricted: metadata.corsRestricted,
      metadataNote: metadata.note,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    const saved = await this.repo.upsertSpreadsheet(conn);
    await this.repo.saveWorksheetSnapshot({
      spreadsheetRefId: saved.id,
      worksheetKey: activeWorksheetId,
      data: csvResult.data,
      sourceUrl: csvResult.sourceUrl,
      usedFallback: csvResult.usedFallback,
      fetchedAt: now,
    });

    this.cache.set(saved.id, activeWorksheetId, {
      data: csvResult.data,
      sourceUrl: csvResult.sourceUrl,
      usedFallback: csvResult.usedFallback,
      fetchedAt: now,
    });

    const activeTab = saved.worksheets.find((w) => w.id === activeWorksheetId);
    await this.repo.appendSyncLog({
      connectionId: saved.id,
      spreadsheetTitle: saved.title,
      worksheetTitle: activeTab?.title ?? 'Sheet 1',
      status: 'success',
      recordsCount: csvResult.data.rawRowCount,
      trigger: 'initial',
      durationMs: 0,
      synchronizedAt: now,
    });

    this.lastScheduledAt.set(saved.id, Date.now());
    return saved;
  }

  async syncWorksheet(
    connectionId: string,
    worksheetId?: string,
    trigger: SyncLogEntry['trigger'] = 'manual',
    options?: { updateActiveWorksheet?: boolean },
  ): Promise<{ ok: boolean; connection: SpreadsheetConnection; error?: SpreadsheetErrorDetails }> {
    const conn = await this.repo.getSpreadsheetById(connectionId);
    if (!conn) {
      throw new SpreadsheetBackendError({
        code: 'SPREADSHEET_NOT_FOUND',
        message: 'Spreadsheet tidak ditemukan.',
        details: `ID koneksi ${connectionId} tidak terdaftar.`,
        httpStatus: 404,
      });
    }

    const tab =
      (worksheetId ? conn.worksheets.find((w) => w.id === worksheetId) : undefined) ??
      conn.worksheets.find((w) => w.id === conn.activeWorksheetId) ??
      conn.worksheets[0];

    if (!tab) {
      throw new SpreadsheetBackendError({
        code: 'WORKSHEET_NOT_FOUND',
        message: 'Worksheet tidak ditemukan.',
        details: 'Tidak ada worksheet terdaftar untuk spreadsheet ini.',
        httpStatus: 404,
      });
    }

    const flightKey = `${conn.id}::${tab.id}`;
    if (this.inFlightKeys.has(flightKey)) {
      return { ok: true, connection: conn };
    }

    this.inFlightKeys.add(flightKey);
    const startedAt = Date.now();

    try {
      const result = await fetchGoogleWorksheetCsv({
        spreadsheetId: conn.spreadsheetId,
        isPublished: conn.isPublished,
        gid: tab.gid,
        sheetName: tab.sheetName,
        mode: conn.preferredTransport,
      });

      const now = new Date().toISOString();
      const durationMs = Date.now() - startedAt;

      await this.repo.saveWorksheetSnapshot({
        spreadsheetRefId: conn.id,
        worksheetKey: tab.id,
        data: result.data,
        sourceUrl: result.sourceUrl,
        usedFallback: result.usedFallback,
        fetchedAt: now,
      });

      this.cache.set(conn.id, tab.id, {
        data: result.data,
        sourceUrl: result.sourceUrl,
        usedFallback: result.usedFallback,
        fetchedAt: now,
      });

      await this.repo.updateSyncStatus(conn.id, {
        status: 'connected',
        lastSyncedAt: now,
        lastAttemptAt: now,
        lastRecordCount:
          options?.updateActiveWorksheet === false && conn.activeWorksheetId !== tab.id
            ? conn.lastRecordCount
            : result.data.rawRowCount,
        lastError: null,
        activeWorksheetId:
          options?.updateActiveWorksheet === false ? conn.activeWorksheetId : tab.id,
      });

      await this.repo.appendSyncLog({
        connectionId: conn.id,
        spreadsheetTitle: conn.title,
        worksheetTitle: tab.title,
        status: 'success',
        recordsCount: result.data.rawRowCount,
        trigger,
        durationMs,
        synchronizedAt: now,
      });

      const updated = (await this.repo.getSpreadsheetById(conn.id)) ?? conn;
      return { ok: true, connection: updated };
    } catch (err) {
      const now = new Date().toISOString();
      const durationMs = Date.now() - startedAt;
      const structured: SpreadsheetErrorDetails =
        err instanceof SpreadsheetBackendError
          ? err.toErrorDetails()
          : {
              code: 'HTTP_ERROR',
              message: err instanceof Error ? err.message : 'Gagal sinkronisasi spreadsheet.',
              details: 'Kesalahan jaringan atau Google Sheets tidak merespons.',
              corsSuspected: false,
              retryable: true,
              timestamp: now,
            };

      await this.repo.updateSyncStatus(conn.id, {
        status: 'error',
        lastAttemptAt: now,
        lastError: structured,
      });

      await this.repo.appendSyncLog({
        connectionId: conn.id,
        spreadsheetTitle: conn.title,
        worksheetTitle: tab.title,
        status: 'error',
        recordsCount: conn.lastRecordCount,
        trigger,
        durationMs,
        errorCode: structured.code,
        errorMessage: structured.message,
        synchronizedAt: now,
      });

      const updated = (await this.repo.getSpreadsheetById(conn.id)) ?? conn;
      return { ok: false, connection: updated, error: structured };
    } finally {
      this.inFlightKeys.delete(flightKey);
    }
  }

  async discoverWorksheetsForConnection(connectionId: string): Promise<SpreadsheetConnection> {
    const conn = await this.repo.getSpreadsheetById(connectionId);
    if (!conn) {
      throw new SpreadsheetBackendError({
        code: 'SPREADSHEET_NOT_FOUND',
        message: 'Spreadsheet tidak ditemukan.',
        details: `ID ${connectionId} tidak terdaftar.`,
        httpStatus: 404,
      });
    }

    const meta = await discoverGoogleWorksheets(conn.spreadsheetId, conn.isPublished);
    for (const tab of meta.worksheets) {
      await this.repo.addOrUpdateWorksheet(conn.id, tab);
    }
    if (meta.title) {
      await this.repo.updateSpreadsheetSettings(conn.id, { title: meta.title });
    }
    return (await this.repo.getSpreadsheetById(conn.id)) ?? conn;
  }

  async getOrLoadWorksheetDataset(
    conn: SpreadsheetConnection,
    worksheetId: string,
  ): Promise<{
    data: ParsedSpreadsheetData;
    sourceUrl: string;
    usedFallback: boolean;
    fetchedAt: string;
  } | null> {
    const cached = this.cache.get(conn.id, worksheetId) ?? this.cache.getStale(conn.id, worksheetId);
    if (cached) return cached;

    const fromDb = await this.repo.loadWorksheetSnapshot(conn.id, worksheetId);
    if (fromDb) {
      this.cache.set(conn.id, worksheetId, fromDb);
      return fromDb;
    }

    const syncRes = await this.syncWorksheet(conn.id, worksheetId, 'initial', {
      updateActiveWorksheet: false,
    });
    if (!syncRes.ok) {
      return this.repo.loadWorksheetSnapshot(conn.id, worksheetId);
    }
    return this.cache.getStale(conn.id, worksheetId);
  }

  async queryWorksheetData(params: QueryDataParams): Promise<QueryDataResult> {
    const conn = await this.repo.getSpreadsheetById(params.spreadsheetId);
    if (!conn) {
      throw new SpreadsheetBackendError({
        code: 'SPREADSHEET_NOT_FOUND',
        message: 'Spreadsheet tidak ditemukan.',
        details: `ID ${params.spreadsheetId} tidak terdaftar.`,
        httpStatus: 404,
      });
    }

    const worksheet =
      (params.worksheetId ? conn.worksheets.find((w) => w.id === params.worksheetId) : undefined) ??
      conn.worksheets.find((w) => w.id === conn.activeWorksheetId) ??
      conn.worksheets[0];

    if (!worksheet) {
      throw new SpreadsheetBackendError({
        code: 'WORKSHEET_NOT_FOUND',
        message: 'Worksheet tidak ditemukan.',
        details: 'Worksheet tidak tersedia pada spreadsheet ini.',
        httpStatus: 404,
      });
    }

    const snapshot = await this.getOrLoadWorksheetDataset(conn, worksheet.id);
    const columns = snapshot?.data.columns ?? [];
    const allRows = snapshot?.data.rows ?? [];
    const dateColumnKey = snapshot?.data.dateColumnKey ?? null;

    const q = (params.q ?? '').trim();
    const operator: FilterOperator = params.operator ?? 'contains';
    const targetCol = params.column && params.column !== 'all' ? params.column : null;
    const colFilters = (params.columnFilters ?? []).filter((f) => f.value.trim() !== '');

    let todayStart = 0;
    let todayEnd = 0;
    if (params.dateFilter === 'today' && dateColumnKey) {
      const now = new Date();
      todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
      todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
    }

    let filtered = allRows;
    if (q || colFilters.length > 0 || (params.dateFilter === 'today' && dateColumnKey)) {
      filtered = allRows.filter((row) => {
        if (params.dateFilter === 'today' && dateColumnKey) {
          const ts = row.__timestampMs;
          if (ts === null || ts === undefined || ts < todayStart || ts > todayEnd) {
            return false;
          }
        }

        if (q) {
          if (targetCol) {
            if (!matchesOperator(row.cells[targetCol] ?? '', q, operator)) {
              return false;
            }
          } else if (operator === 'not_contains') {
            if (!columns.every((c) => matchesOperator(row.cells[c.key] ?? '', q, 'not_contains'))) {
              return false;
            }
          } else {
            if (!columns.some((c) => matchesOperator(row.cells[c.key] ?? '', q, operator))) {
              return false;
            }
          }
        }

        for (const cf of colFilters) {
          const cellVal = (row.cells[cf.columnKey] ?? '').toLowerCase();
          if (!cellVal.includes(cf.value.trim().toLowerCase())) {
            return false;
          }
        }

        return true;
      });
    }

    const effectiveSortBy =
      params.sortBy === 'none'
        ? null
        : params.sortBy && columns.some((c) => c.key === params.sortBy)
          ? params.sortBy
          : dateColumnKey;
    const effectiveSortDir: 'asc' | 'desc' | null = effectiveSortBy
      ? (params.sortDir ?? (effectiveSortBy === dateColumnKey ? 'desc' : 'asc'))
      : null;

    let sorted = filtered;
    if (effectiveSortBy && effectiveSortDir) {
      const mult = effectiveSortDir === 'asc' ? 1 : -1;
      const isDateCol = effectiveSortBy === dateColumnKey;
      let dynamicDateMap: Map<string, number> | null = null;

      if (!isDateCol) {
        const sample = filtered.slice(0, 40).map((r) => r.cells[effectiveSortBy] ?? '').filter(Boolean);
        if (sample.length > 0) {
          const order = inferSlashDateOrder(sample);
          const hits = sample.filter((v) => parseSpreadsheetDate(v, order) !== null).length;
          if (hits / sample.length >= 0.6) {
            dynamicDateMap = new Map();
            for (const r of filtered) {
              const ts = parseSpreadsheetDate(r.cells[effectiveSortBy] ?? '', order);
              if (ts !== null) dynamicDateMap.set(r.__rowId, ts);
            }
          }
        }
      }

      sorted = [...filtered].sort((a, b) => {
        if (isDateCol) {
          const tsA = a.__timestampMs;
          const tsB = b.__timestampMs;
          if (tsA !== null && tsA !== undefined && tsB !== null && tsB !== undefined && tsA !== tsB) {
            return (tsA - tsB) * mult;
          }
          if (tsA !== null && tsA !== undefined && (tsB === null || tsB === undefined)) return -1;
          if ((tsA === null || tsA === undefined) && tsB !== null && tsB !== undefined) return 1;
        } else if (dynamicDateMap) {
          const tsA = dynamicDateMap.get(a.__rowId);
          const tsB = dynamicDateMap.get(b.__rowId);
          if (tsA !== undefined && tsB !== undefined && tsA !== tsB) {
            return (tsA - tsB) * mult;
          }
        }

        const base = compareValues(a.cells[effectiveSortBy] ?? '', b.cells[effectiveSortBy] ?? '');
        if (base !== 0) return base * mult;
        return (a.__rowNumber - b.__rowNumber) * mult;
      });
    }

    const pageSize = Math.min(Math.max(1, params.pageSize ?? 25), 200);
    const totalItems = sorted.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    const page = Math.min(Math.max(1, params.page ?? 1), totalPages);
    const startIdx = (page - 1) * pageSize;
    const pagedRows = sorted.slice(startIdx, startIdx + pageSize);

    const columnSuggestions: Record<string, string[]> = {};
    for (const col of columns) {
      const uniq = new Set<string>();
      for (const row of allRows) {
        const val = (row.cells[col.key] ?? '').trim();
        if (val) {
          uniq.add(val);
          if (uniq.size >= 30) break;
        }
      }
      columnSuggestions[col.key] = Array.from(uniq).sort((a, b) => collator.compare(a, b));
    }

    return {
      spreadsheet: conn,
      worksheet,
      columns,
      rows: pagedRows,
      totalItems,
      rawRowCount: allRows.length,
      page,
      pageSize,
      totalPages,
      dateColumnKey,
      sortBy: effectiveSortBy,
      sortDir: effectiveSortDir,
      fetchedAt: snapshot?.fetchedAt ?? null,
      sourceUrl: snapshot?.sourceUrl ?? null,
      usedFallback: snapshot?.usedFallback ?? false,
      columnSuggestions,
    };
  }

  startScheduler(): void {
    if (this.schedulerTimer) return;

    this.schedulerTimer = setInterval(() => {
      void this.runDueSyncs();
    }, 2000);
  }

  stopScheduler(): void {
    if (this.schedulerTimer) {
      clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  async runDueSyncs(): Promise<void> {
    if (this.isSchedulerRunning) return;
    this.isSchedulerRunning = true;
    try {
      const [connections, dashConfig] = await Promise.all([
        this.repo.listSpreadsheets(),
        this.repo.getDashboardConfig(),
      ]);
      const now = Date.now();

      for (const conn of connections) {
        if (!conn.autoSyncEnabled || conn.status === 'disconnected') continue;
        const intervalMs = Math.max(5, conn.syncIntervalSeconds) * 1000;
        const lastRun = this.lastScheduledAt.get(conn.id) ?? 0;
        if (now - lastRun < intervalMs) continue;

        this.lastScheduledAt.set(conn.id, now);

        const worksheetsToSync = new Set<string>([conn.activeWorksheetId]);
        for (const panel of dashConfig.panels) {
          if (panel.connectionId === conn.id && panel.worksheetId) {
            worksheetsToSync.add(panel.worksheetId);
          }
        }
        if (conn.worksheets.length > 1 && dashConfig.panels.some((p) => !p.worksheetId)) {
          worksheetsToSync.add(conn.worksheets[0].id);
          worksheetsToSync.add(conn.worksheets[1].id);
        }

        await Promise.all(
          Array.from(worksheetsToSync).map((wsId) =>
            this.syncWorksheet(conn.id, wsId, 'auto', {
              updateActiveWorksheet: wsId === conn.activeWorksheetId,
            }),
          ),
        );
        this.lastScheduledAt.set(conn.id, Date.now());
      }
    } catch {
      // Keep scheduler alive on transient DB/network errors.
    } finally {
      this.isSchedulerRunning = false;
    }
  }
}

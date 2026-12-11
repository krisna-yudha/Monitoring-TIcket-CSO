import type {
  CsvTransportMode,
  ParsedSpreadsheetData,
  SpreadsheetConnection,
  WorksheetTab,
} from '../../types/spreadsheet';
import {
  fetchSpreadsheetMetadata,
  fetchWorksheetCsv,
  type MetadataDiscoveryResult,
} from './googleSheetsClient';
import { parseGoogleSpreadsheetUrl } from './urlParser';

export interface ConnectSpreadsheetRequest {
  url: string;
  syncIntervalSeconds: number;
  autoSyncEnabled: boolean;
  preferredTransport: CsvTransportMode;
  signal?: AbortSignal;
}

export interface ConnectSpreadsheetResponse {
  connection: SpreadsheetConnection;
  data: ParsedSpreadsheetData;
  sourceUrl: string;
  usedFallback: boolean;
  durationMs: number;
}

export interface SyncWorksheetRequest {
  connection: SpreadsheetConnection;
  worksheet: WorksheetTab;
  preferredTransport: CsvTransportMode;
  signal?: AbortSignal;
}

export interface SyncWorksheetResponse {
  data: ParsedSpreadsheetData;
  sourceUrl: string;
  usedFallback: boolean;
  durationMs: number;
  metadata?: MetadataDiscoveryResult;
}

/**
 * Abstraction matching `.backend.md` REST API responsibilities so the frontend
 * can later swap from direct Google CSV export to Laravel / Node.js endpoints
 * without refactoring UI components.
 */
export interface SpreadsheetDataSource {
  readonly mode: 'direct-csv' | 'rest-api';
  connectSpreadsheet(req: ConnectSpreadsheetRequest): Promise<ConnectSpreadsheetResponse>;
  fetchWorksheetData(req: SyncWorksheetRequest): Promise<SyncWorksheetResponse>;
  discoverWorksheets(
    spreadsheetId: string,
    isPublished?: boolean,
    signal?: AbortSignal,
  ): Promise<MetadataDiscoveryResult>;
}

function mergeWorksheets(
  discovered: WorksheetTab[],
  initialGid: string,
  initialSheetName?: string,
): { worksheets: WorksheetTab[]; activeWorksheetId: string } {
  const map = new Map<string, WorksheetTab>();

  for (const tab of discovered) {
    map.set(tab.id, tab);
  }

  if (initialSheetName) {
    const matchedByName = discovered.find(
      (tab) => tab.title.toLowerCase() === initialSheetName.toLowerCase(),
    );
    if (matchedByName) {
      return { worksheets: Array.from(map.values()), activeWorksheetId: matchedByName.id };
    }
  }

  const initialId = initialSheetName && !initialGid ? `sheet:${initialSheetName}` : `gid:${initialGid}`;
  if (!map.has(initialId)) {
    map.set(initialId, {
      id: initialId,
      gid: initialGid || undefined,
      sheetName: initialSheetName,
      title: initialSheetName
        ? initialSheetName
        : initialGid === '0'
          ? 'Sheet 1 (GID 0)'
          : `Worksheet (GID ${initialGid})`,
      source: 'url',
    });
  }

  const worksheets = Array.from(map.values());
  const activeWorksheetId = map.has(initialId)
    ? initialId
    : (worksheets[0]?.id ?? initialId);

  return { worksheets, activeWorksheetId };
}

export function createGoogleCsvDataSource(): SpreadsheetDataSource {
  return {
    mode: 'direct-csv',

    async connectSpreadsheet({
      url,
      syncIntervalSeconds,
      autoSyncEnabled,
      preferredTransport,
      signal,
    }) {
      const startedAt = performance.now();
      const parsedUrl = parseGoogleSpreadsheetUrl(url);

      const [csvResult, metadataResult] = await Promise.all([
        fetchWorksheetCsv({
          spreadsheetId: parsedUrl.spreadsheetId,
          isPublished: parsedUrl.isPublished,
          gid: parsedUrl.gid,
          sheetName: parsedUrl.sheetName,
          mode: preferredTransport,
          signal,
        }),
        fetchSpreadsheetMetadata(parsedUrl.spreadsheetId, parsedUrl.isPublished, signal).catch(
          (err): MetadataDiscoveryResult => {
            if (err instanceof DOMException && err.name === 'AbortError') {
              throw err;
            }
            return {
              worksheets: [],
              corsRestricted: true,
              note: 'Metadata tab worksheet tidak dapat diambil.',
            };
          },
        ),
      ]);

      const { worksheets, activeWorksheetId } = mergeWorksheets(
        metadataResult.worksheets,
        parsedUrl.gid,
        parsedUrl.sheetName,
      );

      const now = new Date().toISOString();
      const shortId = parsedUrl.spreadsheetId.slice(0, 12);
      const connection: SpreadsheetConnection = {
        id: `conn_${parsedUrl.spreadsheetId}_${Date.now().toString(36)}`,
        spreadsheetId: parsedUrl.spreadsheetId,
        isPublished: parsedUrl.isPublished,
        title: metadataResult.title || `Google Sheet (${shortId}…)`,
        originalUrl: parsedUrl.normalizedUrl,
        activeWorksheetId,
        worksheets,
        syncIntervalSeconds: Math.max(5, syncIntervalSeconds),
        autoSyncEnabled,
        status: 'connected',
        lastSyncedAt: now,
        lastAttemptAt: now,
        lastRecordCount: csvResult.data.rawRowCount,
        lastError: null,
        metadataCorsRestricted: metadataResult.corsRestricted,
        metadataNote: metadataResult.note,
        createdAt: now,
        updatedAt: now,
      };

      return {
        connection,
        data: csvResult.data,
        sourceUrl: csvResult.sourceUrl,
        usedFallback: csvResult.usedFallback,
        durationMs: Math.round(performance.now() - startedAt),
      };
    },

    async fetchWorksheetData({ connection, worksheet, preferredTransport, signal }) {
      const startedAt = performance.now();
      const csvResult = await fetchWorksheetCsv({
        spreadsheetId: connection.spreadsheetId,
        isPublished: connection.isPublished,
        gid: worksheet.gid,
        sheetName: worksheet.sheetName,
        mode: preferredTransport,
        signal,
      });

      return {
        data: csvResult.data,
        sourceUrl: csvResult.sourceUrl,
        usedFallback: csvResult.usedFallback,
        durationMs: Math.round(performance.now() - startedAt),
      };
    },

    async discoverWorksheets(spreadsheetId, isPublished = false, signal) {
      return fetchSpreadsheetMetadata(spreadsheetId, isPublished, signal);
    },
  };
}

import crypto from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { chunkByByteBudget, safeRelease, safeRollback } from '../db/database.js';
import type {
  ConnectionStatus,
  CsvTransportMode,
  DashboardMonitoringConfig,
  ParsedSpreadsheetData,
  SpreadsheetColumn,
  SpreadsheetConnection,
  SpreadsheetErrorDetails,
  SpreadsheetRow,
  SyncLogEntry,
  WorksheetTab,
} from '../types/domain.js';

interface SpreadsheetRowDb extends RowDataPacket {
  id: string;
  name: string;
  spreadsheet_url: string;
  spreadsheet_id: string;
  is_published: number;
  active_worksheet_id: string;
  sync_interval_seconds: number;
  auto_sync_enabled: number;
  preferred_transport: string;
  status: string;
  last_synced_at: string | null;
  last_attempt_at: string | null;
  last_record_count: number;
  last_error_json: string | null;
  metadata_cors_restricted: number;
  metadata_note: string | null;
  created_at: string;
  updated_at: string;
}

interface WorksheetRowDb extends RowDataPacket {
  id: string;
  spreadsheet_ref_id: string;
  worksheet_key: string;
  worksheet_gid: string | null;
  worksheet_name: string | null;
  title: string;
  source: 'discovered' | 'url' | 'manual';
}

interface SnapshotRowDb extends RowDataPacket {
  columns_json: string;
  raw_row_count: number;
  date_column_key: string | null;
  source_url: string;
  used_fallback: number;
  fetched_at: string;
}

interface DataRowDb extends RowDataPacket {
  row_id: string;
  row_number: number;
  row_timestamp_ms: number | null;
  cells_json: string;
}

interface SyncLogRowDb extends RowDataPacket {
  id: string;
  spreadsheet_ref_id: string;
  spreadsheet_title: string;
  worksheet_title: string;
  status: 'success' | 'error';
  records_count: number;
  trigger_type: 'initial' | 'auto' | 'manual' | 'worksheet_change';
  duration_ms: number;
  error_code: string | null;
  error_message: string | null;
  synchronized_at: string;
}

interface DashboardConfigRowDb extends RowDataPacket {
  title: string;
  subtitle: string;
  layout_mode: 'split' | 'single';
  panels_json: string;
}

export class SpreadsheetRepository {
  constructor(private readonly pool: Pool) {}

  private mapConnection(
    row: SpreadsheetRowDb,
    worksheets: WorksheetTab[],
  ): SpreadsheetConnection {
    let lastError: SpreadsheetErrorDetails | null = null;
    if (row.last_error_json) {
      try {
        lastError = JSON.parse(row.last_error_json) as SpreadsheetErrorDetails;
      } catch {
        lastError = null;
      }
    }

    return {
      id: row.id,
      spreadsheetId: row.spreadsheet_id,
      isPublished: Boolean(row.is_published),
      title: row.name,
      originalUrl: row.spreadsheet_url,
      activeWorksheetId: row.active_worksheet_id,
      worksheets,
      syncIntervalSeconds: row.sync_interval_seconds,
      autoSyncEnabled: Boolean(row.auto_sync_enabled),
      preferredTransport: (row.preferred_transport === 'gviz' ? 'gviz' : 'export') as CsvTransportMode,
      status: row.status as ConnectionStatus,
      lastSyncedAt: row.last_synced_at,
      lastAttemptAt: row.last_attempt_at,
      lastRecordCount: row.last_record_count,
      lastError,
      metadataCorsRestricted: Boolean(row.metadata_cors_restricted),
      metadataNote: row.metadata_note ?? undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async listSpreadsheets(): Promise<SpreadsheetConnection[]> {
    const [sheetRows] = await this.pool.query<SpreadsheetRowDb[]>(
      'SELECT * FROM spreadsheets ORDER BY updated_at DESC',
    );
    if (sheetRows.length === 0) return [];

    const [wsRows] = await this.pool.query<WorksheetRowDb[]>(
      'SELECT * FROM worksheets ORDER BY created_at ASC',
    );
    const wsBySheet = new Map<string, WorksheetTab[]>();
    for (const ws of wsRows) {
      const list = wsBySheet.get(ws.spreadsheet_ref_id) ?? [];
      list.push({
        id: ws.worksheet_key,
        gid: ws.worksheet_gid ?? undefined,
        sheetName: ws.worksheet_name ?? undefined,
        title: ws.title,
        source: ws.source,
      });
      wsBySheet.set(ws.spreadsheet_ref_id, list);
    }

    return sheetRows.map((row) => this.mapConnection(row, wsBySheet.get(row.id) ?? []));
  }

  async getSpreadsheetById(id: string): Promise<SpreadsheetConnection | null> {
    const [rows] = await this.pool.query<SpreadsheetRowDb[]>(
      'SELECT * FROM spreadsheets WHERE id = ? LIMIT 1',
      [id],
    );
    const row = rows[0];
    if (!row) return null;

    const [wsRows] = await this.pool.query<WorksheetRowDb[]>(
      'SELECT * FROM worksheets WHERE spreadsheet_ref_id = ? ORDER BY created_at ASC',
      [id],
    );
    const worksheets: WorksheetTab[] = wsRows.map((ws) => ({
      id: ws.worksheet_key,
      gid: ws.worksheet_gid ?? undefined,
      sheetName: ws.worksheet_name ?? undefined,
      title: ws.title,
      source: ws.source,
    }));
    return this.mapConnection(row, worksheets);
  }

  async findByGoogleSpreadsheetId(spreadsheetId: string): Promise<SpreadsheetConnection | null> {
    const [rows] = await this.pool.query<SpreadsheetRowDb[]>(
      'SELECT * FROM spreadsheets WHERE spreadsheet_id = ? LIMIT 1',
      [spreadsheetId],
    );
    return rows[0] ? this.getSpreadsheetById(rows[0].id) : null;
  }

  async upsertSpreadsheet(conn: SpreadsheetConnection): Promise<SpreadsheetConnection> {
    const dbConn = await this.pool.getConnection();
    try {
      await dbConn.beginTransaction();
      await dbConn.query(
        `INSERT INTO spreadsheets (
          id, name, spreadsheet_url, spreadsheet_id, is_published, active_worksheet_id,
          sync_interval_seconds, auto_sync_enabled, preferred_transport, status,
          last_synced_at, last_attempt_at, last_record_count, last_error_json,
          metadata_cors_restricted, metadata_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          name = VALUES(name),
          spreadsheet_url = VALUES(spreadsheet_url),
          is_published = VALUES(is_published),
          active_worksheet_id = VALUES(active_worksheet_id),
          sync_interval_seconds = VALUES(sync_interval_seconds),
          auto_sync_enabled = VALUES(auto_sync_enabled),
          preferred_transport = VALUES(preferred_transport),
          status = VALUES(status),
          last_synced_at = VALUES(last_synced_at),
          last_attempt_at = VALUES(last_attempt_at),
          last_record_count = VALUES(last_record_count),
          last_error_json = VALUES(last_error_json),
          metadata_cors_restricted = VALUES(metadata_cors_restricted),
          metadata_note = VALUES(metadata_note),
          updated_at = VALUES(updated_at)`,
        [
          conn.id,
          conn.title,
          conn.originalUrl,
          conn.spreadsheetId,
          conn.isPublished ? 1 : 0,
          conn.activeWorksheetId,
          conn.syncIntervalSeconds,
          conn.autoSyncEnabled ? 1 : 0,
          conn.preferredTransport,
          conn.status,
          conn.lastSyncedAt,
          conn.lastAttemptAt,
          conn.lastRecordCount,
          conn.lastError ? JSON.stringify(conn.lastError) : null,
          conn.metadataCorsRestricted ? 1 : 0,
          conn.metadataNote ?? null,
          conn.createdAt,
          conn.updatedAt,
        ],
      );

      for (const tab of conn.worksheets) {
        const wsDbId = `${conn.id}__${tab.id}`;
        await dbConn.query(
          `INSERT INTO worksheets (
            id, spreadsheet_ref_id, worksheet_key, worksheet_gid, worksheet_name, title, source, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON DUPLICATE KEY UPDATE
            worksheet_gid = VALUES(worksheet_gid),
            worksheet_name = VALUES(worksheet_name),
            title = VALUES(title),
            updated_at = VALUES(updated_at)`,
          [
            wsDbId,
            conn.id,
            tab.id,
            tab.gid ?? null,
            tab.sheetName ?? null,
            tab.title,
            tab.source,
            conn.createdAt,
            conn.updatedAt,
          ],
        );
      }

      await dbConn.commit();
    } catch (err) {
      await dbConn.rollback();
      throw err;
    } finally {
      dbConn.release();
    }

    return (await this.getSpreadsheetById(conn.id)) ?? conn;
  }

  async updateSpreadsheetSettings(
    id: string,
    updates: {
      title?: string;
      activeWorksheetId?: string;
      syncIntervalSeconds?: number;
      autoSyncEnabled?: boolean;
      preferredTransport?: CsvTransportMode;
    },
  ): Promise<SpreadsheetConnection | null> {
    const existing = await this.getSpreadsheetById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    await this.pool.query(
      `UPDATE spreadsheets SET
        name = ?, active_worksheet_id = ?, sync_interval_seconds = ?,
        auto_sync_enabled = ?, preferred_transport = ?, updated_at = ?
       WHERE id = ?`,
      [
        updates.title?.trim() || existing.title,
        updates.activeWorksheetId ?? existing.activeWorksheetId,
        updates.syncIntervalSeconds !== undefined
          ? Math.max(5, updates.syncIntervalSeconds)
          : existing.syncIntervalSeconds,
        updates.autoSyncEnabled !== undefined
          ? (updates.autoSyncEnabled ? 1 : 0)
          : (existing.autoSyncEnabled ? 1 : 0),
        updates.preferredTransport ?? existing.preferredTransport,
        now,
        id,
      ],
    );
    return this.getSpreadsheetById(id);
  }

  async updateSyncStatus(
    id: string,
    params: {
      status: ConnectionStatus;
      lastSyncedAt?: string | null;
      lastAttemptAt?: string | null;
      lastRecordCount?: number;
      lastError?: SpreadsheetErrorDetails | null;
      activeWorksheetId?: string;
    },
  ): Promise<void> {
    const existing = await this.getSpreadsheetById(id);
    if (!existing) return;
    const now = new Date().toISOString();
    await this.pool.query(
      `UPDATE spreadsheets SET
        status = ?, last_synced_at = ?, last_attempt_at = ?,
        last_record_count = ?, last_error_json = ?, active_worksheet_id = ?, updated_at = ?
       WHERE id = ?`,
      [
        params.status,
        params.lastSyncedAt !== undefined ? params.lastSyncedAt : existing.lastSyncedAt,
        params.lastAttemptAt !== undefined ? params.lastAttemptAt : existing.lastAttemptAt,
        params.lastRecordCount !== undefined ? params.lastRecordCount : existing.lastRecordCount,
        params.lastError !== undefined
          ? (params.lastError ? JSON.stringify(params.lastError) : null)
          : (existing.lastError ? JSON.stringify(existing.lastError) : null),
        params.activeWorksheetId ?? existing.activeWorksheetId,
        now,
        id,
      ],
    );
  }

  async addOrUpdateWorksheet(spreadsheetRefId: string, tab: WorksheetTab): Promise<void> {
    const now = new Date().toISOString();
    const wsDbId = `${spreadsheetRefId}__${tab.id}`;
    await this.pool.query(
      `INSERT INTO worksheets (
        id, spreadsheet_ref_id, worksheet_key, worksheet_gid, worksheet_name, title, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE
        worksheet_gid = VALUES(worksheet_gid),
        worksheet_name = VALUES(worksheet_name),
        title = VALUES(title),
        updated_at = VALUES(updated_at)`,
      [
        wsDbId,
        spreadsheetRefId,
        tab.id,
        tab.gid ?? null,
        tab.sheetName ?? null,
        tab.title,
        tab.source,
        now,
        now,
      ],
    );
  }

  async removeWorksheet(spreadsheetRefId: string, worksheetKey: string): Promise<void> {
    await this.pool.query(
      'DELETE FROM worksheets WHERE spreadsheet_ref_id = ? AND worksheet_key = ?',
      [spreadsheetRefId, worksheetKey],
    );
    await this.pool.query(
      'DELETE FROM worksheet_snapshots WHERE spreadsheet_ref_id = ? AND worksheet_key = ?',
      [spreadsheetRefId, worksheetKey],
    );
    await this.pool.query(
      'DELETE FROM worksheet_rows WHERE spreadsheet_ref_id = ? AND worksheet_key = ?',
      [spreadsheetRefId, worksheetKey],
    );
  }

  async deleteSpreadsheet(id: string): Promise<boolean> {
    const [res] = await this.pool.query('DELETE FROM spreadsheets WHERE id = ?', [id]);
    return (res as { affectedRows: number }).affectedRows > 0;
  }

  async saveWorksheetSnapshot(params: {
    spreadsheetRefId: string;
    worksheetKey: string;
    data: ParsedSpreadsheetData;
    sourceUrl: string;
    usedFallback: boolean;
    fetchedAt: string;
  }): Promise<void> {
    const dbConn = await this.pool.getConnection();
    const snapId = `${params.spreadsheetRefId}__${params.worksheetKey}`;
    const now = new Date().toISOString();

    try {
      await dbConn.beginTransaction();

      await dbConn.query(
        `INSERT INTO worksheet_snapshots (
          id, spreadsheet_ref_id, worksheet_key, columns_json, raw_row_count,
          date_column_key, source_url, used_fallback, fetched_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          columns_json = VALUES(columns_json),
          raw_row_count = VALUES(raw_row_count),
          date_column_key = VALUES(date_column_key),
          source_url = VALUES(source_url),
          used_fallback = VALUES(used_fallback),
          fetched_at = VALUES(fetched_at),
          updated_at = VALUES(updated_at)`,
        [
          snapId,
          params.spreadsheetRefId,
          params.worksheetKey,
          JSON.stringify(params.data.columns),
          params.data.rawRowCount,
          params.data.dateColumnKey,
          params.sourceUrl,
          params.usedFallback ? 1 : 0,
          params.fetchedAt,
          now,
        ],
      );

      await dbConn.query(
        'DELETE FROM worksheet_rows WHERE spreadsheet_ref_id = ? AND worksheet_key = ?',
        [params.spreadsheetRefId, params.worksheetKey],
      );

      const prepared = params.data.rows.map((r) => {
        const searchText = Object.values(r.cells).join(' ').toLowerCase();
        const cellsJson = JSON.stringify(r.cells);
        const estimatedBytes =
          Buffer.byteLength(searchText, 'utf8') + Buffer.byteLength(cellsJson, 'utf8') + 256;
        return { r, searchText, cellsJson, estimatedBytes };
      });
      const slices = chunkByByteBudget(prepared, (entry) => entry.estimatedBytes);
      for (const slice of slices) {
        const placeholders = slice.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', ');
        const values: unknown[] = [];
        for (const entry of slice) {
          values.push(
            params.spreadsheetRefId,
            params.worksheetKey,
            entry.r.__rowId,
            entry.r.__rowNumber,
            entry.r.__timestampMs ?? null,
            entry.searchText,
            entry.cellsJson,
          );
        }
        await dbConn.query(
          `INSERT INTO worksheet_rows (
            spreadsheet_ref_id, worksheet_key, row_id, row_number, row_timestamp_ms, search_text, cells_json
          ) VALUES ${placeholders}`,
          values,
        );
      }

      await dbConn.commit();
    } catch (err) {
      await safeRollback(dbConn);
      throw err;
    } finally {
      safeRelease(dbConn);
    }
  }

  async loadWorksheetSnapshot(
    spreadsheetRefId: string,
    worksheetKey: string,
  ): Promise<{
    data: ParsedSpreadsheetData;
    sourceUrl: string;
    usedFallback: boolean;
    fetchedAt: string;
  } | null> {
    const [snapRows] = await this.pool.query<SnapshotRowDb[]>(
      `SELECT columns_json, raw_row_count, date_column_key, source_url, used_fallback, fetched_at
       FROM worksheet_snapshots WHERE spreadsheet_ref_id = ? AND worksheet_key = ? LIMIT 1`,
      [spreadsheetRefId, worksheetKey],
    );
    const snap = snapRows[0];
    if (!snap) return null;

    const columns = JSON.parse(snap.columns_json) as SpreadsheetColumn[];
    const [dataRows] = await this.pool.query<DataRowDb[]>(
      `SELECT row_id, row_number, row_timestamp_ms, cells_json
       FROM worksheet_rows WHERE spreadsheet_ref_id = ? AND worksheet_key = ?
       ORDER BY row_number ASC`,
      [spreadsheetRefId, worksheetKey],
    );

    const rows: SpreadsheetRow[] = dataRows.map((r) => ({
      __rowId: r.row_id,
      __rowNumber: r.row_number,
      __timestampMs: r.row_timestamp_ms,
      cells: JSON.parse(r.cells_json) as Record<string, string>,
    }));

    return {
      data: {
        columns,
        rows,
        warnings: [],
        rawRowCount: snap.raw_row_count,
        dateColumnKey: snap.date_column_key,
      },
      sourceUrl: snap.source_url,
      usedFallback: Boolean(snap.used_fallback),
      fetchedAt: snap.fetched_at,
    };
  }

  async appendSyncLog(entry: Omit<SyncLogEntry, 'id'>): Promise<SyncLogEntry> {
    const id = `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    await this.pool.query(
      `INSERT INTO synchronization_logs (
        id, spreadsheet_ref_id, spreadsheet_title, worksheet_title,
        status, records_count, trigger_type, duration_ms, error_code, error_message, synchronized_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        entry.connectionId,
        entry.spreadsheetTitle,
        entry.worksheetTitle,
        entry.status,
        entry.recordsCount,
        entry.trigger,
        entry.durationMs,
        entry.errorCode ?? null,
        entry.errorMessage ?? null,
        entry.synchronizedAt,
      ],
    );
    return { ...entry, id };
  }

  async listSyncLogs(limit = 50): Promise<SyncLogEntry[]> {
    const [rows] = await this.pool.query<SyncLogRowDb[]>(
      `SELECT * FROM synchronization_logs ORDER BY synchronized_at DESC LIMIT ?`,
      [Math.min(Math.max(1, limit), 100)],
    );
    return rows.map((r) => ({
      id: r.id,
      connectionId: r.spreadsheet_ref_id,
      spreadsheetTitle: r.spreadsheet_title,
      worksheetTitle: r.worksheet_title,
      status: r.status,
      recordsCount: r.records_count,
      trigger: r.trigger_type,
      durationMs: r.duration_ms,
      errorCode: (r.error_code ?? undefined) as SyncLogEntry['errorCode'],
      errorMessage: r.error_message ?? undefined,
      synchronizedAt: r.synchronized_at,
    }));
  }

  async clearSyncLogs(): Promise<void> {
    await this.pool.query('DELETE FROM synchronization_logs');
  }

  async getDashboardConfig(): Promise<DashboardMonitoringConfig> {
    const [rows] = await this.pool.query<DashboardConfigRowDb[]>(
      'SELECT * FROM dashboard_config WHERE id = 1 LIMIT 1',
    );
    const row = rows[0];
    if (!row) {
      return {
        title: 'MONITORING TIKET ESKALASI DAN MUTASI - 2026',
        subtitle: 'Pemantauan live Google Spreadsheet • Sinkronisasi otomatis berkala',
        layoutMode: 'split',
        panels: [
          { id: 'left', title: 'TIKET ESKALASI', connectionId: null, worksheetId: null, pageSize: 10 },
          { id: 'right', title: 'TIKET MUTASI', connectionId: null, worksheetId: null, pageSize: 10 },
        ],
      };
    }
    return {
      title: row.title,
      subtitle: row.subtitle,
      layoutMode: row.layout_mode === 'single' ? 'single' : 'split',
      panels: JSON.parse(row.panels_json) as DashboardMonitoringConfig['panels'],
    };
  }

  async saveDashboardConfig(config: DashboardMonitoringConfig): Promise<DashboardMonitoringConfig> {
    const now = new Date().toISOString();
    await this.pool.query(
      `INSERT INTO dashboard_config (id, title, subtitle, layout_mode, panels_json, updated_at)
       VALUES (1, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         title = VALUES(title),
         subtitle = VALUES(subtitle),
         layout_mode = VALUES(layout_mode),
         panels_json = VALUES(panels_json),
         updated_at = VALUES(updated_at)`,
      [
        config.title.trim() || 'MONITORING TIKET ESKALASI DAN MUTASI - 2026',
        config.subtitle.trim() || 'Pemantauan live Google Spreadsheet • Sinkronisasi otomatis berkala',
        config.layoutMode,
        JSON.stringify(config.panels),
        now,
      ],
    );
    return this.getDashboardConfig();
  }
}

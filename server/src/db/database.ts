import mysql, { type Pool, type PoolConnection } from 'mysql2/promise';
import type { ServerConfig } from '../config/env.js';
import { hashPassword } from '../services/authService.js';

export interface DatabaseHandle {
  pool: Pool;
  initSchemaAndSeed: () => Promise<void>;
  close: () => Promise<void>;
}

function escapeMysqlIdentifier(name: string): string {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) {
    throw new Error(`Invalid database identifier: ${name}`);
  }
  return `\`${name}\``;
}

export function createDatabaseHandle(config: ServerConfig): DatabaseHandle {
  const pool = mysql.createPool({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4',
  });

  const ensureDatabaseExists = async () => {
    const bootstrapConn = await mysql.createConnection({
      host: config.db.host,
      port: config.db.port,
      user: config.db.user,
      password: config.db.password,
      charset: 'utf8mb4',
    });
    try {
      const safeDb = escapeMysqlIdentifier(config.db.database);
      await bootstrapConn.query(
        `CREATE DATABASE IF NOT EXISTS ${safeDb} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
      );
    } finally {
      await bootstrapConn.end();
    }
  };

  const createTables = async (conn: PoolConnection) => {
    await conn.query(`
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        username VARCHAR(80) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        role ENUM('admin', 'cso') NOT NULL DEFAULT 'cso',
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS spreadsheets (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(255) NOT NULL,
        spreadsheet_url TEXT NOT NULL,
        spreadsheet_id VARCHAR(180) NOT NULL UNIQUE,
        is_published TINYINT(1) NOT NULL DEFAULT 0,
        active_worksheet_id VARCHAR(100) NOT NULL,
        sync_interval_seconds INT NOT NULL DEFAULT 15,
        auto_sync_enabled TINYINT(1) NOT NULL DEFAULT 1,
        preferred_transport VARCHAR(20) NOT NULL DEFAULT 'export',
        status VARCHAR(32) NOT NULL DEFAULT 'idle',
        last_synced_at VARCHAR(40) NULL,
        last_attempt_at VARCHAR(40) NULL,
        last_record_count INT NOT NULL DEFAULT 0,
        last_error_json TEXT NULL,
        metadata_cors_restricted TINYINT(1) NOT NULL DEFAULT 0,
        metadata_note TEXT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS worksheets (
        id VARCHAR(120) PRIMARY KEY,
        spreadsheet_ref_id VARCHAR(64) NOT NULL,
        worksheet_key VARCHAR(100) NOT NULL,
        worksheet_gid VARCHAR(40) NULL,
        worksheet_name VARCHAR(180) NULL,
        title VARCHAR(255) NOT NULL,
        source VARCHAR(32) NOT NULL DEFAULT 'url',
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uq_sheet_ws (spreadsheet_ref_id, worksheet_key),
        CONSTRAINT fk_ws_spreadsheet
          FOREIGN KEY (spreadsheet_ref_id) REFERENCES spreadsheets(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS worksheet_snapshots (
        id VARCHAR(160) PRIMARY KEY,
        spreadsheet_ref_id VARCHAR(64) NOT NULL,
        worksheet_key VARCHAR(100) NOT NULL,
        columns_json LONGTEXT NOT NULL,
        raw_row_count INT NOT NULL DEFAULT 0,
        date_column_key VARCHAR(40) NULL,
        source_url TEXT NOT NULL,
        used_fallback TINYINT(1) NOT NULL DEFAULT 0,
        fetched_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        UNIQUE KEY uq_snap_sheet_ws (spreadsheet_ref_id, worksheet_key),
        CONSTRAINT fk_snap_spreadsheet
          FOREIGN KEY (spreadsheet_ref_id) REFERENCES spreadsheets(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS worksheet_rows (
        id BIGINT AUTO_INCREMENT PRIMARY KEY,
        spreadsheet_ref_id VARCHAR(64) NOT NULL,
        worksheet_key VARCHAR(100) NOT NULL,
        row_id VARCHAR(40) NOT NULL,
        row_number INT NOT NULL,
        row_timestamp_ms BIGINT NULL,
        search_text MEDIUMTEXT NOT NULL,
        cells_json MEDIUMTEXT NOT NULL,
        INDEX idx_ws_rows_lookup (spreadsheet_ref_id, worksheet_key, row_timestamp_ms, row_number),
        CONSTRAINT fk_rows_spreadsheet
          FOREIGN KEY (spreadsheet_ref_id) REFERENCES spreadsheets(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS synchronization_logs (
        id VARCHAR(64) PRIMARY KEY,
        spreadsheet_ref_id VARCHAR(64) NOT NULL,
        spreadsheet_title VARCHAR(255) NOT NULL,
        worksheet_title VARCHAR(255) NOT NULL,
        status VARCHAR(20) NOT NULL,
        records_count INT NOT NULL DEFAULT 0,
        trigger_type VARCHAR(32) NOT NULL,
        duration_ms INT NOT NULL DEFAULT 0,
        error_code VARCHAR(64) NULL,
        error_message TEXT NULL,
        synchronized_at VARCHAR(40) NOT NULL,
        INDEX idx_sync_logs_time (synchronized_at),
        CONSTRAINT fk_logs_spreadsheet
          FOREIGN KEY (spreadsheet_ref_id) REFERENCES spreadsheets(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS dashboard_config (
        id INT PRIMARY KEY,
        title VARCHAR(255) NOT NULL,
        subtitle VARCHAR(255) NOT NULL,
        layout_mode VARCHAR(20) NOT NULL DEFAULT 'split',
        panels_json TEXT NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
  };

  const seedInitialRecords = async (conn: PoolConnection) => {
    const [userRows] = await conn.query('SELECT COUNT(*) AS cnt FROM users');
    const userCount = Number((userRows as Array<{ cnt: number }>)[0]?.cnt ?? 0);

    if (userCount === 0) {
      const now = new Date().toISOString();
      await conn.query(
        `INSERT INTO users (id, name, username, password_hash, role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?), (?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          'usr_admin_1',
          'Administrator',
          'admin',
          hashPassword(config.seedAdminPassword),
          'admin',
          now,
          now,
          'usr_cso_1',
          'Petugas CSO',
          'cso',
          hashPassword(config.seedCsoPassword),
          'cso',
          now,
          now,
        ],
      );
    }

    const [cfgRows] = await conn.query('SELECT COUNT(*) AS cnt FROM dashboard_config WHERE id = 1');
    const cfgCount = Number((cfgRows as Array<{ cnt: number }>)[0]?.cnt ?? 0);
    if (cfgCount === 0) {
      const now = new Date().toISOString();
      const defaultPanels = JSON.stringify([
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
      ]);
      await conn.query(
        `INSERT INTO dashboard_config (id, title, subtitle, layout_mode, panels_json, updated_at)
         VALUES (1, ?, ?, 'split', ?, ?)`,
        [
          'MONITORING TIKET ESKALASI DAN MUTASI - 2026',
          'Pemantauan live Google Spreadsheet • Sinkronisasi otomatis berkala',
          defaultPanels,
          now,
        ],
      );
    }
  };

  return {
    pool,
    async initSchemaAndSeed() {
      let conn: PoolConnection;
      try {
        conn = await pool.getConnection();
      } catch (err) {
        const dbErr = err as { code?: string };
        if (dbErr.code !== 'ER_BAD_DB_ERROR') {
          throw err;
        }
        await ensureDatabaseExists();
        conn = await pool.getConnection();
      }
      try {
        await createTables(conn);
        await seedInitialRecords(conn);
      } finally {
        conn.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

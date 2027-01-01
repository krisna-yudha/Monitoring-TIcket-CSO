import crypto from 'node:crypto';
import mysql, { type Pool, type PoolConnection, type RowDataPacket } from 'mysql2/promise';
import type { ServerConfig } from '../config/env.js';
import { hashPassword } from '../services/authService.js';

export interface DatabaseHandle {
  pool: Pool;
  initSchemaAndSeed: () => Promise<void>;
  close: () => Promise<void>;
}

const DEFAULT_MAX_CHUNK_ROWS = 100;
const DEFAULT_MAX_CHUNK_BYTES = 320 * 1024;

/**
 * Splits multi-row INSERT payloads by both row count and serialized byte budget
 * so batched writes stay safely below MariaDB/MySQL default max_allowed_packet (1 MB).
 */
export function chunkByByteBudget<T>(
  items: T[],
  estimateBytes: (item: T) => number,
  maxRows: number = DEFAULT_MAX_CHUNK_ROWS,
  maxBytes: number = DEFAULT_MAX_CHUNK_BYTES,
): T[][] {
  if (items.length === 0) return [];
  const chunks: T[][] = [];
  let current: T[] = [];
  let currentBytes = 0;

  for (const item of items) {
    const itemBytes = Math.max(128, estimateBytes(item));
    if (
      current.length > 0 &&
      (current.length >= maxRows || currentBytes + itemBytes > maxBytes)
    ) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(item);
    currentBytes += itemBytes;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

export async function safeRollback(conn: PoolConnection): Promise<void> {
  try {
    await conn.rollback();
  } catch {
    // Connection may already be closed after a transport reset.
  }
}

export function safeRelease(conn: PoolConnection): void {
  try {
    conn.release();
  } catch {
    // Ignore double-release or closed connection pool cleanup.
  }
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
        role ENUM('admin', 'cso', 'agent', 'team_leader') NOT NULL DEFAULT 'cso',
        sub_role VARCHAR(120) NULL,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        is_on_duty TINYINT(1) NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [roleCols] = await conn.query("SHOW COLUMNS FROM users LIKE 'role'");
    const roleCol = (roleCols as Array<{ Type?: string }>)[0];
    if (
      roleCol &&
      typeof roleCol.Type === 'string' &&
      (!roleCol.Type.includes("'agent'") || !roleCol.Type.includes("'team_leader'"))
    ) {
      await conn.query(
        "ALTER TABLE users MODIFY COLUMN role ENUM('admin', 'cso', 'agent', 'team_leader') NOT NULL DEFAULT 'cso'",
      );
    }

    const [subRoleCols] = await conn.query("SHOW COLUMNS FROM users LIKE 'sub_role'");
    if ((subRoleCols as unknown[]).length === 0) {
      await conn.query(
        'ALTER TABLE users ADD COLUMN sub_role VARCHAR(120) NULL AFTER role',
      );
    }

    const [onDutyCols] = await conn.query("SHOW COLUMNS FROM users LIKE 'is_on_duty'");
    if ((onDutyCols as unknown[]).length === 0) {
      await conn.query(
        'ALTER TABLE users ADD COLUMN is_on_duty TINYINT(1) NOT NULL DEFAULT 0 AFTER is_active',
      );
    }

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

    await conn.query(`
      CREATE TABLE IF NOT EXISTS cx_batches (
        id VARCHAR(64) PRIMARY KEY,
        batch_name VARCHAR(255) NOT NULL,
        file_name VARCHAR(255) NOT NULL,
        sheet_name VARCHAR(180) NOT NULL,
        uploaded_by_user_id VARCHAR(64) NOT NULL,
        columns_json LONGTEXT NOT NULL,
        column_mapping_json TEXT NULL,
        elimination_rules_json LONGTEXT NULL,
        total_rows INT NOT NULL DEFAULT 0,
        eligible_count INT NOT NULL DEFAULT 0,
        eliminated_count INT NOT NULL DEFAULT 0,
        distributed_count INT NOT NULL DEFAULT 0,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_cx_batches_created (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS cx_tickets (
        id VARCHAR(64) PRIMARY KEY,
        batch_id VARCHAR(64) NOT NULL,
        row_number INT NOT NULL,
        cells_json MEDIUMTEXT NOT NULL,
        search_text MEDIUMTEXT NOT NULL,
        ticket_no VARCHAR(120) NULL,
        customer_name VARCHAR(180) NULL,
        customer_phone VARCHAR(80) NULL,
        source_category VARCHAR(120) NULL,
        source_date VARCHAR(80) NULL,
        is_eliminated TINYINT(1) NOT NULL DEFAULT 0,
        elimination_reason VARCHAR(255) NULL,
        distribution_status ENUM('unassigned', 'assigned') NOT NULL DEFAULT 'unassigned',
        assigned_to_user_id VARCHAR(64) NULL,
        assigned_by_user_id VARCHAR(64) NULL,
        assigned_at VARCHAR(40) NULL,
        call_status ENUM('pending', 'callback', 'completed', 'disconnected') NOT NULL DEFAULT 'pending',
        service_type ENUM('keluhan', 'new_activation') NULL,
        call_outcome VARCHAR(64) NULL,
        conformity_status ENUM('sesuai', 'tidak_sesuai', 'belum_terkonfirmasi') NULL,
        discrepancy_reason TEXT NULL,
        agent_notes TEXT NULL,
        callback_at VARCHAR(40) NULL,
        form_answers_json LONGTEXT NULL,
        form_submitted_at VARCHAR(40) NULL,
        form_updated_at VARCHAR(40) NULL,
        form_updated_by_user_id VARCHAR(64) NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_cx_tickets_batch (batch_id, is_eliminated, distribution_status),
        INDEX idx_cx_tickets_agent (assigned_to_user_id, call_status),
        INDEX idx_cx_tickets_submitted (form_submitted_at),
        CONSTRAINT fk_cx_tickets_batch
          FOREIGN KEY (batch_id) REFERENCES cx_batches(id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS cx_elimination_presets (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        rules_json LONGTEXT NOT NULL,
        created_by_user_id VARCHAR(64) NOT NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS cx_agent_activity_logs (
        id VARCHAR(64) PRIMARY KEY,
        agent_user_id VARCHAR(64) NOT NULL,
        agent_name VARCHAR(120) NOT NULL,
        agent_username VARCHAR(80) NOT NULL,
        event_type ENUM('login', 'on_duty', 'end_shift', 'logout') NOT NULL,
        actor_user_id VARCHAR(64) NULL,
        actor_name VARCHAR(120) NULL,
        note VARCHAR(255) NULL,
        created_at VARCHAR(40) NOT NULL,
        INDEX idx_cx_agent_logs_time (created_at),
        INDEX idx_cx_agent_logs_agent (agent_user_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS cx_sbu_target_settings (
        id INT PRIMARY KEY,
        config_json LONGTEXT NOT NULL,
        updated_by_user_id VARCHAR(64) NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS cx_report_template_settings (
        id INT PRIMARY KEY,
        config_json LONGTEXT NOT NULL,
        updated_by_user_id VARCHAR(64) NULL,
        updated_at VARCHAR(40) NOT NULL
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await conn.query(`
      CREATE TABLE IF NOT EXISTS cx_myicon_voip_surveys (
        id VARCHAR(64) PRIMARY KEY,
        agent_user_id VARCHAR(64) NOT NULL,
        agent_name VARCHAR(120) NULL,
        customer_name VARCHAR(180) NOT NULL,
        customer_phone VARCHAR(80) NOT NULL,
        id_pelanggan VARCHAR(120) NOT NULL,
        id_permohonan VARCHAR(120) NOT NULL,
        sbu VARCHAR(120) NOT NULL,
        call_status ENUM('pending', 'callback', 'completed', 'disconnected') NOT NULL DEFAULT 'completed',
        call_outcome VARCHAR(64) NULL,
        myicon_satisfaction ENUM('puas', 'tidak_puas') NULL,
        used_voip ENUM('ya', 'tidak') NULL,
        voip_satisfaction ENUM('puas', 'tidak_puas') NULL,
        status_kelengkapan VARCHAR(40) NULL,
        agent_notes TEXT NULL,
        callback_at VARCHAR(40) NULL,
        form_answers_json LONGTEXT NOT NULL,
        form_submitted_at VARCHAR(40) NOT NULL,
        form_updated_at VARCHAR(40) NOT NULL,
        form_updated_by_user_id VARCHAR(64) NULL,
        created_at VARCHAR(40) NOT NULL,
        updated_at VARCHAR(40) NOT NULL,
        INDEX idx_cx_mv_agent_status (agent_user_id, call_status, form_submitted_at),
        INDEX idx_cx_mv_created (created_at, form_submitted_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    const [onDutyNoLogAgents] = await conn.query<
      Array<RowDataPacket & { id: string; name: string; username: string; updated_at: string }>
    >(
      `SELECT u.id, u.name, u.username, u.updated_at
       FROM users u
       WHERE u.role = 'agent'
         AND u.is_active = 1
         AND u.is_on_duty = 1
         AND NOT EXISTS (
           SELECT 1 FROM cx_agent_activity_logs l WHERE l.agent_user_id = u.id
         )`,
    );
    for (const ag of onDutyNoLogAgents) {
      const logId = `cxl_${crypto.randomBytes(6).toString('hex')}`;
      await conn.query(
        `INSERT INTO cx_agent_activity_logs (
          id, agent_user_id, agent_name, agent_username, event_type,
          actor_user_id, actor_name, note, created_at
        ) VALUES (?, ?, ?, ?, 'on_duty', ?, ?, ?, ?)`,
        [
          logId,
          ag.id,
          ag.name,
          ag.username,
          ag.id,
          ag.name,
          'On-Duty aktif (tercatat otomatis)',
          ag.updated_at || new Date().toISOString(),
        ],
      );
    }

    const [answerColRows] = await conn.query(
      `SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'cx_tickets' AND COLUMN_NAME = 'form_answers_json'
       LIMIT 1`,
      [config.db.database],
    );
    if ((answerColRows as Array<unknown>).length === 0) {
      await conn.query(
        'ALTER TABLE cx_tickets ADD COLUMN form_answers_json LONGTEXT NULL AFTER callback_at',
      );
    }

    const [callStatusColRows] = await conn.query(
      `SELECT COLUMN_TYPE AS column_type FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'cx_tickets' AND COLUMN_NAME = 'call_status'
       LIMIT 1`,
      [config.db.database],
    );
    const callStatusColType = String(
      (callStatusColRows as Array<{ column_type?: string }>)[0]?.column_type ?? '',
    );
    if (!callStatusColType.includes('disconnected')) {
      await conn.query(
        "ALTER TABLE cx_tickets MODIFY COLUMN call_status ENUM('pending', 'callback', 'completed', 'disconnected') NOT NULL DEFAULT 'pending'",
      );
      await conn.query(
        `UPDATE cx_tickets
         SET call_status = 'disconnected'
         WHERE call_outcome IN ('tidak_diangkat', 'sibuk', 'nomor_salah')
           AND (call_status = 'completed' OR callback_at IS NULL)`,
      );
    }
  };

  const seedInitialRecords = async (conn: PoolConnection) => {
    const [userRows] = await conn.query('SELECT COUNT(*) AS cnt FROM users');
    const userCount = Number((userRows as Array<{ cnt: number }>)[0]?.cnt ?? 0);

    if (userCount === 0) {
      const now = new Date().toISOString();
      await conn.query(
        `INSERT INTO users (id, name, username, password_hash, role, sub_role, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?), (?, ?, ?, ?, ?, ?, 1, ?, ?), (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          'usr_admin_1',
          'Administrator',
          'admin',
          hashPassword(config.seedAdminPassword),
          'admin',
          null,
          now,
          now,
          'usr_cso_1',
          'Petugas CSO',
          'cso',
          hashPassword(config.seedCsoPassword),
          'cso',
          null,
          now,
          now,
          'usr_agent_1',
          'Agent Customer Experience',
          'agent',
          hashPassword(config.seedAgentPassword),
          'agent',
          'Agent Customer Experience',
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

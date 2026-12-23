import crypto from 'node:crypto';
import type { Pool, RowDataPacket } from 'mysql2/promise';
import { hashPassword } from '../services/authService.js';
import type { UserRecord, UserRole } from '../types/domain.js';

interface UserRow extends RowDataPacket {
  id: string;
  name: string;
  username: string;
  password_hash: string;
  role: UserRole;
  sub_role: string | null;
  is_active: number;
  is_on_duty: number;
  created_at: string;
  updated_at: string;
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    subRole: row.sub_role ?? null,
    isActive: Boolean(row.is_active),
    isOnDuty: Boolean(row.is_on_duty),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class UserRepository {
  constructor(private readonly pool: Pool) {}

  async findByUsernameWithSecret(
    username: string,
  ): Promise<{ user: UserRecord; passwordHash: string } | null> {
    const [rows] = await this.pool.query<UserRow[]>(
      'SELECT * FROM users WHERE LOWER(username) = LOWER(?) LIMIT 1',
      [username.trim()],
    );
    const row = rows[0];
    if (!row) return null;
    return { user: mapUser(row), passwordHash: row.password_hash };
  }

  async findById(id: string): Promise<UserRecord | null> {
    const [rows] = await this.pool.query<UserRow[]>(
      'SELECT * FROM users WHERE id = ? LIMIT 1',
      [id],
    );
    return rows[0] ? mapUser(rows[0]) : null;
  }

  async listUsers(): Promise<UserRecord[]> {
    const [rows] = await this.pool.query<UserRow[]>(
      'SELECT * FROM users ORDER BY role ASC, name ASC',
    );
    return rows.map(mapUser);
  }

  async createUser(input: {
    name: string;
    username: string;
    password: string;
    role: UserRole;
    subRole?: string | null;
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
    const passwordHash = hashPassword(input.password);
    const subRole = input.subRole?.trim() || null;
    await this.pool.query(
      `INSERT INTO users (id, name, username, password_hash, role, sub_role, is_active, is_on_duty, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
      [id, input.name.trim(), input.username.trim(), passwordHash, input.role, subRole, now, now],
    );
    return {
      id,
      name: input.name.trim(),
      username: input.username.trim(),
      role: input.role,
      subRole,
      isActive: true,
      isOnDuty: false,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateUser(
    id: string,
    updates: {
      name?: string;
      role?: UserRole;
      subRole?: string | null;
      isActive?: boolean;
      password?: string;
    },
  ): Promise<UserRecord | null> {
    const existing = await this.findById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextName = updates.name?.trim() || existing.name;
    const nextRole = updates.role ?? existing.role;
    const nextSubRole =
      updates.subRole !== undefined ? updates.subRole?.trim() || null : existing.subRole;
    const nextActive =
      updates.isActive !== undefined ? (updates.isActive ? 1 : 0) : existing.isActive ? 1 : 0;

    if (updates.password && updates.password.trim()) {
      await this.pool.query(
        `UPDATE users SET name = ?, role = ?, sub_role = ?, is_active = ?, password_hash = ?, updated_at = ? WHERE id = ?`,
        [nextName, nextRole, nextSubRole, nextActive, hashPassword(updates.password), now, id],
      );
    } else {
      await this.pool.query(
        `UPDATE users SET name = ?, role = ?, sub_role = ?, is_active = ?, updated_at = ? WHERE id = ?`,
        [nextName, nextRole, nextSubRole, nextActive, now, id],
      );
    }

    return this.findById(id);
  }

  async deleteUser(id: string): Promise<boolean> {
    const [result] = await this.pool.query('DELETE FROM users WHERE id = ?', [id]);
    return (result as { affectedRows: number }).affectedRows > 0;
  }

  async updateDutyStatus(id: string, isOnDuty: boolean): Promise<UserRecord | null> {
    const now = new Date().toISOString();
    const [result] = await this.pool.query(
      'UPDATE users SET is_on_duty = ?, updated_at = ? WHERE id = ?',
      [isOnDuty ? 1 : 0, now, id],
    );
    if ((result as { affectedRows: number }).affectedRows === 0) {
      return null;
    }
    return this.findById(id);
  }

  async listActiveAgents(): Promise<UserRecord[]> {
    const [rows] = await this.pool.query<UserRow[]>(
      "SELECT * FROM users WHERE role = 'agent' AND is_active = 1 ORDER BY is_on_duty DESC, name ASC",
    );
    return rows.map(mapUser);
  }
}

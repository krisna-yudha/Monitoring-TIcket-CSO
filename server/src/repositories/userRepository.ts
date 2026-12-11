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
  is_active: number;
  created_at: string;
  updated_at: string;
}

function mapUser(row: UserRow): UserRecord {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    isActive: Boolean(row.is_active),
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
  }): Promise<UserRecord> {
    const now = new Date().toISOString();
    const id = `usr_${crypto.randomBytes(6).toString('hex')}`;
    const passwordHash = hashPassword(input.password);
    await this.pool.query(
      `INSERT INTO users (id, name, username, password_hash, role, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
      [id, input.name.trim(), input.username.trim(), passwordHash, input.role, now, now],
    );
    return {
      id,
      name: input.name.trim(),
      username: input.username.trim(),
      role: input.role,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };
  }

  async updateUser(
    id: string,
    updates: { name?: string; role?: UserRole; isActive?: boolean; password?: string },
  ): Promise<UserRecord | null> {
    const existing = await this.findById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    const nextName = updates.name?.trim() || existing.name;
    const nextRole = updates.role ?? existing.role;
    const nextActive = updates.isActive !== undefined ? (updates.isActive ? 1 : 0) : (existing.isActive ? 1 : 0);

    if (updates.password && updates.password.trim()) {
      await this.pool.query(
        `UPDATE users SET name = ?, role = ?, is_active = ?, password_hash = ?, updated_at = ? WHERE id = ?`,
        [nextName, nextRole, nextActive, hashPassword(updates.password), now, id],
      );
    } else {
      await this.pool.query(
        `UPDATE users SET name = ?, role = ?, is_active = ?, updated_at = ? WHERE id = ?`,
        [nextName, nextRole, nextActive, now, id],
      );
    }

    return this.findById(id);
  }

  async deleteUser(id: string): Promise<boolean> {
    const [result] = await this.pool.query('DELETE FROM users WHERE id = ?', [id]);
    return (result as { affectedRows: number }).affectedRows > 0;
  }
}

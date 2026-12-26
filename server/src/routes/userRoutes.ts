import { Router } from 'express';
import type { ServerConfig } from '../config/env.js';
import {
  createAuthMiddleware,
  requireRole,
  type AuthenticatedRequest,
} from '../middleware/authMiddleware.js';
import type { UserRepository } from '../repositories/userRepository.js';
import type { UserRole } from '../types/domain.js';

const VALID_USERNAME_RE = /^[a-zA-Z0-9._-]{3,50}$/;
const DEFAULT_AGENT_SUB_ROLE = 'Agent Customer Experience';
const DEFAULT_TEAM_LEADER_SUB_ROLE = 'Team Leader Customer Experience';

function isValidRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'cso' || value === 'agent' || value === 'team_leader';
}

function parseSubRoleInput(raw: unknown): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false };
  }
  const trimmed = raw.trim();
  if (trimmed.length > 120) {
    return { ok: false };
  }
  return { ok: true, value: trimmed || null };
}

export function createUserRoutes(userRepo: UserRepository, config: ServerConfig): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config.authSecret, userRepo);

  router.use(requireAuth, requireRole('admin'));

  router.get('/', async (_req, res, next) => {
    try {
      const users = await userRepo.listUsers();
      res.json({ users });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', async (req, res, next) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const rawRole = req.body?.role;
      const role: UserRole | null =
        rawRole === undefined ? 'cso' : isValidRole(rawRole) ? rawRole : null;
      const parsedSubRole = parseSubRoleInput(req.body?.subRole);

      if (!name || !username || password.length < 4 || !role || !parsedSubRole.ok) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Nama, username, role valid, sub role (maks. 120 karakter), dan password (min. 4 karakter) wajib diisi dengan benar.',
          },
        });
        return;
      }

      const subRole =
        role === 'agent'
          ? parsedSubRole.value ?? DEFAULT_AGENT_SUB_ROLE
          : role === 'team_leader'
            ? parsedSubRole.value ?? DEFAULT_TEAM_LEADER_SUB_ROLE
            : parsedSubRole.value;

      if (!VALID_USERNAME_RE.test(username)) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Username hanya boleh huruf, angka, titik, garis bawah, atau hubung (3–50 karakter).',
          },
        });
        return;
      }

      const existing = await userRepo.findByUsernameWithSecret(username);
      if (existing) {
        res.status(409).json({
          error: {
            code: 'USERNAME_TAKEN',
            message: `Username "${username}" sudah digunakan.`,
          },
        });
        return;
      }

      const user = await userRepo.createUser({ name, username, password, role, subRole });
      res.status(201).json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      const updates: {
        name?: string;
        role?: UserRole;
        subRole?: string | null;
        isActive?: boolean;
        password?: string;
      } = {};
      if (req.body?.name !== undefined) {
        const trimmedName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
        if (!trimmedName) {
          res.status(400).json({
            error: { code: 'VALIDATION_ERROR', message: 'Nama lengkap tidak boleh kosong.' },
          });
          return;
        }
        updates.name = trimmedName;
      }
      if (req.body?.role !== undefined) {
        if (!isValidRole(req.body.role)) {
          res.status(400).json({
            error: { code: 'VALIDATION_ERROR', message: 'Role tidak valid.' },
          });
          return;
        }
        updates.role = req.body.role;
      }
      if (req.body?.subRole !== undefined) {
        const parsedSubRole = parseSubRoleInput(req.body.subRole);
        if (!parsedSubRole.ok) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Sub role / keterangan maksimal 120 karakter.',
            },
          });
          return;
        }
        updates.subRole = parsedSubRole.value;
      }
      if (typeof req.body?.isActive === 'boolean') updates.isActive = req.body.isActive;
      if (req.body?.password !== undefined && req.body.password !== '') {
        if (typeof req.body.password !== 'string' || req.body.password.length < 4) {
          res.status(400).json({
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Password baru minimal 4 karakter.',
            },
          });
          return;
        }
        updates.password = req.body.password;
      }

      if (
        req.user?.sub === id &&
        (updates.isActive === false || (updates.role !== undefined && updates.role !== 'admin'))
      ) {
        res.status(400).json({
          error: {
            code: 'SELF_LOCKOUT',
            message: 'Anda tidak dapat menonaktifkan atau menurunkan role akun Anda sendiri.',
          },
        });
        return;
      }

      if ((updates.role === 'agent' || updates.role === 'team_leader') && updates.subRole === undefined) {
        const existingUser = await userRepo.findById(id);
        if (existingUser && !existingUser.subRole) {
          updates.subRole =
            updates.role === 'team_leader'
              ? DEFAULT_TEAM_LEADER_SUB_ROLE
              : DEFAULT_AGENT_SUB_ROLE;
        }
      }

      const updated = await userRepo.updateUser(id, updates);
      if (!updated) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Pengguna tidak ditemukan.' } });
        return;
      }
      res.json({ user: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const id = String(req.params.id ?? '');
      if (req.user?.sub === id) {
        res.status(400).json({
          error: {
            code: 'SELF_DELETE',
            message: 'Tidak dapat menghapus akun yang sedang login.',
          },
        });
        return;
      }
      const deleted = await userRepo.deleteUser(id);
      if (!deleted) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Pengguna tidak ditemukan.' } });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

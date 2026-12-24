import { Router } from 'express';
import type { ServerConfig } from '../config/env.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../middleware/rateLimitMiddleware.js';
import type { CxRepository } from '../repositories/cxRepository.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { signAuthToken, verifyPassword } from '../services/authService.js';

export function createAuthRoutes(
  userRepo: UserRepository,
  config: ServerConfig,
  cxRepo?: CxRepository,
): Router {
  const router = Router();
  const requireAuth = createAuthMiddleware(config.authSecret, userRepo);
  const loginLimiter = createRateLimiter({ windowMs: 60_000, max: 30 });

  router.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';

      if (!username || !password) {
        res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Username dan password wajib diisi.',
          },
        });
        return;
      }

      const found = await userRepo.findByUsernameWithSecret(username);
      if (!found || !verifyPassword(password, found.passwordHash)) {
        res.status(401).json({
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Username atau password salah.',
          },
        });
        return;
      }

      if (!found.user.isActive) {
        res.status(403).json({
          error: {
            code: 'ACCOUNT_DISABLED',
            message: 'Akun Anda sedang dinonaktifkan oleh Admin.',
          },
        });
        return;
      }

      if (found.user.role === 'agent' && cxRepo?.recordAgentActivity) {
        try {
          await cxRepo.recordAgentActivity({
            agentUserId: found.user.id,
            agentName: found.user.name,
            agentUsername: found.user.username,
            eventType: 'login',
            actorUserId: found.user.id,
            actorName: found.user.name,
            note: found.user.isOnDuty
              ? 'Login ke sistem (status Ready Akun aktif)'
              : 'Login ke sistem',
          });
        } catch {
          // Activity log failure should not block login.
        }
      }

      const token = signAuthToken(found.user, config.authSecret, config.tokenTtlHours);
      res.json({
        token,
        user: found.user,
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.user) {
        res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } });
        return;
      }
      const user = await userRepo.findById(req.user.sub);
      if (!user || !user.isActive) {
        res.status(401).json({
          error: { code: 'UNAUTHORIZED', message: 'Akun tidak ditemukan atau tidak aktif.' },
        });
        return;
      }
      res.json({ user });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', requireAuth, async (req: AuthenticatedRequest, res, next) => {
    try {
      if (req.user?.role === 'agent') {
        const current = await userRepo.findById(req.user.sub);
        if (current) {
          const wasOnDuty = Boolean(current.isOnDuty);
          if (wasOnDuty) {
            await userRepo.updateDutyStatus(current.id, false);
          }
          if (cxRepo?.recordAgentActivity) {
            try {
              await cxRepo.recordAgentActivity({
                agentUserId: current.id,
                agentName: current.name,
                agentUsername: current.username,
                eventType: wasOnDuty ? 'end_shift' : 'logout',
                actorUserId: current.id,
                actorName: current.name,
                note: wasOnDuty ? 'End shift otomatis saat logout' : 'Keluar dari sistem',
              });
            } catch {
              // Ignore logging failures on logout.
            }
          }
        }
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

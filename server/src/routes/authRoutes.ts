import { Router } from 'express';
import type { ServerConfig } from '../config/env.js';
import { createAuthMiddleware, type AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { createRateLimiter } from '../middleware/rateLimitMiddleware.js';
import type { UserRepository } from '../repositories/userRepository.js';
import { signAuthToken, verifyPassword } from '../services/authService.js';

export function createAuthRoutes(userRepo: UserRepository, config: ServerConfig): Router {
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

  router.post('/logout', requireAuth, (_req, res) => {
    res.json({ ok: true });
  });

  return router;
}

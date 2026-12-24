import type { NextFunction, Request, Response } from 'express';
import { verifyAuthToken } from '../services/authService.js';
import type { AuthTokenPayload, UserRecord, UserRole } from '../types/domain.js';

export interface AuthenticatedRequest extends Request {
  user?: AuthTokenPayload;
  isOnDuty?: boolean;
}

export interface AuthUserLookup {
  findById: (id: string) => Promise<UserRecord | null>;
}

export function createAuthMiddleware(authSecret: string, userRepo?: AuthUserLookup) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Sesi login diperlukan untuk mengakses endpoint ini.',
        },
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifyAuthToken(token, authSecret);
    if (!payload) {
      res.status(401).json({
        error: {
          code: 'INVALID_TOKEN',
          message: 'Token tidak valid atau telah kedaluwarsa. Silakan login kembali.',
        },
      });
      return;
    }

    if (userRepo) {
      try {
        const dbUser = await userRepo.findById(payload.sub);
        if (!dbUser) {
          res.status(401).json({
            error: {
              code: 'UNAUTHORIZED',
              message: 'Akun pengguna tidak ditemukan. Silakan login kembali.',
            },
          });
          return;
        }
        if (!dbUser.isActive) {
          res.status(403).json({
            error: {
              code: 'ACCOUNT_DISABLED',
              message: 'Akun Anda sedang dinonaktifkan oleh Admin.',
            },
          });
          return;
        }
        req.user = {
          ...payload,
          username: dbUser.username,
          name: dbUser.name,
          role: dbUser.role,
          subRole: dbUser.subRole,
        };
        req.isOnDuty = dbUser.isOnDuty;
      } catch (err) {
        next(err);
        return;
      }
    } else {
      req.user = payload;
    }

    next();
  };
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Autentikasi diperlukan.',
        },
      });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      const onlyAdmin = allowedRoles.length === 1 && allowedRoles[0] === 'admin';
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: onlyAdmin
            ? 'Akses ditolak: fitur ini hanya tersedia untuk role Admin.'
            : 'Akses ditolak: role Anda tidak memiliki izin untuk mengakses fitur ini.',
        },
      });
      return;
    }

    next();
  };
}

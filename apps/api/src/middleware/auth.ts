import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@krikbuzz/shared';
import { verifyToken } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  return parts[1].trim() || null;
}

export function createAuthMiddleware(jwtSecret: string) {
  const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      return next(AppError.unauthorized('Missing Bearer token'));
    }
    try {
      const payload = verifyToken(token, jwtSecret);
      req.user = {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        role: payload.role,
      };
      next();
    } catch {
      next(AppError.unauthorized('Invalid or expired token'));
    }
  };

  const optionalAuth = (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) return next();
    try {
      const payload = verifyToken(token, jwtSecret);
      req.user = {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        role: payload.role,
      };
    } catch {
      // ignore invalid optional token
    }
    next();
  };

  const requireAdmin = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(AppError.unauthorized('Missing Bearer token'));
    }
    if (req.user.role !== 'admin') {
      return next(AppError.forbidden('Admin role required'));
    }
    next();
  };

  return { requireAuth, optionalAuth, requireAdmin };
}

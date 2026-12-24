import { Router } from 'express';
import { loginSchema, signupSchema, type UserDTO } from '@krikbuzz/shared';
import type { DataStore } from '../lib/store.js';
import { hashPassword, signToken, verifyPassword } from '../lib/auth.js';
import { AppError } from '../lib/errors.js';
import type { AppConfig } from '../config/env.js';
import type { createAuthMiddleware } from '../middleware/auth.js';

export function createAuthRouter(
  store: DataStore,
  config: AppConfig,
  auth: ReturnType<typeof createAuthMiddleware>
): Router {
  const router = Router();

  router.post('/signup', async (req, res, next) => {
    try {
      // Zod strips unknown fields like `role`; we ALWAYS create role: 'fan'
      const body = signupSchema.parse(req.body);
      const existing = await store.findUserByEmail(body.email);
      if (existing) {
        throw AppError.conflict('An account with this email already exists');
      }

      const passwordHash = await hashPassword(body.password);
      const user = await store.createUser({
        email: body.email,
        passwordHash,
        name: body.name,
        role: 'fan',
      });

      const userDto: UserDTO = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt,
      };
      const token = signToken(
        { sub: user.id, email: user.email, name: user.name, role: user.role },
        config.JWT_SECRET,
        config.JWT_EXPIRES_IN
      );

      res.status(201).json({ token, user: userDto });
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', async (req, res, next) => {
    try {
      const body = loginSchema.parse(req.body);
      const user = await store.findUserByEmail(body.email);
      if (!user) {
        throw AppError.unauthorized('Invalid email or password');
      }

      const valid = await verifyPassword(body.password, user.passwordHash);
      if (!valid) {
        throw AppError.unauthorized('Invalid email or password');
      }

      const userDto: UserDTO = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt,
      };
      const token = signToken(
        { sub: user.id, email: user.email, name: user.name, role: user.role },
        config.JWT_SECRET,
        config.JWT_EXPIRES_IN
      );

      res.status(200).json({ token, user: userDto });
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', auth.requireAuth, async (req, res, next) => {
    try {
      const user = await store.findUserById(req.user!.id);
      if (!user) throw AppError.unauthorized('Account not found');
      const userDto: UserDTO = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt,
      };
      res.json({ user: userDto });
    } catch (err) {
      next(err);
    }
  });

  return router;
}

import bcrypt from 'bcryptjs';
import { Router, type NextFunction, type Request, type Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import type { PublicUser, User } from '../../domain/types.js';
import { NotFoundError, UnauthorizedError } from '../../errors/AppError.js';
import { createAuthMiddleware } from '../../middleware/auth.js';
import type { Repositories } from '../../repositories/contracts.js';

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(120),
  email: z.string().trim().email('Invalid email format').max(160),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72)
    .regex(/[A-Z]/, 'Password must include at least one uppercase letter')
    .regex(/[0-9]/, 'Password must include at least one number'),
});

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function createAuthRouter(repositories: Repositories, config: AppConfig): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(config.jwtSecret);

  const signToken = (user: User): string =>
    jwt.sign(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
      },
      config.jwtSecret,
      { expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'] },
    );

  router.post(
    '/register',
    asyncRoute(async (req, res) => {
      const payload = registerSchema.parse(req.body);
      const passwordHash = await bcrypt.hash(payload.password, 10);
      const user = await repositories.users.create({
        fullName: payload.fullName,
        email: payload.email,
        passwordHash,
        role: 'USER',
      });

      const token = signToken(user);
      res.status(201).json({
        data: {
          user: toPublicUser(user),
          token,
        },
      });
    }),
  );

  router.post(
    '/login',
    asyncRoute(async (req, res) => {
      const payload = loginSchema.parse(req.body);
      const user = await repositories.users.findByEmail(payload.email);
      if (!user) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const validPassword = await bcrypt.compare(payload.password, user.passwordHash);
      if (!validPassword) {
        throw new UnauthorizedError('Invalid email or password');
      }

      const token = signToken(user);
      res.status(200).json({
        data: {
          user: toPublicUser(user),
          token,
        },
      });
    }),
  );

  router.get(
    '/me',
    authenticate,
    asyncRoute(async (req, res) => {
      const user = await repositories.users.findById(req.auth!.sub);
      if (!user) {
        throw new NotFoundError('Authenticated user not found');
      }
      res.status(200).json({ data: toPublicUser(user) });
    }),
  );

  return router;
}

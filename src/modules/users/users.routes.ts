import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import { USER_ROLES } from '../../domain/types.js';
import { NotFoundError } from '../../errors/AppError.js';
import { createAuthMiddleware, requireRoles } from '../../middleware/auth.js';
import type { Repositories } from '../../repositories/contracts.js';
import { toPublicUser } from '../auth/auth.routes.js';

const listUsersQuerySchema = z.object({
  role: z.enum(USER_ROLES).optional(),
});

const updateRoleBodySchema = z.object({
  role: z.enum(USER_ROLES),
});

const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid user ID'),
});

function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function createUsersRouter(repositories: Repositories, config: AppConfig): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(config.jwtSecret);

  router.use(authenticate);

  router.get(
    '/',
    requireRoles('AGENT', 'ADMIN'),
    asyncRoute(async (req, res) => {
      const query = listUsersQuerySchema.parse(req.query);
      const users = await repositories.users.list(query.role);
      res.status(200).json({ data: users.map(toPublicUser) });
    }),
  );

  router.patch(
    '/:id/role',
    requireRoles('ADMIN'),
    asyncRoute(async (req, res) => {
      const { id } = uuidParamSchema.parse(req.params);
      const { role } = updateRoleBodySchema.parse(req.body);
      const updated = await repositories.users.updateRole(id, role);
      if (!updated) {
        throw new NotFoundError('User not found');
      }
      res.status(200).json({ data: toPublicUser(updated) });
    }),
  );

  return router;
}

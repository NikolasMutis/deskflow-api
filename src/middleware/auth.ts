import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole } from '../domain/types.js';
import { ForbiddenError, UnauthorizedError } from '../errors/AppError.js';

export interface AuthTokenPayload {
  sub: string;
  email: string;
  role: UserRole;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      auth?: AuthTokenPayload;
    }
  }
}

export function createAuthMiddleware(jwtSecret: string) {
  return function authenticate(req: Request, _res: Response, next: NextFunction): void {
    const authHeader = req.header('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      next(new UnauthorizedError('Missing or invalid Authorization header'));
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    try {
      const decoded = jwt.verify(token, jwtSecret) as AuthTokenPayload;
      if (!decoded.sub || !decoded.role) {
        next(new UnauthorizedError('Invalid token payload'));
        return;
      }
      req.auth = {
        sub: decoded.sub,
        email: decoded.email,
        role: decoded.role,
      };
      next();
    } catch {
      next(new UnauthorizedError('Invalid or expired authentication token'));
    }
  };
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      next(new ForbiddenError(`Requires one of the following roles: ${allowedRoles.join(', ')}`));
      return;
    }
    next();
  };
}

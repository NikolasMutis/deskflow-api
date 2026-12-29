import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
    }
  }
}

export function requestContextMiddleware(
  enableLogs: boolean,
): (req: Request, res: Response, next: NextFunction) => void {
  return (req, res, next) => {
    const incomingId = req.header('x-request-id');
    const requestId =
      incomingId && incomingId.trim().length > 0 ? incomingId.trim() : crypto.randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    if (enableLogs) {
      const startedAt = Date.now();
      res.on('finish', () => {
        const entry = {
          level: res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
          requestId,
          method: req.method,
          path: req.originalUrl,
          statusCode: res.statusCode,
          durationMs: Date.now() - startedAt,
          timestamp: new Date().toISOString(),
        };
        console.log(JSON.stringify(entry));
      });
    }

    next();
  };
}

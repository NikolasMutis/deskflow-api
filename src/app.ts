import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import type { AppConfig } from './config/env.js';
import { openApiSpec } from './docs/openapi.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { requestContextMiddleware } from './middleware/requestContext.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createMetricsRouter } from './modules/metrics/metrics.routes.js';
import { createTicketsRouter } from './modules/tickets/tickets.routes.js';
import { createUsersRouter } from './modules/users/users.routes.js';
import type { Repositories } from './repositories/contracts.js';

export interface CreateAppOptions {
  repositories: Repositories;
  config: AppConfig;
}

export function createApp({ repositories, config }: CreateAppOptions): Express {
  const app = express();
  const startedAt = Date.now();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((o) => o.trim()),
    }),
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(requestContextMiddleware(config.nodeEnv !== 'test'));

  if (config.nodeEnv !== 'test') {
    app.use(
      rateLimit({
        windowMs: config.rateLimitWindowMs,
        max: config.rateLimitMax,
        standardHeaders: true,
        legacyHeaders: false,
      }),
    );
  }

  app.get('/health', async (_req, res) => {
    const db = await repositories.healthCheck();
    const statusCode = db.connected ? 200 : 503;
    res.status(statusCode).json({
      status: db.connected ? 'ok' : 'degraded',
      service: 'deskflow-api',
      storage: config.storageDriver,
      database: db.connected ? 'connected' : 'disconnected',
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/docs.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });

  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  app.use('/api/v1/auth', createAuthRouter(repositories, config));
  app.use('/api/v1/users', createUsersRouter(repositories, config));
  app.use('/api/v1/tickets', createTicketsRouter(repositories, config));
  app.use('/api/v1/metrics', createMetricsRouter(repositories, config));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

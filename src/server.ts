import { loadConfig } from './config/env.js';
import { createApp } from './app.js';
import { createPgPool } from './db/pool.js';
import { createMemoryRepositories } from './repositories/memory/index.js';
import { createPostgresRepositories } from './repositories/postgres/index.js';
import type { Pool } from 'pg';

async function bootstrap() {
  const config = loadConfig();
  let pool: Pool | null = null;

  const repositories =
    config.storageDriver === 'postgres'
      ? (() => {
          pool = createPgPool(config.databaseUrl!);
          return createPostgresRepositories(pool);
        })()
      : createMemoryRepositories();

  const app = createApp({ repositories, config });

  const server = app.listen(config.port, () => {
    console.log(
      JSON.stringify({
        level: 'info',
        message: 'DeskFlow API listening',
        port: config.port,
        storageDriver: config.storageDriver,
        docsUrl: `http://localhost:${config.port}/docs`,
        healthUrl: `http://localhost:${config.port}/health`,
        timestamp: new Date().toISOString(),
      }),
    );
  });

  const shutdown = (signal: string) => {
    console.log(JSON.stringify({ level: 'info', message: `Received ${signal}, shutting down...` }));
    server.close(async () => {
      if (pool) {
        await pool.end();
      }
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

bootstrap().catch((error) => {
  console.error('Failed to start DeskFlow API:', error);
  process.exit(1);
});

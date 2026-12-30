import { Pool } from 'pg';

export function createPgPool(databaseUrl: string): Pool {
  const requireSsl =
    process.env.DATABASE_SSL === 'true' ||
    databaseUrl.includes('sslmode=require') ||
    databaseUrl.includes('render.com');

  return new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(requireSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  });
}

import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createPgPool } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { createPostgresRepositories } from '../../src/repositories/postgres/index.js';
import type { Express } from 'express';
import type { Pool } from 'pg';

const runPostgresTests =
  process.env.STORAGE_DRIVER === 'postgres' && Boolean(process.env.DATABASE_URL);

describe.skipIf(!runPostgresTests)('DeskFlow API - PostgreSQL Integration', () => {
  let pool: Pool;
  let app: Express;

  beforeAll(async () => {
    pool = createPgPool(process.env.DATABASE_URL!);
    await runMigrations(pool);
    await pool.query('TRUNCATE TABLE ticket_comments, tickets, users RESTART IDENTITY CASCADE');

    const repositories = createPostgresRepositories(pool);
    app = createApp({
      repositories,
      config: {
        port: 0,
        nodeEnv: 'test',
        corsOrigin: '*',
        storageDriver: 'postgres',
        databaseUrl: process.env.DATABASE_URL,
        jwtSecret: 'postgres-integration-test-secret-min-32-chars',
        jwtExpiresIn: '1h',
        rateLimitWindowMs: 60_000,
        rateLimitMax: 1000,
      },
    });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('persists users, tickets, comments, and computes metrics against real PostgreSQL', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.storage).toBe('postgres');
    expect(health.body.database).toBe('connected');

    const reg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Postgres Tester',
      email: 'pgtester@example.com',
      password: 'Password123!',
    });
    expect(reg.status).toBe(201);

    // Promote user directly in DB to ADMIN to verify full flow
    await pool.query(`UPDATE users SET role = 'ADMIN' WHERE id = $1`, [reg.body.data.user.id]);
    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'pgtester@example.com',
      password: 'Password123!',
    });
    expect(login.status).toBe(200);
    const token = login.body.data.token as string;

    const ticket = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Database connection pool exhaustion',
        description: 'Investigating slow queries and pool exhaustion under peak traffic.',
        category: 'SOFTWARE',
        priority: 'HIGH',
      });
    expect(ticket.status).toBe(201);
    expect(ticket.body.data.code).toMatch(/^DF-\d+$/);

    const comment = await request(app)
      .post(`/api/v1/tickets/${ticket.body.data.id}/comments`)
      .set('Authorization', `Bearer ${token}`)
      .send({ body: 'Added composite index and increased pool timeout.', isInternal: true });
    expect(comment.status).toBe(201);

    const metrics = await request(app)
      .get('/api/v1/metrics/overview')
      .set('Authorization', `Bearer ${token}`);
    expect(metrics.status).toBe(200);
    expect(metrics.body.data.totalTickets).toBe(1);
    expect(metrics.body.data.byPriority.HIGH).toBe(1);
  });
});

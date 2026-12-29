import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { createMemoryRepositories } from '../../src/repositories/memory/index.js';
import type { Express } from 'express';

const TEST_JWT_SECRET = 'test-secret-key-for-deskflow-api-at-least-32-chars';

describe('DeskFlow API - Full REST, Auth, RBAC, Tickets, Comments & Metrics', () => {
  let app: Express;
  let repositories: ReturnType<typeof createMemoryRepositories>;

  beforeEach(() => {
    repositories = createMemoryRepositories();
    app = createApp({
      repositories,
      config: {
        port: 0,
        nodeEnv: 'test',
        corsOrigin: '*',
        storageDriver: 'memory',
        jwtSecret: TEST_JWT_SECRET,
        jwtExpiresIn: '2h',
        rateLimitWindowMs: 60_000,
        rateLimitMax: 1000,
      },
    });
  });

  async function registerAndLogin(
    fullName: string,
    email: string,
    password = 'Password123!',
    promoteTo?: 'AGENT' | 'ADMIN',
  ) {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ fullName, email, password });

    expect(res.status).toBe(201);

    if (promoteTo) {
      await repositories.users.updateRole(res.body.data.user.id, promoteTo);
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email, password });
      expect(loginRes.status).toBe(200);
      return {
        token: loginRes.body.data.token as string,
        user: loginRes.body.data.user,
      };
    }

    return {
      token: res.body.data.token as string,
      user: res.body.data.user,
    };
  }

  it('serves health check and OpenAPI JSON specification', async () => {
    const healthRes = await request(app).get('/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');
    expect(healthRes.body.service).toBe('deskflow-api');
    expect(healthRes.headers['x-request-id']).toBeTruthy();

    const docsRes = await request(app).get('/docs.json');
    expect(docsRes.status).toBe(200);
    expect(docsRes.body.openapi).toBe('3.0.3');
    expect(docsRes.body.paths['/api/v1/tickets']).toBeDefined();
  });

  it('handles user registration, duplicate prevention, login, and /auth/me', async () => {
    const regRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Nikolas Mutis',
      email: 'nikolas@example.com',
      password: 'Password123!',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.data.user.email).toBe('nikolas@example.com');
    expect(regRes.body.data.user.role).toBe('USER');
    expect(regRes.body.data.user.passwordHash).toBeUndefined();
    expect(regRes.body.data.token).toBeTruthy();

    // Duplicate email returns 409
    const dupRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Nikolas Duplicate',
      email: 'NIKOLAS@example.com',
      password: 'Password123!',
    });
    expect(dupRes.status).toBe(409);

    // Invalid password fails login
    const badLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'nikolas@example.com',
      password: 'WrongPassword1!',
    });
    expect(badLogin.status).toBe(401);

    // /me works with bearer token
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${regRes.body.data.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.email).toBe('nikolas@example.com');
  });

  it('enforces RBAC on tickets, internal comments, status transitions, and metrics', async () => {
    const alice = await registerAndLogin('Alice Requester', 'alice@example.com');
    const bob = await registerAndLogin('Bob Requester', 'bob@example.com');
    const agent = await registerAndLogin('Carlos Agent', 'carlos@example.com', 'Password123!', 'AGENT');
    const admin = await registerAndLogin('Diana Admin', 'diana@example.com', 'Password123!', 'ADMIN');

    // Alice creates a CRITICAL ticket
    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${alice.token}`)
      .send({
        title: 'VPN disconnected in finance department',
        description: 'Cannot reach internal ERP server since 09:00 AM.',
        category: 'NETWORK',
        priority: 'CRITICAL',
      });

    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.data.id as string;
    expect(createRes.body.data.code).toMatch(/^DF-\d+$/);
    expect(createRes.body.data.status).toBe('OPEN');
    expect(createRes.body.data.slaStatus).toBe('ON_TRACK');

    // Bob cannot view Alice's ticket
    const bobGet = await request(app)
      .get(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${bob.token}`);
    expect(bobGet.status).toBe(403);

    // Alice cannot post an internal note
    const aliceInternal = await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${alice.token}`)
      .send({ body: 'Trying internal note', isInternal: true });
    expect(aliceInternal.status).toBe(403);

    // Agent posts one internal note and one public reply
    const internalRes = await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ body: 'Checking firewall rules on gateway-02', isInternal: true });
    expect(internalRes.status).toBe(201);

    const publicRes = await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ body: 'We are investigating the VPN issue now.', isInternal: false });
    expect(publicRes.status).toBe(201);

    // Alice only sees public comments; Agent sees both
    const aliceComments = await request(app)
      .get(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${alice.token}`);
    expect(aliceComments.status).toBe(200);
    expect(aliceComments.body.data).toHaveLength(1);
    expect(aliceComments.body.data[0].isInternal).toBe(false);

    const agentComments = await request(app)
      .get(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${agent.token}`);
    expect(agentComments.status).toBe(200);
    expect(agentComments.body.data).toHaveLength(2);

    // Agent assigns and transitions ticket OPEN -> IN_PROGRESS -> RESOLVED -> CLOSED
    const assignRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ assigneeId: agent.user.id, status: 'IN_PROGRESS' });
    expect(assignRes.status).toBe(200);
    expect(assignRes.body.data.assigneeId).toBe(agent.user.id);
    expect(assignRes.body.data.status).toBe('IN_PROGRESS');

    const resolveRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'RESOLVED' });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.resolvedAt).toBeTruthy();
    expect(resolveRes.body.data.slaStatus).toBe('MET');

    const closeRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'CLOSED' });
    expect(closeRes.status).toBe(200);

    // Invalid transition CLOSED -> OPEN returns 422
    const invalidTransition = await request(app)
      .patch(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agent.token}`)
      .send({ status: 'OPEN' });
    expect(invalidTransition.status).toBe(422);

    // Regular user cannot read metrics; Agent can
    const userMetrics = await request(app)
      .get('/api/v1/metrics/overview')
      .set('Authorization', `Bearer ${alice.token}`);
    expect(userMetrics.status).toBe(403);

    const agentMetrics = await request(app)
      .get('/api/v1/metrics/overview')
      .set('Authorization', `Bearer ${agent.token}`);
    expect(agentMetrics.status).toBe(200);
    expect(agentMetrics.body.data.totalTickets).toBe(1);
    expect(agentMetrics.body.data.byStatus.CLOSED).toBe(1);
    expect(agentMetrics.body.data.slaComplianceRate).toBe(100);

    // Agent cannot delete tickets; Admin can
    const agentDelete = await request(app)
      .delete(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${agent.token}`);
    expect(agentDelete.status).toBe(403);

    const adminDelete = await request(app)
      .delete(`/api/v1/tickets/${ticketId}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(adminDelete.status).toBe(204);
  });
});

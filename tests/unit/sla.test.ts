import { describe, expect, it } from 'vitest';
import {
  calculateSlaDueAt,
  evaluateSlaStatus,
  isValidStatusTransition,
} from '../../src/domain/sla.js';

describe('SLA & Ticket Workflow Domain Rules', () => {
  it('calculates SLA deadlines according to ticket priority', () => {
    const base = new Date('2026-06-01T12:00:00.000Z');

    expect(calculateSlaDueAt('CRITICAL', base).toISOString()).toBe('2026-06-01T16:00:00.000Z');
    expect(calculateSlaDueAt('HIGH', base).toISOString()).toBe('2026-06-01T20:00:00.000Z');
    expect(calculateSlaDueAt('MEDIUM', base).toISOString()).toBe('2026-06-02T12:00:00.000Z');
    expect(calculateSlaDueAt('LOW', base).toISOString()).toBe('2026-06-04T12:00:00.000Z');
  });

  it('evaluates SLA status as ON_TRACK, AT_RISK, BREACHED, or MET', () => {
    const createdAt = new Date('2026-06-01T08:00:00.000Z');
    const dueAt = new Date('2026-06-01T12:00:00.000Z'); // 4-hour window

    expect(
      evaluateSlaStatus({
        status: 'OPEN',
        createdAt,
        slaDueAt: dueAt,
        resolvedAt: null,
        now: new Date('2026-06-01T09:00:00.000Z'),
      }),
    ).toBe('ON_TRACK');

    // Within final 25% of SLA window => AT_RISK
    expect(
      evaluateSlaStatus({
        status: 'IN_PROGRESS',
        createdAt,
        slaDueAt: dueAt,
        resolvedAt: null,
        now: new Date('2026-06-01T11:30:00.000Z'),
      }),
    ).toBe('AT_RISK');

    expect(
      evaluateSlaStatus({
        status: 'OPEN',
        createdAt,
        slaDueAt: dueAt,
        resolvedAt: null,
        now: new Date('2026-06-01T12:05:00.000Z'),
      }),
    ).toBe('BREACHED');

    expect(
      evaluateSlaStatus({
        status: 'RESOLVED',
        createdAt,
        slaDueAt: dueAt,
        resolvedAt: new Date('2026-06-01T11:00:00.000Z'),
        now: new Date('2026-06-02T00:00:00.000Z'),
      }),
    ).toBe('MET');

    expect(
      evaluateSlaStatus({
        status: 'RESOLVED',
        createdAt,
        slaDueAt: dueAt,
        resolvedAt: new Date('2026-06-01T13:00:00.000Z'),
        now: new Date('2026-06-02T00:00:00.000Z'),
      }),
    ).toBe('BREACHED');
  });

  it('enforces valid ticket status transitions', () => {
    expect(isValidStatusTransition('OPEN', 'IN_PROGRESS')).toBe(true);
    expect(isValidStatusTransition('IN_PROGRESS', 'WAITING_USER')).toBe(true);
    expect(isValidStatusTransition('IN_PROGRESS', 'RESOLVED')).toBe(true);
    expect(isValidStatusTransition('RESOLVED', 'CLOSED')).toBe(true);
    expect(isValidStatusTransition('RESOLVED', 'IN_PROGRESS')).toBe(true);

    // Closed tickets cannot transition back directly to OPEN or IN_PROGRESS
    expect(isValidStatusTransition('CLOSED', 'OPEN')).toBe(false);
    expect(isValidStatusTransition('CLOSED', 'IN_PROGRESS')).toBe(false);
  });
});

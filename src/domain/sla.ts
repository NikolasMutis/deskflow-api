import type { SlaStatus, TicketPriority, TicketStatus } from './types.js';

const SLA_HOURS_BY_PRIORITY: Record<TicketPriority, number> = {
  CRITICAL: 4,
  HIGH: 8,
  MEDIUM: 24,
  LOW: 72,
};

const ALLOWED_TRANSITIONS: Record<TicketStatus, readonly TicketStatus[]> = {
  OPEN: ['IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['WAITING_USER', 'RESOLVED', 'CLOSED'],
  WAITING_USER: ['IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  RESOLVED: ['IN_PROGRESS', 'CLOSED'],
  CLOSED: [],
};

export function calculateSlaDueAt(priority: TicketPriority, fromDate: Date = new Date()): Date {
  const hours = SLA_HOURS_BY_PRIORITY[priority];
  return new Date(fromDate.getTime() + hours * 60 * 60 * 1000);
}

export function evaluateSlaStatus(params: {
  status: TicketStatus;
  createdAt: Date;
  slaDueAt: Date;
  resolvedAt: Date | null;
  now?: Date;
}): SlaStatus {
  const now = params.now ?? new Date();

  if (params.status === 'RESOLVED' || params.status === 'CLOSED') {
    const completionTime = params.resolvedAt ?? now;
    return completionTime.getTime() <= params.slaDueAt.getTime() ? 'MET' : 'BREACHED';
  }

  if (now.getTime() > params.slaDueAt.getTime()) {
    return 'BREACHED';
  }

  const totalWindowMs = params.slaDueAt.getTime() - params.createdAt.getTime();
  const remainingMs = params.slaDueAt.getTime() - now.getTime();
  if (totalWindowMs > 0 && remainingMs <= totalWindowMs * 0.25) {
    return 'AT_RISK';
  }

  return 'ON_TRACK';
}

export function isValidStatusTransition(from: TicketStatus, to: TicketStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from].includes(to);
}

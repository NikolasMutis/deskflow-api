import { Router, type NextFunction, type Request, type Response } from 'express';
import type { AppConfig } from '../../config/env.js';
import { evaluateSlaStatus } from '../../domain/sla.js';
import type { MetricsOverview, TicketPriority, TicketStatus } from '../../domain/types.js';
import { createAuthMiddleware, requireRoles } from '../../middleware/auth.js';
import type { Repositories } from '../../repositories/contracts.js';

function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function createMetricsRouter(repositories: Repositories, config: AppConfig): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(config.jwtSecret);

  router.get(
    '/overview',
    authenticate,
    requireRoles('AGENT', 'ADMIN'),
    asyncRoute(async (_req, res) => {
      const tickets = await repositories.tickets.listAll();

      const byStatus: Record<TicketStatus, number> = {
        OPEN: 0,
        IN_PROGRESS: 0,
        WAITING_USER: 0,
        RESOLVED: 0,
        CLOSED: 0,
      };

      const byPriority: Record<TicketPriority, number> = {
        LOW: 0,
        MEDIUM: 0,
        HIGH: 0,
        CRITICAL: 0,
      };

      let slaBreachedCount = 0;
      let resolvedDurationSumMs = 0;
      let resolvedCount = 0;

      for (const ticket of tickets) {
        byStatus[ticket.status] += 1;
        byPriority[ticket.priority] += 1;

        const slaStatus = evaluateSlaStatus({
          status: ticket.status,
          createdAt: ticket.createdAt,
          slaDueAt: ticket.slaDueAt,
          resolvedAt: ticket.resolvedAt,
        });

        if (slaStatus === 'BREACHED') {
          slaBreachedCount += 1;
        }

        if (ticket.resolvedAt) {
          resolvedDurationSumMs += Math.max(
            0,
            ticket.resolvedAt.getTime() - ticket.createdAt.getTime(),
          );
          resolvedCount += 1;
        }
      }

      const totalTickets = tickets.length;
      const slaComplianceRate =
        totalTickets === 0
          ? 100
          : Number((((totalTickets - slaBreachedCount) / totalTickets) * 100).toFixed(2));

      const averageResolutionHours =
        resolvedCount === 0
          ? null
          : Number((resolvedDurationSumMs / resolvedCount / (1000 * 60 * 60)).toFixed(2));

      const overview: MetricsOverview = {
        totalTickets,
        byStatus,
        byPriority,
        slaBreachedCount,
        slaComplianceRate,
        averageResolutionHours,
      };

      res.status(200).json({ data: overview });
    }),
  );

  return router;
}

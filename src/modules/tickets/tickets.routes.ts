import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import {
  calculateSlaDueAt,
  evaluateSlaStatus,
  isValidStatusTransition,
} from '../../domain/sla.js';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type Ticket,
  type TicketView,
} from '../../domain/types.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
} from '../../errors/AppError.js';
import { createAuthMiddleware, requireRoles } from '../../middleware/auth.js';
import type { Repositories, UpdateTicketInput } from '../../repositories/contracts.js';

const createTicketSchema = z.object({
  title: z.string().trim().min(5, 'Title must be at least 5 characters').max(150),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(4000),
  category: z.enum(TICKET_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES).default('MEDIUM'),
});

const listTicketsQuerySchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  category: z.enum(TICKET_CATEGORIES).optional(),
  assigneeId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const updateTicketSchema = z
  .object({
    title: z.string().trim().min(5).max(150).optional(),
    description: z.string().trim().min(10).max(4000).optional(),
    category: z.enum(TICKET_CATEGORIES).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    status: z.enum(TICKET_STATUSES).optional(),
    assigneeId: z.string().uuid().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'Comment body cannot be empty').max(2000),
  isInternal: z.boolean().default(false),
});

const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid ticket ID'),
});

function toTicketView(ticket: Ticket): TicketView {
  return {
    ...ticket,
    slaStatus: evaluateSlaStatus({
      status: ticket.status,
      createdAt: ticket.createdAt,
      slaDueAt: ticket.slaDueAt,
      resolvedAt: ticket.resolvedAt,
    }),
  };
}

function asyncRoute(fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) {
  return (req: Request, res: Response, next: NextFunction) => {
    void fn(req, res, next).catch(next);
  };
}

export function createTicketsRouter(repositories: Repositories, config: AppConfig): Router {
  const router = Router();
  const authenticate = createAuthMiddleware(config.jwtSecret);

  router.use(authenticate);

  router.post(
    '/',
    asyncRoute(async (req, res) => {
      const payload = createTicketSchema.parse(req.body);
      const created = await repositories.tickets.create({
        title: payload.title,
        description: payload.description,
        category: payload.category,
        priority: payload.priority,
        requesterId: req.auth!.sub,
        slaDueAt: calculateSlaDueAt(payload.priority),
      });

      res.status(201).json({ data: toTicketView(created) });
    }),
  );

  router.get(
    '/',
    asyncRoute(async (req, res) => {
      const query = listTicketsQuerySchema.parse(req.query);
      const isStaff = req.auth!.role === 'AGENT' || req.auth!.role === 'ADMIN';

      const result = await repositories.tickets.list({
        ...query,
        requesterId: isStaff ? undefined : req.auth!.sub,
      });

      res.status(200).json({
        data: result.items.map(toTicketView),
        meta: {
          total: result.total,
          page: result.page,
          limit: result.limit,
          totalPages: result.totalPages,
        },
      });
    }),
  );

  router.get(
    '/:id',
    asyncRoute(async (req, res) => {
      const { id } = uuidParamSchema.parse(req.params);
      const ticket = await repositories.tickets.findById(id);
      if (!ticket) {
        throw new NotFoundError('Ticket not found');
      }

      const isStaff = req.auth!.role === 'AGENT' || req.auth!.role === 'ADMIN';
      if (!isStaff && ticket.requesterId !== req.auth!.sub) {
        throw new ForbiddenError('You can only view your own tickets');
      }

      res.status(200).json({ data: toTicketView(ticket) });
    }),
  );

  router.patch(
    '/:id',
    asyncRoute(async (req, res) => {
      const { id } = uuidParamSchema.parse(req.params);
      const payload = updateTicketSchema.parse(req.body);
      const existing = await repositories.tickets.findById(id);
      if (!existing) {
        throw new NotFoundError('Ticket not found');
      }

      const isStaff = req.auth!.role === 'AGENT' || req.auth!.role === 'ADMIN';
      if (!isStaff) {
        if (existing.requesterId !== req.auth!.sub) {
          throw new ForbiddenError('You can only update your own tickets');
        }
        if (payload.assigneeId !== undefined || payload.priority !== undefined) {
          throw new ForbiddenError('Only support agents or admins can assign tickets or change priority');
        }
        if (payload.status !== undefined && payload.status !== 'CLOSED') {
          throw new ForbiddenError('Requesters can only close their own tickets');
        }
      }

      if (payload.status && !isValidStatusTransition(existing.status, payload.status)) {
        throw new UnprocessableEntityError(
          `Invalid ticket status transition from ${existing.status} to ${payload.status}`,
        );
      }

      if (payload.assigneeId) {
        const assignee = await repositories.users.findById(payload.assigneeId);
        if (!assignee || (assignee.role !== 'AGENT' && assignee.role !== 'ADMIN')) {
          throw new BadRequestError('Assignee must be an existing AGENT or ADMIN user');
        }
      }

      const updateInput: UpdateTicketInput = { ...payload };

      if (payload.priority && payload.priority !== existing.priority) {
        updateInput.slaDueAt = calculateSlaDueAt(payload.priority, existing.createdAt);
      }

      if (payload.status === 'RESOLVED' && !existing.resolvedAt) {
        updateInput.resolvedAt = new Date();
      } else if (payload.status === 'IN_PROGRESS' && existing.status === 'RESOLVED') {
        updateInput.resolvedAt = null;
      }

      const updated = await repositories.tickets.update(id, updateInput);
      if (!updated) {
        throw new NotFoundError('Ticket not found');
      }

      res.status(200).json({ data: toTicketView(updated) });
    }),
  );

  router.delete(
    '/:id',
    requireRoles('ADMIN'),
    asyncRoute(async (req, res) => {
      const { id } = uuidParamSchema.parse(req.params);
      const deleted = await repositories.tickets.delete(id);
      if (!deleted) {
        throw new NotFoundError('Ticket not found');
      }
      res.status(204).send();
    }),
  );

  router.post(
    '/:id/comments',
    asyncRoute(async (req, res) => {
      const { id } = uuidParamSchema.parse(req.params);
      const payload = createCommentSchema.parse(req.body);

      const ticket = await repositories.tickets.findById(id);
      if (!ticket) {
        throw new NotFoundError('Ticket not found');
      }

      const isStaff = req.auth!.role === 'AGENT' || req.auth!.role === 'ADMIN';
      if (!isStaff && ticket.requesterId !== req.auth!.sub) {
        throw new ForbiddenError('You can only comment on your own tickets');
      }
      if (!isStaff && payload.isInternal) {
        throw new ForbiddenError('Only support agents or admins can post internal notes');
      }

      const comment = await repositories.comments.create({
        ticketId: ticket.id,
        authorId: req.auth!.sub,
        body: payload.body,
        isInternal: payload.isInternal,
      });

      res.status(201).json({ data: comment });
    }),
  );

  router.get(
    '/:id/comments',
    asyncRoute(async (req, res) => {
      const { id } = uuidParamSchema.parse(req.params);
      const ticket = await repositories.tickets.findById(id);
      if (!ticket) {
        throw new NotFoundError('Ticket not found');
      }

      const isStaff = req.auth!.role === 'AGENT' || req.auth!.role === 'ADMIN';
      if (!isStaff && ticket.requesterId !== req.auth!.sub) {
        throw new ForbiddenError('You can only view comments on your own tickets');
      }

      const comments = await repositories.comments.listByTicketId(ticket.id, isStaff);
      res.status(200).json({ data: comments });
    }),
  );

  return router;
}

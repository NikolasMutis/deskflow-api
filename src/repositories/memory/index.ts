import crypto from 'node:crypto';
import type { Ticket, TicketComment, User, UserRole } from '../../domain/types.js';
import { ConflictError } from '../../errors/AppError.js';
import type {
  CommentRepository,
  CreateCommentInput,
  CreateTicketInput,
  CreateUserInput,
  Repositories,
  TicketListFilters,
  TicketRepository,
  UpdateTicketInput,
  UserRepository,
} from '../contracts.js';

export function createMemoryRepositories(): Repositories {
  const usersMap = new Map<string, User>();
  const ticketsMap = new Map<string, Ticket>();
  const commentsList: TicketComment[] = [];
  let ticketCounter = 1000;

  const users: UserRepository = {
    async create(input: CreateUserInput): Promise<User> {
      const normalizedEmail = input.email.trim().toLowerCase();
      for (const existing of usersMap.values()) {
        if (existing.email === normalizedEmail) {
          throw new ConflictError('A user with this email already exists');
        }
      }

      const now = new Date();
      const user: User = {
        id: crypto.randomUUID(),
        fullName: input.fullName.trim(),
        email: normalizedEmail,
        passwordHash: input.passwordHash,
        role: input.role ?? 'USER',
        createdAt: now,
        updatedAt: now,
      };
      usersMap.set(user.id, user);
      return { ...user };
    },

    async findByEmail(email: string): Promise<User | null> {
      const normalizedEmail = email.trim().toLowerCase();
      for (const user of usersMap.values()) {
        if (user.email === normalizedEmail) return { ...user };
      }
      return null;
    },

    async findById(id: string): Promise<User | null> {
      const user = usersMap.get(id);
      return user ? { ...user } : null;
    },

    async list(role?: UserRole): Promise<User[]> {
      const all = Array.from(usersMap.values())
        .filter((u) => (!role ? true : u.role === role))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      return all.map((u) => ({ ...u }));
    },

    async updateRole(id: string, role: UserRole): Promise<User | null> {
      const existing = usersMap.get(id);
      if (!existing) return null;
      const updated: User = { ...existing, role, updatedAt: new Date() };
      usersMap.set(id, updated);
      return { ...updated };
    },
  };

  const tickets: TicketRepository = {
    async create(input: CreateTicketInput): Promise<Ticket> {
      ticketCounter += 1;
      const now = new Date();
      const ticket: Ticket = {
        id: crypto.randomUUID(),
        code: `DF-${ticketCounter}`,
        title: input.title.trim(),
        description: input.description.trim(),
        category: input.category,
        priority: input.priority,
        status: 'OPEN',
        requesterId: input.requesterId,
        assigneeId: null,
        slaDueAt: new Date(input.slaDueAt),
        resolvedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      ticketsMap.set(ticket.id, ticket);
      return { ...ticket };
    },

    async findById(id: string): Promise<Ticket | null> {
      const ticket = ticketsMap.get(id);
      return ticket ? { ...ticket } : null;
    },

    async list(filters: TicketListFilters) {
      const searchLower = filters.search?.trim().toLowerCase();
      const filtered = Array.from(ticketsMap.values())
        .filter((t) => {
          if (filters.requesterId && t.requesterId !== filters.requesterId) return false;
          if (filters.assigneeId && t.assigneeId !== filters.assigneeId) return false;
          if (filters.status && t.status !== filters.status) return false;
          if (filters.priority && t.priority !== filters.priority) return false;
          if (filters.category && t.category !== filters.category) return false;
          if (searchLower) {
            const haystack = `${t.code} ${t.title} ${t.description}`.toLowerCase();
            if (!haystack.includes(searchLower)) return false;
          }
          return true;
        })
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

      const total = filtered.length;
      const start = (filters.page - 1) * filters.limit;
      const items = filtered.slice(start, start + filters.limit).map((t) => ({ ...t }));

      return {
        items,
        total,
        page: filters.page,
        limit: filters.limit,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      };
    },

    async listAll(): Promise<Ticket[]> {
      return Array.from(ticketsMap.values()).map((t) => ({ ...t }));
    },

    async update(id: string, input: UpdateTicketInput): Promise<Ticket | null> {
      const existing = ticketsMap.get(id);
      if (!existing) return null;
      const updated: Ticket = {
        ...existing,
        title: input.title !== undefined ? input.title.trim() : existing.title,
        description:
          input.description !== undefined ? input.description.trim() : existing.description,
        category: input.category ?? existing.category,
        priority: input.priority ?? existing.priority,
        status: input.status ?? existing.status,
        assigneeId: input.assigneeId !== undefined ? input.assigneeId : existing.assigneeId,
        slaDueAt: input.slaDueAt !== undefined ? new Date(input.slaDueAt) : existing.slaDueAt,
        resolvedAt: input.resolvedAt !== undefined ? input.resolvedAt : existing.resolvedAt,
        updatedAt: new Date(),
      };
      ticketsMap.set(id, updated);
      return { ...updated };
    },

    async delete(id: string): Promise<boolean> {
      const existed = ticketsMap.delete(id);
      if (existed) {
        for (let i = commentsList.length - 1; i >= 0; i -= 1) {
          if (commentsList[i]?.ticketId === id) {
            commentsList.splice(i, 1);
          }
        }
      }
      return existed;
    },
  };

  const comments: CommentRepository = {
    async create(input: CreateCommentInput): Promise<TicketComment> {
      const comment: TicketComment = {
        id: crypto.randomUUID(),
        ticketId: input.ticketId,
        authorId: input.authorId,
        body: input.body.trim(),
        isInternal: input.isInternal,
        createdAt: new Date(),
      };
      commentsList.push(comment);
      return { ...comment };
    },

    async listByTicketId(ticketId: string, includeInternal: boolean): Promise<TicketComment[]> {
      return commentsList
        .filter((c) => c.ticketId === ticketId && (includeInternal || !c.isInternal))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((c) => ({ ...c }));
    },
  };

  return {
    users,
    tickets,
    comments,
    async healthCheck() {
      return { connected: true };
    },
  };
}

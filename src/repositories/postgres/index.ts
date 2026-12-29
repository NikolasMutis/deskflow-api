import type { Pool, QueryResultRow } from 'pg';
import type {
  Ticket,
  TicketCategory,
  TicketComment,
  TicketPriority,
  TicketStatus,
  User,
  UserRole,
} from '../../domain/types.js';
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

interface UserRow extends QueryResultRow {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: Date;
  updated_at: Date;
}

interface TicketRow extends QueryResultRow {
  id: string;
  code: string;
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  requester_id: string;
  assignee_id: string | null;
  sla_due_at: Date;
  resolved_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

interface CommentRow extends QueryResultRow {
  id: string;
  ticket_id: string;
  author_id: string;
  body: string;
  is_internal: boolean;
  created_at: Date;
}

function mapUser(row: UserRow): User {
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function mapTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    code: row.code,
    title: row.title,
    description: row.description,
    category: row.category,
    priority: row.priority,
    status: row.status,
    requesterId: row.requester_id,
    assigneeId: row.assignee_id,
    slaDueAt: new Date(row.sla_due_at),
    resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  };
}

function mapComment(row: CommentRow): TicketComment {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    authorId: row.author_id,
    body: row.body,
    isInternal: row.is_internal,
    createdAt: new Date(row.created_at),
  };
}

export function createPostgresRepositories(pool: Pool): Repositories {
  const users: UserRepository = {
    async create(input: CreateUserInput): Promise<User> {
      try {
        const result = await pool.query<UserRow>(
          `INSERT INTO users (full_name, email, password_hash, role)
           VALUES ($1, lower($2), $3, $4)
           RETURNING *`,
          [input.fullName.trim(), input.email.trim(), input.passwordHash, input.role ?? 'USER'],
        );
        return mapUser(result.rows[0]!);
      } catch (err: unknown) {
        const pgErr = err as { code?: string };
        if (pgErr.code === '23505') {
          throw new ConflictError('A user with this email already exists');
        }
        throw err;
      }
    },

    async findByEmail(email: string): Promise<User | null> {
      const result = await pool.query<UserRow>(
        'SELECT * FROM users WHERE lower(email) = lower($1) LIMIT 1',
        [email.trim()],
      );
      return result.rows[0] ? mapUser(result.rows[0]) : null;
    },

    async findById(id: string): Promise<User | null> {
      const result = await pool.query<UserRow>('SELECT * FROM users WHERE id = $1 LIMIT 1', [id]);
      return result.rows[0] ? mapUser(result.rows[0]) : null;
    },

    async list(role?: UserRole): Promise<User[]> {
      const result = role
        ? await pool.query<UserRow>('SELECT * FROM users WHERE role = $1 ORDER BY created_at ASC', [
            role,
          ])
        : await pool.query<UserRow>('SELECT * FROM users ORDER BY created_at ASC');
      return result.rows.map(mapUser);
    },

    async updateRole(id: string, role: UserRole): Promise<User | null> {
      const result = await pool.query<UserRow>(
        'UPDATE users SET role = $2 WHERE id = $1 RETURNING *',
        [id, role],
      );
      return result.rows[0] ? mapUser(result.rows[0]) : null;
    },
  };

  const tickets: TicketRepository = {
    async create(input: CreateTicketInput): Promise<Ticket> {
      const result = await pool.query<TicketRow>(
        `INSERT INTO tickets (title, description, category, priority, requester_id, sla_due_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [
          input.title.trim(),
          input.description.trim(),
          input.category,
          input.priority,
          input.requesterId,
          input.slaDueAt,
        ],
      );
      return mapTicket(result.rows[0]!);
    },

    async findById(id: string): Promise<Ticket | null> {
      const result = await pool.query<TicketRow>('SELECT * FROM tickets WHERE id = $1 LIMIT 1', [
        id,
      ]);
      return result.rows[0] ? mapTicket(result.rows[0]) : null;
    },

    async list(filters: TicketListFilters) {
      const conditions: string[] = [];
      const values: unknown[] = [];

      const pushParam = (value: unknown) => {
        values.push(value);
        return `$${values.length}`;
      };

      if (filters.requesterId) {
        conditions.push(`requester_id = ${pushParam(filters.requesterId)}`);
      }
      if (filters.assigneeId) {
        conditions.push(`assignee_id = ${pushParam(filters.assigneeId)}`);
      }
      if (filters.status) {
        conditions.push(`status = ${pushParam(filters.status)}`);
      }
      if (filters.priority) {
        conditions.push(`priority = ${pushParam(filters.priority)}`);
      }
      if (filters.category) {
        conditions.push(`category = ${pushParam(filters.category)}`);
      }
      if (filters.search?.trim()) {
        const pattern = `%${filters.search.trim()}%`;
        const placeholder = pushParam(pattern);
        conditions.push(
          `(code ILIKE ${placeholder} OR title ILIKE ${placeholder} OR description ILIKE ${placeholder})`,
        );
      }

      const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

      const countRes = await pool.query<{ total: string }>(
        `SELECT COUNT(*)::TEXT AS total FROM tickets ${whereClause}`,
        values,
      );
      const total = Number(countRes.rows[0]?.total ?? 0);

      const offset = (filters.page - 1) * filters.limit;
      const limitPlaceholder = pushParam(filters.limit);
      const offsetPlaceholder = pushParam(offset);

      const dataRes = await pool.query<TicketRow>(
        `SELECT * FROM tickets
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT ${limitPlaceholder} OFFSET ${offsetPlaceholder}`,
        values,
      );

      return {
        items: dataRes.rows.map(mapTicket),
        total,
        page: filters.page,
        limit: filters.limit,
        totalPages: Math.max(1, Math.ceil(total / filters.limit)),
      };
    },

    async listAll(): Promise<Ticket[]> {
      const result = await pool.query<TicketRow>('SELECT * FROM tickets ORDER BY created_at DESC');
      return result.rows.map(mapTicket);
    },

    async update(id: string, input: UpdateTicketInput): Promise<Ticket | null> {
      const sets: string[] = [];
      const values: unknown[] = [id];

      const addSet = (column: string, value: unknown) => {
        values.push(value);
        sets.push(`${column} = $${values.length}`);
      };

      if (input.title !== undefined) addSet('title', input.title.trim());
      if (input.description !== undefined) addSet('description', input.description.trim());
      if (input.category !== undefined) addSet('category', input.category);
      if (input.priority !== undefined) addSet('priority', input.priority);
      if (input.status !== undefined) addSet('status', input.status);
      if (input.assigneeId !== undefined) addSet('assignee_id', input.assigneeId);
      if (input.slaDueAt !== undefined) addSet('sla_due_at', input.slaDueAt);
      if (input.resolvedAt !== undefined) addSet('resolved_at', input.resolvedAt);

      if (sets.length === 0) {
        return tickets.findById(id);
      }

      const result = await pool.query<TicketRow>(
        `UPDATE tickets SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
        values,
      );
      return result.rows[0] ? mapTicket(result.rows[0]) : null;
    },

    async delete(id: string): Promise<boolean> {
      const result = await pool.query('DELETE FROM tickets WHERE id = $1', [id]);
      return (result.rowCount ?? 0) > 0;
    },
  };

  const comments: CommentRepository = {
    async create(input: CreateCommentInput): Promise<TicketComment> {
      const result = await pool.query<CommentRow>(
        `INSERT INTO ticket_comments (ticket_id, author_id, body, is_internal)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [input.ticketId, input.authorId, input.body.trim(), input.isInternal],
      );
      return mapComment(result.rows[0]!);
    },

    async listByTicketId(ticketId: string, includeInternal: boolean): Promise<TicketComment[]> {
      const query = includeInternal
        ? 'SELECT * FROM ticket_comments WHERE ticket_id = $1 ORDER BY created_at ASC'
        : 'SELECT * FROM ticket_comments WHERE ticket_id = $1 AND is_internal = FALSE ORDER BY created_at ASC';
      const result = await pool.query<CommentRow>(query, [ticketId]);
      return result.rows.map(mapComment);
    },
  };

  return {
    users,
    tickets,
    comments,
    async healthCheck() {
      try {
        await pool.query('SELECT 1');
        return { connected: true };
      } catch {
        return { connected: false };
      }
    },
  };
}

import type {
  PaginatedResult,
  Ticket,
  TicketCategory,
  TicketComment,
  TicketPriority,
  TicketStatus,
  User,
  UserRole,
} from '../domain/types.js';

export interface CreateUserInput {
  fullName: string;
  email: string;
  passwordHash: string;
  role?: UserRole;
}

export interface CreateTicketInput {
  title: string;
  description: string;
  category: TicketCategory;
  priority: TicketPriority;
  requesterId: string;
  slaDueAt: Date;
}

export interface UpdateTicketInput {
  title?: string;
  description?: string;
  category?: TicketCategory;
  priority?: TicketPriority;
  status?: TicketStatus;
  assigneeId?: string | null;
  slaDueAt?: Date;
  resolvedAt?: Date | null;
}

export interface TicketListFilters {
  requesterId?: string;
  assigneeId?: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  category?: TicketCategory;
  search?: string;
  page: number;
  limit: number;
}

export interface CreateCommentInput {
  ticketId: string;
  authorId: string;
  body: string;
  isInternal: boolean;
}

export interface UserRepository {
  create(input: CreateUserInput): Promise<User>;
  findByEmail(email: string): Promise<User | null>;
  findById(id: string): Promise<User | null>;
  list(role?: UserRole): Promise<User[]>;
  updateRole(id: string, role: UserRole): Promise<User | null>;
}

export interface TicketRepository {
  create(input: CreateTicketInput): Promise<Ticket>;
  findById(id: string): Promise<Ticket | null>;
  list(filters: TicketListFilters): Promise<PaginatedResult<Ticket>>;
  listAll(): Promise<Ticket[]>;
  update(id: string, input: UpdateTicketInput): Promise<Ticket | null>;
  delete(id: string): Promise<boolean>;
}

export interface CommentRepository {
  create(input: CreateCommentInput): Promise<TicketComment>;
  listByTicketId(ticketId: string, includeInternal: boolean): Promise<TicketComment[]>;
}

export interface Repositories {
  users: UserRepository;
  tickets: TicketRepository;
  comments: CommentRepository;
  healthCheck(): Promise<{ connected: boolean }>;
}

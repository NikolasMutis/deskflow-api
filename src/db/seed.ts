import bcrypt from 'bcryptjs';
import { loadConfig } from '../config/env.js';
import { calculateSlaDueAt } from '../domain/sla.js';
import { createPgPool } from './pool.js';
import { runMigrations } from './migrate.js';
import { createPostgresRepositories } from '../repositories/postgres/index.js';

async function seed() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required to run seed.');
  }

  const pool = createPgPool(config.databaseUrl);
  try {
    await runMigrations(pool);
    const repos = createPostgresRepositories(pool);

    const ensureUser = async (
      fullName: string,
      email: string,
      password: string,
      role: 'USER' | 'AGENT' | 'ADMIN',
    ) => {
      const existing = await repos.users.findByEmail(email);
      if (existing) return existing;
      const passwordHash = await bcrypt.hash(password, 10);
      return repos.users.create({ fullName, email, passwordHash, role });
    };

    const admin = await ensureUser('Nikolas Mutis (Admin)', 'admin@deskflow.dev', 'Admin123!', 'ADMIN');
    const agent = await ensureUser('Laura Gómez (Agent)', 'agent@deskflow.dev', 'Agent123!', 'AGENT');
    const requester = await ensureUser('Carlos Pérez', 'user@deskflow.dev', 'User123!', 'USER');

    const existingTickets = await repos.tickets.listAll();
    if (existingTickets.length === 0) {
      const t1 = await repos.tickets.create({
        title: 'Error 502 en portal de facturación interna',
        description: 'El servicio de facturación devuelve 502 desde el despliegue matutino.',
        category: 'SOFTWARE',
        priority: 'CRITICAL',
        requesterId: requester.id,
        slaDueAt: calculateSlaDueAt('CRITICAL'),
      });

      await repos.tickets.update(t1.id, {
        assigneeId: agent.id,
        status: 'IN_PROGRESS',
      });

      await repos.comments.create({
        ticketId: t1.id,
        authorId: agent.id,
        body: 'Revisando logs del contenedor API y pool de PostgreSQL.',
        isInternal: true,
      });

      await repos.comments.create({
        ticketId: t1.id,
        authorId: agent.id,
        body: 'Ya estamos atendiendo el incidente; te avisaremos en cuanto quede restablecido.',
        isInternal: false,
      });

      await repos.tickets.create({
        title: 'Solicitud de acceso VPN para prácticas remotas',
        description: 'Requiero perfil VPN para conectarme al ambiente de pruebas de staging.',
        category: 'ACCESS',
        priority: 'MEDIUM',
        requesterId: requester.id,
        slaDueAt: calculateSlaDueAt('MEDIUM'),
      });
    }

    console.log('Seed completed:', {
      admin: admin.email,
      agent: agent.email,
      requester: requester.email,
    });
  } finally {
    await pool.end();
  }
}

seed().catch((error) => {
  console.error('Seed failed:', error);
  process.exit(1);
});

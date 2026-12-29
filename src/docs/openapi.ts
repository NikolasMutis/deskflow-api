export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'DeskFlow API',
    version: '1.0.0',
    description:
      'REST API de Mesa de Ayuda y Gestión de Tickets con autenticación JWT, RBAC (USER / AGENT / ADMIN), cálculo automático de SLA, comentarios internos/públicos, métricas operativas y persistencia en PostgreSQL.',
  },
  servers: [
    {
      url: '/',
      description: 'Current server',
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string' },
              message: { type: 'string' },
              requestId: { type: 'string' },
            },
          },
        },
      },
      RegisterInput: {
        type: 'object',
        required: ['fullName', 'email', 'password'],
        properties: {
          fullName: { type: 'string', example: 'Nikolas Mutis' },
          email: { type: 'string', format: 'email', example: 'nikolas@deskflow.dev' },
          password: { type: 'string', minLength: 8, example: 'Password123!' },
        },
      },
      LoginInput: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'admin@deskflow.dev' },
          password: { type: 'string', example: 'Admin123!' },
        },
      },
      CreateTicketInput: {
        type: 'object',
        required: ['title', 'description', 'category', 'priority'],
        properties: {
          title: { type: 'string', minLength: 5, example: 'VPN desconectada en contabilidad' },
          description: {
            type: 'string',
            minLength: 10,
            example: 'No es posible conectar al servidor ERP desde las 09:00.',
          },
          category: {
            type: 'string',
            enum: ['HARDWARE', 'SOFTWARE', 'NETWORK', 'ACCESS', 'OTHER'],
          },
          priority: {
            type: 'string',
            enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
          },
        },
      },
      UpdateTicketInput: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          description: { type: 'string' },
          category: {
            type: 'string',
            enum: ['HARDWARE', 'SOFTWARE', 'NETWORK', 'ACCESS', 'OTHER'],
          },
          priority: {
            type: 'string',
            enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
          },
          status: {
            type: 'string',
            enum: ['OPEN', 'IN_PROGRESS', 'WAITING_USER', 'RESOLVED', 'CLOSED'],
          },
          assigneeId: { type: 'string', format: 'uuid', nullable: true },
        },
      },
      CreateCommentInput: {
        type: 'object',
        required: ['body'],
        properties: {
          body: { type: 'string', example: 'Estamos revisando la regla de firewall.' },
          isInternal: { type: 'boolean', default: false },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['System'],
        summary: 'Health check de la API y estado de almacenamiento',
        responses: {
          200: { description: 'Servicio saludable' },
          503: { description: 'Base de datos desconectada' },
        },
      },
    },
    '/api/v1/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Registrar nuevo usuario (rol inicial USER)',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/RegisterInput' } },
          },
        },
        responses: {
          201: { description: 'Usuario registrado con token JWT' },
          409: { description: 'Correo ya registrado' },
        },
      },
    },
    '/api/v1/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Iniciar sesión y obtener JWT',
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/LoginInput' } },
          },
        },
        responses: {
          200: { description: 'Autenticación exitosa' },
          401: { description: 'Credenciales inválidas' },
        },
      },
    },
    '/api/v1/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Obtener perfil del usuario autenticado',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Perfil actual' },
          401: { description: 'No autenticado' },
        },
      },
    },
    '/api/v1/users': {
      get: {
        tags: ['Users'],
        summary: 'Listar usuarios o filtrar por rol (AGENT / ADMIN)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'role',
            in: 'query',
            schema: { type: 'string', enum: ['USER', 'AGENT', 'ADMIN'] },
          },
        ],
        responses: {
          200: { description: 'Lista de usuarios' },
          403: { description: 'Permisos insuficientes' },
        },
      },
    },
    '/api/v1/users/{id}/role': {
      patch: {
        tags: ['Users'],
        summary: 'Actualizar rol de un usuario (ADMIN)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Rol actualizado' },
          403: { description: 'Solo ADMIN' },
        },
      },
    },
    '/api/v1/tickets': {
      get: {
        tags: ['Tickets'],
        summary: 'Listar tickets paginados y filtrados (RBAC aplicado)',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'status', in: 'query', schema: { type: 'string' } },
          { name: 'priority', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          200: { description: 'Lista paginada de tickets con estado SLA' },
        },
      },
      post: {
        tags: ['Tickets'],
        summary: 'Crear un nuevo ticket con cálculo automático de SLA',
        security: [{ bearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/CreateTicketInput' } },
          },
        },
        responses: {
          201: { description: 'Ticket creado' },
        },
      },
    },
    '/api/v1/tickets/{id}': {
      get: {
        tags: ['Tickets'],
        summary: 'Consultar detalle de un ticket',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Detalle del ticket' },
          403: { description: 'Acceso denegado' },
          404: { description: 'No encontrado' },
        },
      },
      patch: {
        tags: ['Tickets'],
        summary: 'Actualizar ticket, asignar agente o cambiar estado',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/UpdateTicketInput' } },
          },
        },
        responses: {
          200: { description: 'Ticket actualizado' },
          422: { description: 'Transición de estado inválida' },
        },
      },
      delete: {
        tags: ['Tickets'],
        summary: 'Eliminar ticket (solo ADMIN)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          204: { description: 'Eliminado' },
          403: { description: 'Solo ADMIN' },
        },
      },
    },
    '/api/v1/tickets/{id}/comments': {
      get: {
        tags: ['Comments'],
        summary: 'Listar comentarios del ticket (notas internas ocultas a USER)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Lista de comentarios' },
        },
      },
      post: {
        tags: ['Comments'],
        summary: 'Agregar comentario público o nota interna (AGENT / ADMIN)',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': { schema: { $ref: '#/components/schemas/CreateCommentInput' } },
          },
        },
        responses: {
          201: { description: 'Comentario creado' },
          403: { description: 'USER no puede crear notas internas' },
        },
      },
    },
    '/api/v1/metrics/overview': {
      get: {
        tags: ['Metrics'],
        summary: 'Métricas operativas y cumplimiento de SLA (AGENT / ADMIN)',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Resumen de métricas' },
          403: { description: 'Solo AGENT / ADMIN' },
        },
      },
    },
  },
} as const;

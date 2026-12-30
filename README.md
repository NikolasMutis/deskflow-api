# DeskFlow API — Mesa de Ayuda & Gestión de Tickets (Backend + DevOps)

[![CI Pipeline](https://github.com/NikolasMutis/deskflow-api/actions/workflows/ci.yml/badge.svg)](https://github.com/NikolasMutis/deskflow-api/actions/workflows/ci.yml)

**DeskFlow API** es un servicio REST **Backend** construido en **Node.js + TypeScript + Express + PostgreSQL**, diseñado con arquitectura en capas, control de acceso por roles (**RBAC**), motor de cálculo y seguimiento de **SLA**, documentación interactiva **OpenAPI / Swagger**, contenedorización **Docker multi-stage**, despliegue declarativo en **Render** ([`render.yaml`](./render.yaml)) y pipeline automatizado **CI con GitHub Actions**.

- **API en vivo (Render + PostgreSQL):** https://deskflow-api-z1x8.onrender.com/health
- **Swagger UI en vivo (OpenAPI 3.0):** https://deskflow-api-z1x8.onrender.com/docs
- **Frontend conectado ([`deskflow-web`](https://github.com/NikolasMutis/deskflow-web)):** https://deskflow-web-silk.vercel.app *(soporta **Modo Demo** instantáneo y **API Real** conectada a Render + PostgreSQL).*

---

## Arquitectura y principios de diseño

```text
HTTP Request (x-request-id + helmet + cors + rate-limit)
  └── Express Routers (/api/v1/auth, /users, /tickets, /metrics, /docs, /health)
        └── Validation (Zod) + Auth JWT + RBAC Middleware
              └── Domain Rules (SLA engine & valid ticket status transitions)
                    └── Repository Contracts (Dependency Inversion)
                          ├── PostgreSQL Adapter (pg Pool + SQL Migrations)
                          └── In-Memory Adapter (fast unit/API tests & demo mode)
```

### Decisiones técnicas destacadas

- **Arquitectura desacoplada (Repository Pattern):** la lógica HTTP y de dominio no depende directamente del driver de base de datos, permitiendo pruebas ultrarrápidas en memoria y pruebas de integración completas contra **PostgreSQL 16 real** en CI.
- **Autenticación y RBAC granular (`USER`, `AGENT`, `ADMIN`):**
  - `USER`: crea tickets, consulta y comenta únicamente sus propios tickets (no ve notas internas ni métricas).
  - `AGENT`: consulta todos los tickets con filtros y paginación, asigna casos, publica notas internas y consulta métricas de SLA.
  - `ADMIN`: gestión de roles de usuarios y eliminación de tickets.
- **Motor de SLA y máquina de estados:**
  - Plazos automáticos por prioridad: `CRITICAL` (4h), `HIGH` (8h), `MEDIUM` (24h), `LOW` (72h).
  - Evaluación en tiempo real del estado SLA: `ON_TRACK`, `AT_RISK` (último 25% de la ventana), `BREACHED` o `MET`.
  - Validación de transiciones válidas (por ejemplo, impide reabrir directamente un ticket `CLOSED` devolviendo `422`).
- **Base de datos PostgreSQL optimizada ([`001_initial_schema.sql`](./database/migrations/001_initial_schema.sql)):**
  - Claves primarias `UUID`, marcas de tiempo `TIMESTAMPTZ`, restricciones `CHECK`, índice único case-insensitive para correos, índice parcial `idx_tickets_active_sla_due` para tickets activos y triggers `updated_at`.
  - Consultas 100% parametrizadas (`$1, $2...`) para prevenir inyección SQL y migraciones SQL transaccionales registradas en `schema_migrations`.
- **DevOps (Docker + GitHub Actions CI):**
  - [`Dockerfile`](./Dockerfile) **multi-stage** sobre `node:22-alpine`, ejecución con **usuario no-root (`deskflow`)** y `HEALTHCHECK` integrado sobre `/health`.
  - [`docker-compose.yml`](./docker-compose.yml) orquesta **PostgreSQL 16 + API** con `healthcheck`, volumen persistente y ejecución automática de migraciones al iniciar.
  - [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) ejecuta en cada `push` y `Pull Request`:
    1. `typecheck` (TypeScript estricto) + `lint` (ESLint) + pruebas unitarias/API + `build`.
    2. Contenedor real de **PostgreSQL 16** -> migraciones SQL -> pruebas de integración en base de datos real.
    3. Validación de `docker-compose.yml` y compilación de la imagen Docker multi-stage.

---

## Endpoints principales

Documentación interactiva disponible en **`GET /docs`** (Swagger UI) y especificación JSON en **`GET /docs.json`**.

| Método | Ruta | Acceso | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Público | Estado del servicio, driver de almacenamiento y conexión BD |
| `GET` | `/docs` | Público | Documentación interactiva Swagger / OpenAPI 3.0 |
| `POST` | `/api/v1/auth/register` | Público | Registro de usuario y emisión de JWT |
| `POST` | `/api/v1/auth/login` | Público | Inicio de sesión y emisión de JWT |
| `GET` | `/api/v1/auth/me` | Autenticado | Perfil del usuario autenticado |
| `GET` | `/api/v1/users` | `AGENT`, `ADMIN` | Listado de usuarios filtrable por rol |
| `PATCH` | `/api/v1/users/:id/role` | `ADMIN` | Cambio de rol (`USER` / `AGENT` / `ADMIN`) |
| `POST` | `/api/v1/tickets` | Autenticado | Crear ticket con código `DF-XXXX` y cálculo automático de SLA |
| `GET` | `/api/v1/tickets` | Autenticado | Listado paginado con filtros (`status`, `priority`, `category`, `search`) |
| `GET` | `/api/v1/tickets/:id` | Propietario / Staff | Detalle de ticket + estado de SLA |
| `PATCH` | `/api/v1/tickets/:id` | Propietario / Staff | Actualizar ticket, asignar agente y avanzar estado |
| `DELETE` | `/api/v1/tickets/:id` | `ADMIN` | Eliminar ticket |
| `GET` | `/api/v1/tickets/:id/comments` | Propietario / Staff | Listar comentarios (oculta notas internas a `USER`) |
| `POST` | `/api/v1/tickets/:id/comments` | Propietario / Staff | Agregar respuesta pública o nota interna (`AGENT`/`ADMIN`) |
| `GET` | `/api/v1/metrics/overview` | `AGENT`, `ADMIN` | Totales por estado/prioridad, tasa de cumplimiento SLA y tiempo promedio de resolución |

---

## Ejecución local

### Opción 1: Con Docker Compose (PostgreSQL 16 + API en 1 comando)

```bash
git clone https://github.com/NikolasMutis/deskflow-api.git
cd deskflow-api
docker compose up --build
```

La API quedará disponible en `http://localhost:3000` y Swagger UI en `http://localhost:3000/docs`.

### Opción 2: Sin Docker (modo rápido en memoria para probar y desarrollar)

```bash
git clone https://github.com/NikolasMutis/deskflow-api.git
cd deskflow-api
npm install
```

En PowerShell:
```powershell
$env:STORAGE_DRIVER="memory"
npm run dev
```

En Bash:
```bash
STORAGE_DRIVER=memory npm run dev
```

### Opción 3: Con PostgreSQL local

```bash
cp .env.example .env
# Configura DATABASE_URL y JWT_SECRET en .env
npm run db:migrate
npm run db:seed
npm run dev
```

---

## Comandos de verificación

```bash
npm run typecheck   # Validación estricta de tipos TypeScript
npm run lint        # Análisis estático con ESLint
npm test            # Pruebas unitarias y de API (Vitest + Supertest)
npm run build       # Compilación a dist/
```

---

## Autor

Desarrollado por **Nikolas Mutis** ([@NikolasMutis](https://github.com/NikolasMutis)) — Estudiante de Ingeniería de Sistemas.

## Licencia

MIT — ver [`LICENSE`](./LICENSE).

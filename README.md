# events-api

> REST API for the schedules of artistic groups: the production builds each Event (rehearsals, recordings, multi-day trips) and every member sees their own schedule. It replaced, before reaching production, an earlier design for event websites with guests (RSVP, gift registry), which stays in [`fawedding-api`](https://github.com/penteado40/fawedding-api).

[![CI](https://github.com/penteado40/events-api/actions/workflows/ci.yml/badge.svg)](https://github.com/penteado40/events-api/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat&logo=typescript&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?style=flat&logo=nestjs&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?style=flat&logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?style=flat&logo=postgresql&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-000000?style=flat&logo=vercel&logoColor=white)

## Overview

Each **Group** (e.g. a vocal group) is a tenant. An **Event** is any commitment of the Group, with only where and when; everything else is an **Event item** made of free **Fields** (text, people or photos), shown to each person according to its **Audience**. Owners run the Group, Event managers help with a single Event, Event guests join one Event without being in the Group, and a Super admin manages the platform. The pivot is being charted in Jira ([PROJ-51](https://flpenteado.atlassian.net/browse/PROJ-51)); the code of the earlier design is being removed, and today only `identity` is left. The full vocabulary lives in the domain glossary, [`CONTEXT.md`](CONTEXT.md).

The project is also a showcase of **Clean Architecture with pragmatic DDD on NestJS**, where the dependency rule is enforced by the linter rather than by discipline.

> The domain docs ([`CONTEXT.md`](CONTEXT.md), [ADRs](docs/adr), [`docs/arquitetura.md`](docs/arquitetura.md)) are written in Portuguese.

## Status

V1 is under construction. Working today:

- Sign-in through Clerk (ADR-0020): the API takes the Clerk session token as `Authorization: Bearer` and links it to the invited User by email on the first request; `GET /api/v1/me` returns that User. There is no own login, password or JWT
- The `identity` module, the reference implementation of the architecture
- Stable error contract, security headers, OpenAPI + Scalar docs
- Unit and integration tests, CI with migration drift check and secret scanning

Roadmap and tasks: Jira epic [PROJ-51](https://flpenteado.atlassian.net/browse/PROJ-51). The V1 PRD is [issue #1](https://github.com/penteado40/events-api/issues/1).

## Architecture

One NestJS module per bounded context: `identity` (Users, sign-in) today, with `groups`, `events` and `emails` coming with the pivot ([`docs/arquitetura.md`](docs/arquitetura.md)), plus `shared` for the common base. Each module has the same four layers, and **dependencies only point inward**:

```mermaid
flowchart LR
  P["presentation<br/>controllers, Zod DTOs, presenters"] --> A
  I["infrastructure<br/>Prisma, Clerk, Resend..."] --> A
  A["application<br/>use cases, ports"] --> D["domain<br/>entities, value objects, repository ports"]
  M["*.module.ts<br/>composition root"] -.->|wires| P & I & A
```

- `domain` and `application` are plain TypeScript: no NestJS, Prisma or Zod. Ports are `abstract class`es that double as injection tokens; the module file binds each port to its adapter.
- Modules talk to each other only through their `index.ts`.
- ESLint enforces all of it (`eslint-plugin-boundaries` + `no-restricted-imports`), in the editor and in CI, and a test checks the rules themselves still fire.

How every authenticated request flows through the layers:

```mermaid
sequenceDiagram
  participant C as Client
  participant G as CredentialsGuard
  participant UC as AuthenticateUseCase
  participant V as AuthVerifier (Clerk)
  participant R as UserRepository (Prisma)
  C->>G: GET /api/v1/me, Authorization: Bearer <Clerk token>
  G->>UC: execute({ token })
  UC->>V: verify(token)
  alt token refused
    UC-->>G: throw AppError('UNAUTHENTICATED')
    G-->>C: 401 { error: { code, message } }
  else verified { externalId, email }
    UC->>R: findByClerkId(externalId), else findByEmail(email)
    Note over UC,R: first sign-in links the Clerk user to the invited User
    UC-->>G: User
    G-->>C: the route runs as that User
  end
```

The full explanation, with examples from this codebase: [`docs/arquitetura.md`](docs/arquitetura.md).

## Key technical decisions

Each one is recorded as an ADR in [`docs/adr/`](docs/adr).

- **NestJS, with Zod as the single source of validation and OpenAPI** ([ADR-0009](docs/adr/0009-nestjs.md)). `nestjs-zod` DTOs validate requests and generate the docs, so the two never drift apart.
- **Stable error codes** ([ADR-0008](docs/adr/0008-contrato-da-api.md)). The domain throws `AppError` with a code only; one global filter maps it to an HTTP status and a Portuguese message, so clients choose their text by code.
- **Vercel Functions + Upstash Redis** ([ADR-0007](docs/adr/0007-vercel-functions-e-upstash.md)). Serverless instead of an always-on server; rate-limit counters live in Redis because each instance has its own memory.
- **In-process domain events, published after commit** ([ADR-0010](docs/adr/0010-domain-events-em-processo.md)). Contexts react to facts (an Event item changed, then people get notified) without an outbox; delivery is best effort.
- **Pivot to Group schedules with free-form Event items** ([ADR-0016](docs/adr/0016-pivo-para-programacao-de-groups.md)). Fields instead of structured Flight/Ticket/Car types, and times always in the local time of the place, never converted.
- **Equal Owners, managed only by the Super admin** ([ADR-0017](docs/adr/0017-owners-iguais-sem-primary-owner.md)), and a **passwordless Guest access link** for people outside the Group ([ADR-0018](docs/adr/0018-guest-access-link.md)).

## API

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/me` | Clerk session | The authenticated User |
| `POST` | `/api/v1/users` | Super admin | Creates a Pending user; returns the Activation token (valid 7 days) |
| `POST` | `/api/v1/users/:id/activation-link` | Super admin | New Activation token for a Pending user; the previous one stops working |

Every route requires the Clerk session token by default (a global guard; public routes opt out explicitly). An email of no User answers `401 USER_NOT_INVITED`: there is no open sign-up. The full, always-current reference is generated from the code: Scalar at `/api/v1/docs` and the OpenAPI document at `/api/v1/openapi`, both enabled with `DOCS_ENABLED=true` (off in production). Every route shows a summary, the error codes it can answer and a request body that works against the local seed; `test/integration/docs.spec.ts` fails the build when a route skips any of them.

Responses use `{ data }` on success and a stable error envelope otherwise:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Dados inválidos.", "details": [{ "path": "email", "message": "Invalid email address" }] } }
```

## Tech stack

Node 22 · TypeScript (ESM, `strict`) · NestJS 11 · Zod (`nestjs-zod`) + `@nestjs/swagger` + Scalar · Clerk (`@clerk/backend`) · Prisma 7 with `@prisma/adapter-pg` · PostgreSQL (Neon in production) · Vitest + supertest · ESLint + Prettier · GitHub Actions · Vercel Functions · Upstash Redis. Coming with V1: Resend + React Email, Cloudinary.

## Getting started

**Prerequisites:** Node 22 (`.nvmrc`) and a local PostgreSQL 16 or newer (CI and production run 17) with a role that can create databases (Prisma's `migrate dev` needs a shadow database):

```sql
CREATE USER events_api WITH PASSWORD 'events_api123' CREATEDB;
CREATE DATABASE events_api_db OWNER events_api;
CREATE DATABASE events_api_test OWNER events_api;
```

```bash
nvm use
cp .env.example .env
npm install                  # also runs prisma generate
npx prisma migrate deploy
npx prisma db seed           # local Super admin: admin@local.test
npm run dev                  # http://localhost:3000/api/v1
```

To sign in as the seeded Super admin, invite `admin@local.test` from the dashboard of the Clerk development instance (see [`docs/infra.md`](docs/infra.md#super-admin)); the first request with its session token links the two.

With `DOCS_ENABLED=true`, open `http://localhost:3000/api/v1/docs`. With `CLERK_PUBLISHABLE_KEY` set (the development instance), click **Entrar com Clerk** at the top and sign in: every request then carries your Clerk session token, renewed by Clerk JS, and **Sair** ends the session. Without a session the reference still reads and the public routes still answer. A token pasted in the Authorize button always wins over Clerk's, to try another User or an invalid token; without `CLERK_PUBLISHABLE_KEY`, pasting it is the only way in.

### Environment variables

| Variable | Description |
|---|---|
| `NODE_ENV` | `development`, `test` or `production`. Production hides internal error messages and closes CORS. |
| `PORT` | Local port (default `3000`) |
| `DATABASE_URL` | PostgreSQL connection (the pooled URL on Neon) |
| `DATABASE_URL_PROD` | Optional, local only; the direct production URL, used only by Prisma commands run with `DB_TARGET=prod` ([`docs/infra.md`](docs/infra.md#migrations)) |
| `DATABASE_URL_TEST` | Database for the integration tests; it is truncated before each test file |
| `SHADOW_DATABASE_URL` | Optional; only for the migration drift check |
| `CLERK_SECRET_KEY` | Verifies the Clerk session tokens; required in production (the tests use a fake) |
| `CLERK_JWT_KEY` | Optional; Clerk's PEM public key, for networkless verification |
| `CLERK_AUTHORIZED_PARTIES` | Optional; exact origins accepted in the token's `azp` (a token without `azp` is then refused) |
| `DOCS_ENABLED` | `true` registers the docs and the OpenAPI document |
| `CLERK_PUBLISHABLE_KEY` | Optional; `pk_test_...` of the development instance, turns on the Clerk login of the docs |
| `ACTIVATION_LINK_TTL_DAYS` | Optional; Activation link (Clerk invitation) lifetime in whole days (default `7`) |
| `ACTIVATION_REDIRECT_URL` | Where an accepted Activation link lands: the events-expo deep link; required in production |

## Development

| Script | What it does |
|---|---|
| `npm run dev` | Compiles in watch mode and restarts the server |
| `npm run typecheck` | `tsc --noEmit` over everything, including tests, scripts and the Vercel entry |
| `npm run lint` | ESLint (with the architecture rules) + Prettier check |
| `npm run test:unit` | Unit tests and the architecture lint tests, no database |
| `npm run test:integration` | HTTP tests against the real Postgres in `DATABASE_URL_TEST` |
| `npm run prisma:migrate` | Creates a migration from `prisma/schema.prisma` |
| `npm run create-super-admin -- --email=... --name=... --phone=+55...` | Creates or promotes the Super admin (idempotent); they enter Clerk through an invitation to the same email |

**Tests.** Use cases are unit-tested with in-memory fakes of their ports (no database). Integration tests boot the real app with `@nestjs/testing` and hit it through supertest against PostgreSQL, running migrations once and truncating every table before each file.

**CI** runs three parallel jobs on every PR and on pushes to `main`: `checks` (typecheck, lint, `prisma validate`, unit tests, build), `integration` (Postgres 17 service, migrations, schema-vs-migrations drift check, integration tests) and `gitleaks` (secret scanning over the full history). Dependabot groups minor and patch updates.

**Adding a feature.** Follow the `identity` module. The repo ships a Claude Code skill, [`new-use-case`](.claude/skills/new-use-case/SKILL.md), that walks through a use case from domain to endpoint, test first.

### Project structure

```
src/
  modules/identity/     # reference module: domain, application, infrastructure, presentation
  shared/               # AppError, Email, PrismaService, config, error filter, @Public, @CurrentUser
  app.module.ts         # root module
  main.ts               # local entry
api/index.ts            # Vercel Functions entry (same AppModule)
prisma/                 # schema, migrations, seed
scripts/                # create-super-admin
test/integration/       # HTTP tests against Postgres
test/architecture/      # tests for the architecture lint rules
docs/                   # architecture guide, ADRs
```

## Deployment

Pushes to `main` deploy to production on Vercel Functions (Node.js runtime, `iad1`); every other branch and PR gets a preview deployment, sharing a separate database branch (`dev`) and with the docs enabled. `api/index.ts` runs the same `AppModule` as `src/main.ts`, creating the app once per instance and reusing it across invocations.

Environments, services (Neon, Upstash, Resend, Cloudinary), how to run migrations and known limitations: [`docs/infra.md`](docs/infra.md) (in Portuguese).

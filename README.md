# Inkmind Server

NestJS + PostgreSQL API for the Inkmind studio CRM. Agents and contributors: start with [CLAUDE.md](CLAUDE.md), then [docs/architecture.md](docs/architecture.md) and [docs/migration-plan.md](docs/migration-plan.md).

```bash
pnpm install
cp .env.example .env      # then set ENCRYPTION_KEY (openssl rand -base64 32) and the two JWT secrets
pnpm db:up                # Postgres, Redis, S3 (RustFS)
pnpm db:migrate           # apply migrations
pnpm start:dev            # http://localhost:3000/docs
```

The API contract is [openapi.json](openapi.json), generated from the code.

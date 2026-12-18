# Development setup

Install Node 22 or 24 LTS, pnpm 12.29.0 and Docker Desktop. From the repository root run `pnpm install`. Copy the root `.env.example` to `.env` and every app/service `.env.example` into its own `.env` before starting Docker.

```powershell
Copy-Item .env.example .env
Get-ChildItem apps,services -Recurse -Filter .env.example | ForEach-Object {
  Copy-Item $_.FullName (Join-Path $_.DirectoryName .env)
}
```

```sh
docker compose up -d
pnpm db:validate
pnpm db:migrate
pnpm -r --filter './services/*' db:generate
pnpm proto:lint
pnpm proto:generate
pnpm api:generate
pnpm typecheck
pnpm build
```

Example database passwords are for local development only. The Postgres initializer creates roles and databases on the first initialization of its volume. Existing volumes require manual migration of provisioning. Wait for the PostgreSQL healthcheck before applying migrations.

The seven database names end in `_db`. If a previous architecture's databases exist, follow the [non-destructive migration plan](database-migration.md) before switching connection strings.

Run `pnpm --filter @circleup/core dev` and `pnpm --filter @circleup/gateway dev` in separate terminals. Visit `http://localhost:3000/api/v1/health` and `http://localhost:3000/api/v1/health/core`; the second should return the Core service name and serving status 1. Each service can start independently using `pnpm --filter @circleup/<service> dev`. Start clients similarly using web, admin or mobile. Expo exports Android with `pnpm --filter @circleup/mobile build`; a physical device needs the host LAN address.

Check `docker compose ps`; PostgreSQL and Redis expose ports only on the local host. Service processes bind their gRPC port for development and use the listed internal addresses.

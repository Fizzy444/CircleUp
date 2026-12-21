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
pnpm --filter @circleup/generated build
pnpm typecheck
pnpm build
```

Example database passwords are for local development only. The Postgres initializer creates roles and databases on the first initialization of its volume. Existing volumes require manual migration of provisioning. Wait for the PostgreSQL healthcheck before applying migrations.

The seven database names end in `_db`. If a previous architecture's databases exist, follow the [non-destructive migration plan](database-migration.md) before switching connection strings.

Run `pnpm --filter @circleup/core dev` and `pnpm --filter @circleup/gateway dev` in separate terminals. Visit `http://localhost:3000/api/v1/health` and `http://localhost:3000/api/v1/health/core`; the second should return the Core service name and serving status 1. Each service can start independently using `pnpm --filter @circleup/<service> dev`. Start clients similarly using web, admin or mobile. Expo exports Android with `pnpm --filter @circleup/mobile build`; a physical device needs the host LAN address.

For registration, apply Core's migrations and run Core and Gateway. The web form lives at `http://localhost:3001/sign-up` and the mobile starter opens directly to registration. Copy the updated environment templates to configure the registration region. The example UUID is a local development placeholder. The web client uses `NEXT_PUBLIC_GRPC_URL`. Set `GATEWAY_ALLOWED_ORIGINS` to permitted web origins. On Android emulators use `http://10.0.2.2:3000` for `EXPO_PUBLIC_GRPC_URL`; physical devices use the host LAN address. A successful registration creates a pending account. Verify email and sign-in in their subsequent feature branches.

Check `docker compose ps`; PostgreSQL and Redis expose ports only on the local host. Service processes bind their gRPC port for development and use the listed internal addresses.

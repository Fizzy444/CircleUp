# Running CircleUp locally

This guide starts the web application, API Gateway, Core API and Notifications service from the repository root. It also covers the admin portal, Expo mobile app and the remaining backend services.

## 1. Prerequisites

- Node.js 22 or 24 LTS
- pnpm 12.29.0 (the version specified in `package.json`)
- Docker Desktop with Docker Compose running
- Expo Go or a compatible development build if testing on a mobile device

Open PowerShell in the CircleUp repository. Check the branch first with `git status -sb`. For the latest shared code, use an up-to-date `develop` checkout. For work on a feature branch, integrate the required backend changes before starting. Keep any uncommitted work safe when switching or updating branches.

```powershell
node --version
pnpm --version
docker compose version
pnpm install --frozen-lockfile
```

## 2. Configure the environment

Copy the example files once. The following commands preserve existing `.env` files.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
Get-ChildItem apps,services -Recurse -Filter .env.example -File | ForEach-Object {
  $destination = Join-Path $_.DirectoryName '.env'
  if (-not (Test-Path $destination)) { Copy-Item $_.FullName $destination }
}
```

Generate a local signing secret using `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Set the same value in `services/core/.env` and `apps/gateway/.env`, together with matching issuer and audience values. Add the fields to the Gateway environment if the template omits them.

```dotenv
JWT_SECRET=<your-generated-secret>
JWT_ISSUER=circleup-core
JWT_AUDIENCE=circleup-api
```

The default service addresses and database connection strings work for the local Docker Compose setup. In `apps/gateway/.env`, keep `GATEWAY_ALLOWED_ORIGINS=http://localhost:3001,http://localhost:3002` and `AUTH_COOKIE_SECURE=false` for local HTTP. In `apps/web/.env`, use `NEXT_PUBLIC_GRPC_URL=http://localhost:3000` and the configured registration region UUID.

### Local email verification and password reset

Registration creates a pending account. Email verification and password reset need a working SMTP server. For local development, run Mailpit in another terminal if you have no configured SMTP provider.

```powershell
docker run --rm --name circleup-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

Set these values in `services/notifications/.env`.

```dotenv
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_REQUIRE_TLS=false
SMTP_FROM=no-reply@circleup.local
SMTP_USER=
SMTP_PASSWORD=
```

Set the link destinations in `services/core/.env`.

```dotenv
EMAIL_VERIFICATION_URL=http://localhost:3001/verify-email
PASSWORD_RESET_URL=http://localhost:3001/reset-password
```

Open the test inbox at [http://localhost:8025](http://localhost:8025). Local development credentials and secrets belong in `.env` files only.

## 3. Start infrastructure and prepare the database

```powershell
docker compose up -d
docker compose ps
```

Wait for PostgreSQL to report healthy. Redis must also be running. The first initialization creates seven service databases and their roles. Run these commands from the repository root.

```powershell
pnpm db:validate
pnpm db:migrate
pnpm -r --filter './services/*' db:generate
pnpm -r --filter './packages/*' build
```

Generated Protobuf clients are committed. If you change a `.proto` file, also run `pnpm proto:lint`, `pnpm proto:generate` and `pnpm --filter @circleup/generated build` before starting dependent applications.

For an existing database volume with an older database layout, follow [the migration guide](docs/database-migration.md).

## 4. Start the web application

Use four separate terminals, all opened at the repository root. Start Core and Notifications first, then Gateway and Web.

| Terminal | Command | Local endpoint |
|---|---|---|
| Core | `pnpm --filter @circleup/core dev` | `localhost:50051` |
| Notifications | `pnpm --filter @circleup/notifications dev` | `localhost:50053` |
| Gateway | `pnpm --filter @circleup/gateway dev` | `http://localhost:3000` |
| Web | `pnpm --filter @circleup/web dev` | [http://localhost:3001](http://localhost:3001) |

Check Gateway and Core health from PowerShell.

```powershell
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/health/core
```

The first should return `status: ok`. The second should identify Core and return serving status `1`.

### Test the account flow

1. Navigate to [Sign up](http://localhost:3001/sign-up) and register a new adult account with a password of at least 6 characters.
2. Open the verification email from the SMTP inbox and follow the link.
3. Select Verify email and then sign in at [http://localhost:3001/login](http://localhost:3001/login).
4. On the frontend integration branch, open My account to view and edit the profile, change notification preferences, and sign out. Forgot password is available from the login page.

## 5. Start other applications and services as needed

Open a separate terminal for each process you need. The admin portal and mobile app share the Gateway.

| Component | Command | Endpoint or port |
|---|---|---|
| Admin portal | `pnpm --filter @circleup/admin dev` | [http://localhost:3002](http://localhost:3002) |
| Mobile | `pnpm --filter @circleup/mobile dev` | Expo Metro `8081` |
| Location | `pnpm --filter @circleup/location dev` | gRPC `50054` |
| Calls | `pnpm --filter @circleup/calls dev` | gRPC `50055` |
| Expenses | `pnpm --filter @circleup/expenses dev` | gRPC `50056` |
| Media | `pnpm --filter @circleup/media dev` | gRPC `50057` |
| Events | `pnpm --filter @circleup/events dev` | gRPC `50058` |

The Gateway's native gRPC port is `50050`. PostgreSQL and Redis use `5432` and `6379` respectively. Feature availability depends on which implementation and Gateway routes are present on the checked-out branch. Calls and media may additionally require LiveKit and object-storage configuration.

For an Android emulator, change `EXPO_PUBLIC_GRPC_URL` in `apps/mobile/.env` to `http://10.0.2.2:3000`. For a physical device, use your computer's LAN IP address in that variable. When opening verification or reset links on a physical device, ensure the configured URLs are also reachable from that device. Restart Expo after editing environment variables.

## 6. Development checks

```powershell
pnpm --filter @circleup/core test
pnpm --filter @circleup/gateway test
pnpm --filter @circleup/web typecheck
pnpm --filter @circleup/mobile typecheck
```

Run `pnpm --filter @circleup/web build` to check the production web build and `pnpm --filter @circleup/mobile build` to export the Android bundle. Use `pnpm typecheck` and `pnpm build` when checking the entire monorepo.

## 7. Troubleshooting and shutdown

| Symptom | Check |
|---|---|
| Module or generated client missing | Run the install, Prisma generation and shared package builds in steps 1 and 3. |
| Core health fails | Check that Core is running on port 50051, its database is migrated and the Gateway points to it. |
| Browser returns unauthenticated on protected calls | Confirm matching Core/Gateway JWT configuration and the allowed browser origin. Sign in again after changing the secret. |
| Verification or reset email missing | Confirm SMTP configuration and Notifications health. Check the Mailpit inbox or the configured provider. |
| Mobile cannot reach the Gateway | Use the emulator or LAN address described above, then restart Metro. |
| An RPC returns `UNIMPLEMENTED` | Check the feature's backend and Gateway implementation on your branch. |

Stop application processes with `Ctrl+C`, then run `docker compose down` from the repository root. This preserves the development database and Redis volumes.

See [project documentation](README.md) and [development setup](docs/development-setup.md) for architecture details and team conventions.

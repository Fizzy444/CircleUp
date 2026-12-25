# CircleUp

CircleUp is a group collaboration and coordination platform for web and mobile. It brings together group membership, location sharing, calls, events, polls, photo albums, shared expenses and notifications, with a separate administration portal for account management and moderation.

The project uses a pnpm and Turborepo TypeScript monorepo with seven NestJS domain services, a native gRPC and gRPC-Web Gateway, Next.js applications and an Expo mobile client. PostgreSQL with PostGIS provides persistence, and Redis with BullMQ supports asynchronous domain events.

## Contents

- [Architecture](#architecture)
- [Repository structure](#repository-structure)
- [Local development](#local-development)
- [Start the applications](#start-the-applications)
- [Available features](#available-features)
- [Development checks](#development-checks)
- [Troubleshooting and shutdown](#troubleshooting-and-shutdown)
- [Documentation and team workflow](#documentation-and-team-workflow)

## Architecture

```mermaid
flowchart TD
    Web[Next.js Web] --> Gateway[API Gateway]
    Mobile[Expo Mobile] --> Gateway
    Admin[Next.js Admin] --> Gateway
    Gateway --> Core
    Gateway --> Notifications
    Gateway --> Location
    Gateway --> Calls
    Gateway --> Expenses
    Gateway --> Media
    Gateway --> Events
    Core --> CoreDB[(core_db)]
    Notifications --> NotificationsDB[(notifications_db)]
    Location --> LocationDB[(location_db)]
    Calls --> CallsDB[(calls_db)]
    Expenses --> ExpensesDB[(expenses_db)]
    Media --> MediaDB[(media_db)]
    Events --> EventsDB[(events_db)]
    Core -. Domain events .-> Redis[(Redis / BullMQ)]
    Redis -. Domain events .-> Notifications
```

The clients use versioned Protobuf contracts and communicate with the Gateway through gRPC-Web. The Gateway forwards native gRPC requests to the owning service. Each service owns its database and Prisma schema. Core provides identity, authentication, groups, rules and administrative capabilities. Browser sessions use HTTP-only cookies, while the mobile application stores tokens in Expo SecureStore.

## Repository structure

```text
apps/
  web/             Member web application (Next.js)
  admin/           Administration portal (Next.js)
  mobile/          Mobile application (Expo / React Native)
  gateway/         Native gRPC and gRPC-Web API Gateway
services/
  core/            Identity, authentication, groups, rules and administration
  notifications/   Email, preferences and notification event consumption
  location/        Location sharing and map pins
  calls/           Group calls and LiveKit integration
  expenses/        Expenses, balances and settlements
  media/           Albums, uploads, thumbnails and photo management
  events/          Events, RSVP and polls
packages/
  proto/           Versioned Protobuf definitions
  generated/       Generated native gRPC and gRPC-Web clients
  common/          Shared authentication, errors and types
  config/          Environment and service configuration
  event-bus/       Shared Redis / BullMQ event infrastructure
infra/             Local infrastructure and database initialization
docs/              Architecture, contracts, development and workflow guides
```

## Local development

### 1. Install prerequisites

- Node.js 22 or 24 LTS
- pnpm 12.29.0 (pinned in `package.json`)
- Docker Desktop with Docker Compose
- Expo Go or a compatible development build for mobile testing

Clone the repository and enter its directory.

```powershell
git clone https://github.com/team-colab-projects/CircleUp.git
cd CircleUp
git switch develop
pnpm install --frozen-lockfile
```

For an existing checkout, check `git status -sb` and ensure your feature branch includes the backend changes you need before installing. Run all commands below from the repository root, using PowerShell on Windows.

### 2. Configure environment variables

Copy the environment templates. Existing `.env` files are preserved.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
Get-ChildItem apps,services -Recurse -Filter .env.example -File | ForEach-Object {
  $destination = Join-Path $_.DirectoryName '.env'
  if (-not (Test-Path $destination)) { Copy-Item $_.FullName $destination }
}
```

Generate a signing secret for local development.

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Add the same generated secret, issuer and audience to `services/core/.env` and `apps/gateway/.env`. Add the fields if they are missing from the Gateway template.

```dotenv
JWT_SECRET=<your-generated-secret>
JWT_ISSUER=circleup-core
JWT_AUDIENCE=circleup-api
```

Use the example service addresses and database URLs for the local Compose stack. Configure the browser endpoints in `apps/gateway/.env`.

```dotenv
GATEWAY_ALLOWED_ORIGINS=http://localhost:3001,http://localhost:3002
AUTH_COOKIE_SECURE=false
```

In `apps/web/.env`, set `NEXT_PUBLIC_GRPC_URL=http://localhost:3000` and keep the configured `REGISTRATION_REGION_ID`. The example region UUID is a development placeholder.

### 3. Configure email verification

CircleUp requires email verification before a new account can sign in. Password reset also uses email. Use an existing SMTP provider or run a local Mailpit inbox in a separate terminal.

```powershell
docker run --rm --name circleup-mailpit -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit
```

For Mailpit, configure `services/notifications/.env` as follows.

```dotenv
SMTP_HOST=127.0.0.1
SMTP_PORT=1025
SMTP_SECURE=false
SMTP_REQUIRE_TLS=false
SMTP_FROM=no-reply@circleup.local
SMTP_USER=
SMTP_PASSWORD=
```

Set the web link destinations in `services/core/.env`.

```dotenv
EMAIL_VERIFICATION_URL=http://localhost:3001/verify-email
PASSWORD_RESET_URL=http://localhost:3001/reset-password
```

View local messages at [http://localhost:8025](http://localhost:8025). Keep development secrets and provider credentials in local `.env` files.

### 4. Start infrastructure and prepare the database

```powershell
docker compose up -d
docker compose ps
```

Wait until PostgreSQL and Floci are healthy and Redis and LiveKit are running. The PostgreSQL initializer creates seven service databases and their roles on the first startup. The Floci init hook (`infra/floci/init/ready.d/01-media-bucket.sh`) creates the `circleup-media` bucket with a one-day staging upload expiry rule and local browser CORS rules.

For media processing, install the Python worker dependencies using `python -m pip install -r services/media/worker/requirements.txt` and set `MEDIA_PYTHON=python` in `services/media/.env` on Windows. For existing local environment files, copy the storage settings from `services/media/.env.example` and verify the LiveKit settings in `services/calls/.env.example`. If you change the bucket name in the root `.env`, use the same value in `services/media/.env`.

```powershell
pnpm db:validate
pnpm db:migrate
pnpm -r --filter './services/*' db:generate
pnpm -r --filter './packages/*' build
```

Generated contract clients are committed. After changing a Protobuf definition, regenerate and rebuild them before starting dependent applications.

```powershell
pnpm proto:lint
pnpm proto:generate
pnpm --filter @circleup/generated build
```

For an existing PostgreSQL volume that uses the previous database layout, follow the [database migration guide](docs/database-migration.md).

## Start the applications

### Web application

Open four terminals in the repository root and start the services in the order shown.

| Terminal | Command | Endpoint |
|---|---|---|
| 1. Core | `pnpm --filter @circleup/core dev` | gRPC `localhost:50051` |
| 2. Notifications | `pnpm --filter @circleup/notifications dev` | gRPC `localhost:50053` |
| 3. Gateway | `pnpm --filter @circleup/gateway dev` | [http://localhost:3000](http://localhost:3000) |
| 4. Web | `pnpm --filter @circleup/web dev` | [http://localhost:3001](http://localhost:3001) |

Check Gateway and Core health from a separate terminal.

```powershell
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/health/core
```

The first returns `status: ok`. The second identifies Core with serving status `1`.

To test the authentication journey:

1. Open [Sign up](http://localhost:3001/sign-up) and register an adult account with a password of at least 6 characters.
2. Open the verification email in the configured SMTP inbox and follow the link.
3. Select Verify email, then open [Sign in](http://localhost:3001/login).
4. On the frontend integration branch, open My account to edit your profile, manage notification preferences or sign out. The login page also provides the password-reset flow.

### Admin portal and mobile app

Start either client in a new terminal while the Gateway and its required backend services are running.

| Component | Command | Endpoint |
|---|---|---|
| Admin | `pnpm --filter @circleup/admin dev` | [http://localhost:3002](http://localhost:3002) |
| Mobile | `pnpm --filter @circleup/mobile dev` | Expo Metro `8081` |

The admin portal requires an existing Core account with the `ADMIN` or `MODERATOR` role. Administrative actions are limited by the permissions defined in Core.

For mobile, configure `EXPO_PUBLIC_GRPC_URL` in `apps/mobile/.env` according to the device.

| Device | Gateway URL |
|---|---|
| Android emulator | `http://10.0.2.2:3000` |
| iOS simulator | `http://localhost:3000` |
| Physical device | `http://<computer-LAN-IP>:3000` |

The physical device and development computer must be able to reach each other. Configure verification and password-reset link URLs to be reachable from the device as well. Restart Expo after editing its environment.

### Additional backend services

Start each required service in its own terminal after its database migration has been applied.

| Service | Command | gRPC port | Database |
|---|---|---|---|
| Core | `pnpm --filter @circleup/core dev` | 50051 | `core_db` |
| Notifications | `pnpm --filter @circleup/notifications dev` | 50053 | `notifications_db` |
| Location | `pnpm --filter @circleup/location dev` | 50054 | `location_db` |
| Calls | `pnpm --filter @circleup/calls dev` | 50055 | `calls_db` |
| Expenses | `pnpm --filter @circleup/expenses dev` | 50056 | `expenses_db` |
| Media | `pnpm --filter @circleup/media dev` | 50057 | `media_db` |
| Events | `pnpm --filter @circleup/events dev` | 50058 | `events_db` |

The Gateway also exposes native gRPC on port `50050`. PostgreSQL uses port `5432`, Redis uses `6379`, LiveKit uses `7880` (signaling), `7881` (TCP media) and `7882/UDP` (UDP media), and Floci uses `4566` (local S3 API). LiveKit runs in development mode with the credentials in `services/calls/.env.example`. These infrastructure ports are bound to localhost for development on the Docker host.

## Available features

Development and integration are ongoing. Check the [team tracker](https://docs.google.com/spreadsheets/d/1vyFZdGuLVSRtua88e_bj3TslfzCC3pDpFAhMS6h76Do/edit) and the checked-out branch for the latest task and PR status.

| Feature | Implementation state |
|---|---|
| Identity and authentication | Registration, email verification, login, refresh rotation, logout, password reset and profile RPCs are implemented in Core. |
| Member web and mobile UI | Authentication flows are present. The frontend integration branch adds profile management, logout, reset and notification preferences. |
| Notifications | Preference management, guardian locking, email and mock SMS adapters, and event-consumer infrastructure are implemented. Inbox and push delivery are in development. |
| Administration | Core provides directory management, reports, blocking, moderation, audit logs and dashboard RPCs. The frontend integration branch includes the corresponding role-gated admin portal, user/group operations and member safety screens. |
| Location | Backend location sharing, map pins and expiry handling are implemented. Public Gateway routing is available on the frontend integration branch. |
| Groups and rules | Contracts and service boundaries are present. Feature implementation and integration are in development. |
| Calls, expenses, media and events | Domain implementations are being developed and integrated across team feature branches. |

The implemented RPCs and UI screens vary by branch. A running service may return `UNIMPLEMENTED` for methods still awaiting business logic or Gateway routing.

## Development checks

Run focused checks for the component you changed.

```powershell
pnpm --filter @circleup/core test
pnpm --filter @circleup/gateway test
pnpm --filter @circleup/notifications test
pnpm --filter @circleup/location test
pnpm --filter @circleup/web typecheck
pnpm --filter @circleup/mobile typecheck
```

Check production client builds with the following commands.

```powershell
pnpm --filter @circleup/web build
pnpm --filter @circleup/mobile build
```

The root commands check the full workspace.

```powershell
pnpm proto:lint
pnpm typecheck
pnpm build
```

See [test documentation](tests/README.md) for more information about verification.

## Troubleshooting and shutdown

| Symptom | Check |
|---|---|
| Missing workspace package or Prisma client | Repeat dependency installation, Prisma generation and the shared package build. |
| Core health is unavailable | Confirm Core is listening on port 50051, its database is migrated and the Gateway's Core address is correct. |
| Protected calls return `UNAUTHENTICATED` | Confirm that Core and Gateway use the same JWT secret, issuer and audience, and that the browser origin is allowed. |
| Verification or reset email is missing | Confirm SMTP credentials, the Notifications service and the configured inbox. |
| Mobile cannot reach the Gateway | Check the emulator or LAN address, then restart Expo after environment changes. |
| An RPC returns `UNIMPLEMENTED` | Check the implementation and public route coverage on your branch. |

Stop the application processes with `Ctrl+C`, then stop the local infrastructure from the repository root.

```powershell
docker compose down
```

This preserves the local PostgreSQL, Redis, and Floci volumes for the next development session.

## Documentation and team workflow

- [Development setup](docs/development-setup.md)
- [Architecture](docs/architecture.md)
- [Service ownership](docs/service-ownership.md)
- [Database design and ER diagrams](docs/database-design.md)
- [Database migration](docs/database-migration.md)
- [gRPC contracts](docs/grpc-contracts.md)
- [Public API contracts](docs/api-contracts.md)
- [Authentication standard](docs/authentication-standard.md)
- [Event contracts](docs/event-contracts.md)
- [Realtime contracts](docs/realtime-contracts.md)
- [Core consolidation decision](docs/adr/001-core-consolidation.md)
- [Coding standards](docs/coding-standards.md)
- [Git workflow](docs/git-workflow.md)

`develop` is the team integration branch. Feature branches are created from `develop`, and changes are merged through reviewed pull requests. `main` is maintained for release snapshots. Shared contract changes need review from the affected domain owners.

Track development progress, reviews and merge status in the [CircleUp Team Tracker](https://docs.google.com/spreadsheets/d/1vyFZdGuLVSRtua88e_bj3TslfzCC3pDpFAhMS6h76Do/edit).

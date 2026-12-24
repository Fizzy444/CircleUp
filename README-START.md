# Running CircleUp locally

Run CircleUp locally with PostgreSQL, Redis, LiveKit and Floci (local S3 emulator) in Docker, plus Mailpit for checking local emails. The backend services, API Gateway, web app, admin portal and Expo mobile app run directly on your computer.

## 1. Prerequisites

- Node.js 22 or 24 LTS
- pnpm 12.29.0 (the version specified in `package.json`)
- Docker Desktop with Docker Compose running
- Python 3.11 or newer for the Media service image-processing worker
- Expo Go or a compatible development build if testing on a mobile device

Open PowerShell in the CircleUp repository. Check the branch first with `git status -sb`. For the latest shared code, use an up-to-date `develop` checkout. For work on a feature branch, integrate the required backend changes before starting. Keep any uncommitted work safe when switching or updating branches.

```powershell
node --version
pnpm --version
docker compose version
docker info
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

### LiveKit and Floci (S3)

The Docker containers use local development credentials. Add these settings to existing environment files if they are missing. Fresh copies of the templates already include them.

In the root `.env`:

```dotenv
MEDIA_BUCKET=circleup-media
```

In `services/calls/.env`:

```dotenv
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_URL=http://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
```

In `services/media/.env`:

```dotenv
MEDIA_BUCKET=circleup-media
S3_ENDPOINT=http://localhost:4566
AWS_DEFAULT_REGION=us-east-1
AWS_ACCESS_KEY_ID=circleup_dev
AWS_SECRET_ACCESS_KEY=circleup_dev_storage
```

If you customize the bucket name, change both the root and Media environment files. The default values are for local development only.

Install the Media worker dependencies in a Python virtual environment. Run these commands from the repository root:

```powershell
$mediaVenv = Join-Path $env:LOCALAPPDATA 'CircleUp\media-worker'
python -m venv $mediaVenv
$mediaPython = Join-Path $mediaVenv 'Scripts\python.exe'
& $mediaPython -m pip install -r services/media/worker/requirements.txt
Write-Output "MEDIA_PYTHON=$mediaPython"
```

Copy the printed `MEDIA_PYTHON` setting into `services/media/.env`.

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
docker compose ps --all
```

Wait for PostgreSQL and Floci to report healthy and Redis and LiveKit to be running. The first initialization creates seven service databases and their roles. The Floci init hook (`infra/floci/init/ready.d/01-media-bucket.sh`) creates the `circleup-media` bucket with a one-day `staging/` expiry rule and local browser CORS rules.

| Infrastructure | Local endpoint |
|---|---|
| PostgreSQL + PostGIS | `localhost:5432` |
| Redis | `localhost:6379` |
| LiveKit signaling | `ws://localhost:7880` |
| LiveKit media | `7881/TCP`, `7882/UDP` |
| Floci S3 API | `http://localhost:4566` |
| Mailpit SMTP (separate `docker run`) | `127.0.0.1:1025` |
| Mailpit Web UI (separate `docker run`) | [http://localhost:8025](http://localhost:8025) |

Check the Floci logs, health endpoint, and bucket initialization if needed.

```powershell
docker compose logs floci
Invoke-RestMethod http://localhost:4566/_floci/health
docker compose exec floci aws --endpoint-url=http://localhost:4566 s3 ls
Test-NetConnection localhost -Port 7880
```

Then prepare the databases and shared packages.

```powershell
pnpm db:validate
pnpm db:migrate
pnpm -r --filter './services/*' db:generate
pnpm -r --filter './packages/*' build
```

Generated Protobuf clients are committed. If you change a `.proto` file, also run `pnpm proto:lint`, `pnpm proto:generate` and `pnpm --filter @circleup/generated build` before starting dependent applications.

For an existing database volume with an older database layout, follow [the migration guide](docs/database-migration.md).

## 4. Start the backend and web application

For the full member workspace, start all seven backend services in one terminal. All commands should be run from the repository root.

```powershell
pnpm -r --parallel --filter './services/*' dev
```

Once the services are listening, open two more terminals to start Gateway and Web.

| Terminal | Command | Local endpoint |
|---|---|---|
| Gateway | `pnpm --filter @circleup/gateway dev` | `http://localhost:3000` |
| Web | `pnpm --filter @circleup/web dev` | [http://localhost:3001](http://localhost:3001) |

For basic account testing, you can instead start only Core and Notifications individually before launching Gateway and Web.

Check Gateway and Core health from PowerShell.

```powershell
Invoke-RestMethod http://localhost:3000/api/v1/health
Invoke-RestMethod http://localhost:3000/api/v1/health/core
```

The first should return `status: ok`. The second should identify Core and return serving status `1`.

### Test the account flow

1. Navigate to [Sign up](http://localhost:3001/sign-up) and register a new adult account with a password of at least 6 characters.
2. Open the verification email in Mailpit ([http://localhost:8025](http://localhost:8025)) or your configured SMTP inbox and follow the link.
3. Select Verify email and then sign in at [http://localhost:3001/login](http://localhost:3001/login).
4. On the frontend integration branch, open My account to view and edit the profile, change notification preferences, and sign out. Forgot password is available from the login page.

## 5. Start the admin portal and mobile app

Open a separate terminal for each application you need. The admin portal and mobile app share the Gateway.

| Component | Command | Endpoint or port |
|---|---|---|
| Admin portal | `pnpm --filter @circleup/admin dev` | [http://localhost:3002](http://localhost:3002) |
| Mobile | `pnpm --filter @circleup/mobile dev` | Expo Metro `8081` |

If you prefer separate backend terminals, use the individual commands below instead of the parallel backend command above.

| Backend service | Command | Endpoint |
|---|---|---|
| Core | `pnpm --filter @circleup/core dev` | gRPC `50051` |
| Notifications | `pnpm --filter @circleup/notifications dev` | gRPC `50053` |
| Location | `pnpm --filter @circleup/location dev` | gRPC `50054` |
| Calls | `pnpm --filter @circleup/calls dev` | gRPC `50055` |
| Expenses | `pnpm --filter @circleup/expenses dev` | gRPC `50056` |
| Media | `pnpm --filter @circleup/media dev` | gRPC `50057` |
| Events | `pnpm --filter @circleup/events dev` | gRPC `50058` |

The Gateway's native gRPC port is `50050`. The current frontend can create and join call sessions; streaming audio and video still requires the frontend LiveKit SDK integration.

For an Android emulator, change `EXPO_PUBLIC_GRPC_URL` in `apps/mobile/.env` to `http://10.0.2.2:3000`. For a physical device, use your computer's LAN IP address in that variable. When opening verification or reset links on a physical device, ensure the configured URLs are also reachable from that device. Restart Expo after editing environment variables.

Docker infrastructure is bound to the host's loopback address. Testing media uploads or call connections from another device requires reachable Floci and LiveKit endpoints, including the advertised LiveKit media address. Keep the S3 endpoint used to sign upload URLs consistent with the address the client requests.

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
| Docker cannot connect to its engine | Open Docker Desktop and wait for the Linux engine to start. Check `docker info`, then retry Compose. |
| Media upload fails | Check `docker compose logs floci`, bucket CORS rules, matching storage credentials, `S3_ENDPOINT`, and Python worker dependencies. |
| Call session cannot start | Check `docker compose logs livekit`, the Calls service, and matching `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET`. |

Stop application processes (and Mailpit, if running) with `Ctrl+C`, then run `docker compose down` from the repository root. This preserves the development database, Redis, and Floci volumes.

See [project documentation](README.md) and [development setup](docs/development-setup.md) for architecture details and team conventions.

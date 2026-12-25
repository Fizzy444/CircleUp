# Running CircleUp locally

Run CircleUp locally with PostgreSQL, Redis, LiveKit and Floci (local S3 emulator) in Docker, plus Mailpit for checking local emails. The backend services, API Gateway, web app, admin portal and Expo mobile app run directly on your computer.

## 1. Prerequisites

- Node.js 22 or 24 LTS
- pnpm 12.29.0 (the version specified in `package.json`)
- Docker Desktop with Docker Compose running
- Python 3.11 or newer for the Media service image-processing worker
- Android SDK / Gradle (for a native development or release APK build) if testing LiveKit audio/video calls on a physical mobile device (plain Expo Go does not include WebRTC)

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
LIVEKIT_NODE_IP=<your-lan-ip>
```

Set `LIVEKIT_NODE_IP` to your computer's LAN IPv4 address (find it with `ipconfig | Select-String 'IPv4 Address'`). `docker-compose.yml` passes it to LiveKit so WebRTC media works from phones and other devices on the same network. If you omit it, Compose falls back to the default IP in `docker-compose.yml`.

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

If you test uploads or calls from a physical phone, set `S3_ENDPOINT=http://<your-lan-ip>:4566` and `LIVEKIT_URL=ws://<your-lan-ip>:7880` so signed upload URLs and LiveKit signaling tokens point to a LAN-reachable host. The Media service supports photos, GIFs, and videos (up to 50 MB).

If you customize the bucket name, change both the root and Media environment files. The default values are for local development only.

Install the Media worker dependencies in a Python virtual environment. Run these commands from the repository root:

```powershell
$mediaVenv = Join-Path $env:LOCALAPPDATA 'CircleUp\media-worker'
python -m venv $mediaVenv
$mediaPython = Join-Path $mediaVenv 'Scripts\python.exe'
& $mediaPython -m pip install -r services/media/worker/requirements.txt
Write-Output "MEDIA_PYTHON=$mediaPython"
```

Copy the printed `MEDIA_PYTHON` setting into `services/media/.env`. A repository-local venv at `services/media/.venv` works as well as long as `MEDIA_PYTHON` points to its `Scripts\python.exe`.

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

Wait for PostgreSQL and Floci to report healthy and Redis and LiveKit to be running. The first initialization creates seven service databases and their roles. The Floci init hook (`infra/floci/init/ready.d/01-media-bucket.sh`, which must use LF line endings as enforced by `.gitattributes`) creates the `circleup-media` bucket with a one-day `staging/` expiry rule and local browser CORS rules.

| Infrastructure | Local endpoint |
|---|---|
| PostgreSQL + PostGIS | `127.0.0.1:5432` (loopback only by default) |
| Redis | `127.0.0.1:6379` (loopback only by default) |
| LiveKit signaling | `ws://0.0.0.0:7880` (`ws://<your-lan-ip>:7880` on LAN) |
| LiveKit media | `7881/TCP`, `7882/UDP` |
| Floci S3 API | `http://0.0.0.0:4566` (`http://<your-lan-ip>:4566` on LAN) |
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

The Gateway's native gRPC port is `50050`. Both web and mobile integrate LiveKit for real-time audio and video calls.

For an Android emulator, change `EXPO_PUBLIC_GRPC_URL` in `apps/mobile/.env` to `http://10.0.2.2:3000`. For a physical device, set `EXPO_PUBLIC_GRPC_URL` to `http://<your-lan-ip>:3000` (and `EXPO_PUBLIC_API_URL` to `http://<your-lan-ip>:3000/api/v1`). When opening verification or reset links on a physical device, ensure the configured URLs are also reachable from that device. Restart Expo after editing environment variables.

To build and install the native Android APK on a physical phone (required for LiveKit WebRTC):

```powershell
$env:EXPO_NO_TELEMETRY = '1'
pnpm --filter @circleup/mobile exec expo prebuild --platform android --no-install
cd apps/mobile/android
.\gradlew.bat assembleRelease
adb install -r app/build/outputs/apk/release/app-release.apk
```

Use `pnpm --filter @circleup/mobile exec expo ...` rather than `npx expo ...` in this monorepo (running `npx expo` directly can fail with `MODULE_NOT_FOUND` for `apps/expo/bin/cli`). Use `assembleDebug` instead of `assembleRelease` if you want a debug APK connected to Metro.

`docker-compose.yml` exposes Floci (`4566`) and LiveKit (`7880`, `7881/TCP`, `7882/UDP`) on all interfaces so phones and other LAN devices can upload media and join calls, while keeping PostgreSQL (`5432`) and Redis (`6379`) on loopback by default. Keep the `S3_ENDPOINT` used to sign upload URLs consistent with the address the client requests, and add your LAN origin to `FLOCI_SECURITY_EXTRA_CORS_ALLOWED_ORIGINS` if opening the web app from another machine.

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

## 8. Running services across 3 laptops on a local network (showcase)

For a project showcase, you can split the backend across three laptops connected to the same Wi-Fi/LAN (and optionally connect phones to the same network). Every laptop uses the same repository branch and the same `JWT_SECRET`.

### Recommended split

| Machine | Runs | Ports exposed on LAN |
|---|---|---|
| **Laptop 1** (Host / Core / Gateway) | Docker (`postgres`, `redis`, `floci`, `livekit`, optional Mailpit), `core`, `gateway`, `web`, optional `admin` | `5432`, `6379`, `4566`, `7880`, `7881`, `7882/udp`, `50051`, `3000`, `50050`, `3001`, `3002` |
| **Laptop 2** (Comms & Media) | `notifications`, `calls`, `media` (plus Python worker venv) | `50053`, `50055`, `50057` |
| **Laptop 3** (Activities) | `location`, `expenses`, `events` | `50054`, `50056`, `50058` |
| **Phone** (optional) | Installed `@circleup/mobile` APK | Client only (connects to Laptop 1) |

### Step 1: Find each laptop's LAN IPv4 address

Run this on each laptop and note the Wi-Fi/Ethernet IPv4 address (ignore WSL/Hyper-V adapters such as `172.x.x.1`):

```powershell
ipconfig | Select-String 'IPv4 Address'
```

Replace `<LAPTOP_1_IP>`, `<LAPTOP_2_IP>`, and `<LAPTOP_3_IP>` in the steps below with those three addresses.

### Step 2: Expose Docker infrastructure on Laptop 1

`docker-compose.yml` already binds Floci (`4566`) and LiveKit (`7880`, `7881/TCP`, `7882/UDP`) to all interfaces, while PostgreSQL and Redis are bound to `127.0.0.1`. For the showcase only, update these lines in Laptop 1's `docker-compose.yml`:

- Change `ports: ["127.0.0.1:5432:5432"]` under `postgres` to `ports: ["5432:5432"]`
- Change `ports: ["127.0.0.1:6379:6379"]` under `redis` to `ports: ["6379:6379"]`
- Add `http://<LAPTOP_1_IP>:3001,http://<LAPTOP_1_IP>:3002` to `FLOCI_SECURITY_EXTRA_CORS_ALLOWED_ORIGINS` (and include any other laptop origin if opening the web app from Laptop 2 or 3)

In Laptop 1's root `.env`:

```dotenv
MEDIA_BUCKET=circleup-media
LIVEKIT_NODE_IP=<LAPTOP_1_IP>
```

If you use Mailpit for email verification during the showcase, expose it on Laptop 1 so Laptop 2's Notifications service can reach it:

```powershell
docker run --rm --name circleup-mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit
```

Start the stack on Laptop 1 and verify health:

```powershell
docker compose up -d
docker compose ps --all
```

> Revert the PostgreSQL, Redis, and Mailpit bindings back to `127.0.0.1` when the showcase ends.

### Step 3: Allow showcase ports through Windows Firewall (Private profile)

Run the matching command in an elevated PowerShell window on each laptop (assumes the Wi-Fi network is set to **Private**):

**Laptop 1:**

```powershell
New-NetFirewallRule -DisplayName "CircleUp Showcase Host" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000,3001,3002,4566,5432,6379,7880,7881,50050,50051,1025,8025 -Profile Private
New-NetFirewallRule -DisplayName "CircleUp Showcase LiveKit UDP" -Direction Inbound -Action Allow -Protocol UDP -LocalPort 7882 -Profile Private
```

**Laptop 2:**

```powershell
New-NetFirewallRule -DisplayName "CircleUp Showcase Comms" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 50053,50055,50057 -Profile Private
```

**Laptop 3:**

```powershell
New-NetFirewallRule -DisplayName "CircleUp Showcase Activities" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 50054,50056,50058 -Profile Private
```

### Step 4: Configure `.env` files on each laptop

Every backend service already binds `GRPC_ADDRESS=0.0.0.0:<port>` by default. Make sure `services/core/.env` and `apps/gateway/.env` share the exact same `JWT_SECRET`, `JWT_ISSUER`, and `JWT_AUDIENCE`.

**Laptop 1 (`core`, `gateway`, `web`):**

- `services/core/.env`:
  ```dotenv
  GRPC_ADDRESS=0.0.0.0:50051
  DATABASE_URL=postgresql://core_app:core_dev@localhost:5432/core_db?schema=public
  REDIS_URL=redis://localhost:6379
  JWT_SECRET=<same-secret-as-gateway>
  JWT_ISSUER=circleup-core
  JWT_AUDIENCE=circleup-api
  NOTIFICATIONS_GRPC_ADDRESS=<LAPTOP_2_IP>:50053
  EMAIL_VERIFICATION_URL=http://<LAPTOP_1_IP>:3001/verify-email
  PASSWORD_RESET_URL=http://<LAPTOP_1_IP>:3001/reset-password
  ```
- `apps/gateway/.env`:
  ```dotenv
  PORT=3000
  GATEWAY_GRPC_PORT=50050
  GATEWAY_ALLOWED_ORIGINS=http://localhost:3001,http://localhost:3002,http://<LAPTOP_1_IP>:3001,http://<LAPTOP_1_IP>:3002
  AUTH_COOKIE_SECURE=false
  JWT_SECRET=<same-secret-as-core>
  JWT_ISSUER=circleup-core
  JWT_AUDIENCE=circleup-api
  CORE_GRPC_ADDRESS=localhost:50051
  NOTIFICATIONS_GRPC_ADDRESS=<LAPTOP_2_IP>:50053
  LOCATION_GRPC_ADDRESS=<LAPTOP_3_IP>:50054
  CALLS_GRPC_ADDRESS=<LAPTOP_2_IP>:50055
  EXPENSES_GRPC_ADDRESS=<LAPTOP_3_IP>:50056
  MEDIA_GRPC_ADDRESS=<LAPTOP_2_IP>:50057
  EVENTS_GRPC_ADDRESS=<LAPTOP_3_IP>:50058
  ```
- `apps/web/.env`:
  ```dotenv
  NEXT_PUBLIC_GRPC_URL=http://<LAPTOP_1_IP>:3000
  NEXT_PUBLIC_API_URL=http://<LAPTOP_1_IP>:3000/api/v1
  REGISTRATION_REGION_ID=00000000-0000-4000-8000-000000000001
  ```

**Laptop 2 (`notifications`, `calls`, `media`):**

Install the Python worker venv on Laptop 2 and set `MEDIA_PYTHON` in `services/media/.env` (see section 2).

- `services/notifications/.env`:
  ```dotenv
  GRPC_ADDRESS=0.0.0.0:50053
  DATABASE_URL=postgresql://notifications_app:notifications_dev@<LAPTOP_1_IP>:5432/notifications_db?schema=public
  REDIS_URL=redis://<LAPTOP_1_IP>:6379
  CORE_GRPC_ADDRESS=<LAPTOP_1_IP>:50051
  SMTP_HOST=<LAPTOP_1_IP>
  SMTP_PORT=1025
  SMTP_SECURE=false
  SMTP_REQUIRE_TLS=false
  SMTP_FROM=no-reply@circleup.local
  ```
- `services/calls/.env`:
  ```dotenv
  GRPC_ADDRESS=0.0.0.0:50055
  DATABASE_URL=postgresql://calls_app:calls_dev@<LAPTOP_1_IP>:5432/calls_db?schema=public
  REDIS_URL=redis://<LAPTOP_1_IP>:6379
  CORE_GRPC_ADDRESS=<LAPTOP_1_IP>:50051
  NOTIFICATIONS_GRPC_ADDRESS=localhost:50053
  LIVEKIT_URL=ws://<LAPTOP_1_IP>:7880
  LIVEKIT_API_URL=http://<LAPTOP_1_IP>:7880
  LIVEKIT_API_KEY=devkey
  LIVEKIT_API_SECRET=secret
  ```
- `services/media/.env`:
  ```dotenv
  GRPC_ADDRESS=0.0.0.0:50057
  DATABASE_URL=postgresql://media_app:media_dev@<LAPTOP_1_IP>:5432/media_db?schema=public
  REDIS_URL=redis://<LAPTOP_1_IP>:6379
  CORE_GRPC_ADDRESS=<LAPTOP_1_IP>:50051
  MEDIA_BUCKET=circleup-media
  S3_ENDPOINT=http://<LAPTOP_1_IP>:4566
  AWS_DEFAULT_REGION=us-east-1
  AWS_ACCESS_KEY_ID=circleup_dev
  AWS_SECRET_ACCESS_KEY=circleup_dev_storage
  MEDIA_PYTHON=<path-to-laptop-2-venv-python.exe>
  ```

**Laptop 3 (`location`, `expenses`, `events`):**

- `services/location/.env`:
  ```dotenv
  GRPC_ADDRESS=0.0.0.0:50054
  DATABASE_URL=postgresql://location_app:location_dev@<LAPTOP_1_IP>:5432/location_db?schema=public
  REDIS_URL=redis://<LAPTOP_1_IP>:6379
  CORE_GRPC_ADDRESS=<LAPTOP_1_IP>:50051
  ```
- `services/expenses/.env`:
  ```dotenv
  GRPC_ADDRESS=0.0.0.0:50056
  DATABASE_URL=postgresql://expenses_app:expenses_dev@<LAPTOP_1_IP>:5432/expenses_db?schema=public
  REDIS_URL=redis://<LAPTOP_1_IP>:6379
  CORE_GRPC_ADDRESS=<LAPTOP_1_IP>:50051
  ```
- `services/events/.env`:
  ```dotenv
  GRPC_ADDRESS=0.0.0.0:50058
  DATABASE_URL=postgresql://events_app:events_dev@<LAPTOP_1_IP>:5432/events_db?schema=public
  REDIS_URL=redis://<LAPTOP_1_IP>:6379
  CORE_GRPC_ADDRESS=<LAPTOP_1_IP>:50051
  CALLS_GRPC_ADDRESS=<LAPTOP_2_IP>:50055
  ```

**Mobile app (`apps/mobile/.env`):**

```dotenv
EXPO_PUBLIC_GRPC_URL=http://<LAPTOP_1_IP>:3000
EXPO_PUBLIC_API_URL=http://<LAPTOP_1_IP>:3000/api/v1
EXPO_PUBLIC_REGISTRATION_REGION_ID=00000000-0000-4000-8000-000000000001
```

Rebuild or restart the mobile app after changing `EXPO_PUBLIC_*` variables.

### Step 5: Install, migrate, and start in order

1. **On Laptop 1** (first, while Docker is up):
   ```powershell
   pnpm install --frozen-lockfile
   pnpm db:validate
   pnpm db:migrate
   pnpm -r --filter './services/*' db:generate
   pnpm -r --filter './packages/*' build
   ```
   Then start Core, Gateway, and Web in separate terminals:
   ```powershell
   pnpm --filter @circleup/core dev
   pnpm --filter @circleup/gateway dev
   pnpm --filter @circleup/web dev
   ```
   (Optionally run `pnpm --filter @circleup/admin dev` in a fourth terminal.)

2. **On Laptop 2** (do not re-run `db:migrate` since Laptop 1 already migrated the shared database):
   ```powershell
   pnpm install --frozen-lockfile
   pnpm --filter @circleup/notifications --filter @circleup/calls --filter @circleup/media db:generate
   pnpm -r --filter './packages/*' build
   ```
   Then start the three services:
   ```powershell
   pnpm --filter @circleup/notifications dev
   pnpm --filter @circleup/calls dev
   pnpm --filter @circleup/media dev
   ```

3. **On Laptop 3:**
   ```powershell
   pnpm install --frozen-lockfile
   pnpm --filter @circleup/location --filter @circleup/expenses --filter @circleup/events db:generate
   pnpm -r --filter './packages/*' build
   ```
   Then start the three services:
   ```powershell
   pnpm --filter @circleup/location dev
   pnpm --filter @circleup/expenses dev
   pnpm --filter @circleup/events dev
   ```

### Step 6: Verify cross-laptop connectivity

Run from Laptop 1:

```powershell
Test-NetConnection <LAPTOP_2_IP> -Port 50053
Test-NetConnection <LAPTOP_2_IP> -Port 50055
Test-NetConnection <LAPTOP_2_IP> -Port 50057
Test-NetConnection <LAPTOP_3_IP> -Port 50054
Test-NetConnection <LAPTOP_3_IP> -Port 50056
Test-NetConnection <LAPTOP_3_IP> -Port 50058
Invoke-RestMethod http://<LAPTOP_1_IP>:3000/api/v1/health
Invoke-RestMethod http://<LAPTOP_1_IP>:3000/api/v1/health/core
```

Open `http://<LAPTOP_1_IP>:3001` from any laptop on the network (and the installed APK on your phone).

**Showcase tips:**
- Avoid campus/guest Wi-Fi networks with AP/client isolation enabled; a dedicated router or mobile hotspot works best.
- If Laptop 1's DHCP IP changes, update `LIVEKIT_NODE_IP`, restart `docker compose up -d`, and update the `.env` files that reference `<LAPTOP_1_IP>`.
- When uploading photos/videos from another device, make sure Floci's `S3_ENDPOINT` (`http://<LAPTOP_1_IP>:4566`) matches the address clients can reach and that `FLOCI_SECURITY_EXTRA_CORS_ALLOWED_ORIGINS` includes the web origin being opened.

See [project documentation](README.md) and [development setup](docs/development-setup.md) for architecture details and team conventions.

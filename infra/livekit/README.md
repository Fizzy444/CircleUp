# Local LiveKit Server (Docker)

Runs LiveKit SFU locally via Docker Compose, wired to CircleUp's `redis` service on the `private` network.

## Start
From the repository root:

```powershell
# Start Postgres, Redis, and LiveKit together
docker compose up -d

# Or start only LiveKit (automatically starts Redis)
docker compose up -d livekit

# Check logs & status
docker compose ps
docker compose logs -f livekit
```

## Ports
| Port | Protocol | Purpose |
| --- | --- | --- |
| `127.0.0.1:7880` | TCP | HTTP API & WebSocket signaling (`LIVEKIT_URL` / `LIVEKIT_API_URL`) |
| `127.0.0.1:7881` | TCP | WebRTC over TCP fallback |
| `50000-50050` | UDP | WebRTC audio/video media |

## Environment (`services/calls/.env`)
Matches `services/calls/.env.example`:

```dotenv
LIVEKIT_URL=ws://localhost:7880
LIVEKIT_API_URL=http://localhost:7880
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=secret
```

## Verify
```powershell
Invoke-WebRequest http://localhost:7880 -UseBasicParsing
```
A `200` response containing `OK` confirms LiveKit is up.

## Notes
- **Physical mobile devices**: uncomment `node_ip` in `infra/livekit/livekit.yaml`, set it to your machine's LAN IP, and use `ws://<LAN-IP>:7880` for `LIVEKIT_URL`.
- **Production**: never use `devkey`/`secret`. Use `infra/livekit/livekit.prod.example.yaml` and inject keys via Secrets Manager (see CU-010).
- **Webhooks**: once the Gateway exposes a raw HTTP webhook endpoint for LiveKit, uncomment the `webhook` block in `infra/livekit/livekit.yaml`.

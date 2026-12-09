# CircleUp System Architecture

```mermaid
flowchart LR
  Web["Member Web (Next.js :3000)"] --> API["Fastify API + WS (:4000)"]
  Admin["Admin Portal (Next.js :3001)"] --> API
  Mobile["Expo Mobile (Dev Client)"] --> API
  API --> PG["PostgreSQL / PGlite"]
  API --> Redis["Redis Pub/Sub, Cache & BullMQ"]
  API --> Media["S3 / MinIO or Local Media"]
  Web --> LiveKit["LiveKit SFU (:7880)"]
  Mobile --> LiveKit
  API --> Push["FCM / APNs Push Webhook"]
  Prom["Prometheus & Grafana"] --> API
```

# Event contracts

Use the discriminated `DomainEvent` union and validation helpers in `packages/common/src/events.ts`. Each event has version `1`, unique `eventId`, UTC `occurredAt`, `requestId`, and typed payload.

Shared Redis/BullMQ publishing and consumption live in `@circleup/event-bus` (`packages/event-bus`), configured via `@circleup/config` (`getEventBusConfig()` / `getRedisConfig()`):

- **Fan-out queues:** Each consumer service owns an isolated durable BullMQ queue named `<EVENT_BUS_PREFIX>.<service>` (default `circleup-events.<service>`) with a dead-letter queue `<EVENT_BUS_PREFIX>.<service>.dlq`.
- **At-least-once delivery & deduplication:** BullMQ job IDs use `event.eventId` (UUID, no colons) per target queue. Consumers use a two-phase Redis deduplication store (`circleup:events:dedup:<consumer>:<eventId>`) so completed events are skipped while in-progress locks expire on crash and release on handler failure so retries run cleanly.
- **Retries & DLQ:** Default `5` attempts with exponential backoff (`1000ms` base). Invalid/poison payloads and non-retryable errors (`NonRetryableEventError` / `UnrecoverableError`) go directly to the consumer DLQ; retryable failures go to the DLQ after retries are exhausted.
- **Feature flag:** Set `EVENT_BUS_ENABLED=true` along with `REDIS_URL` (or `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD`/`REDIS_DB`/`REDIS_TLS`). When disabled, publishers use `NoopEventPublisher` and consumers stay idle so local unit tests and offline dev runs keep working.

Producer transactional outbox remains a follow-up item.

| Event | Producer | Intended consumers | Payload |
|---|---|---|---|
| `user.created` | core | notifications | userId |
| `group.member.joined` | core | notifications, location | groupId userId |
| `group.member.removed` | core | notifications, location, calls | groupId userId |
| `group.deleted` | core | location, calls, expenses, media, events | groupId |
| `rules.updated` | core | gateway, notifications, location, calls, expenses, media, events | ruleId versionId |
| `call.started` | calls | notifications | callId groupId |
| `call.ended` | calls | notifications | callId groupId |
| `media.upload.completed` | media | notifications | assetId groupId uploaderId |
| `event.created` | events | notifications | eventId groupId |
| `event.cancelled` | events | notifications, calls | eventId groupId |
| `notification.requested` | any domain | notifications | userId templateKey deduplicationKey |

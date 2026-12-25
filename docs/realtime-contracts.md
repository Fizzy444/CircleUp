# Realtime contracts (M2-01)

Defines the Socket.IO edge protocol, Redis Pub/Sub fan-out channels, authorization rules, and cross-service integration contracts owned by Member 2 (`location` and `calls`) and coordinated with Member 1 (`core` and `notifications`) and Member 3 (`events`).

## 1. Transport & authentication

* **Endpoint:** API Gateway HTTP/WebSocket listener (`ws://localhost:3000` locally, `wss://<host>` in deployed environments) using Socket.IO with the Redis adapter (`@socket.io/redis-adapter`).
* **Handshake auth:** Clients pass the short-lived JWT access token in `socket.handshake.auth.token` (or `Authorization: Bearer <token>`). Query-string tokens are rejected to avoid leaking tokens in logs.
* **Gateway checks on connect:**
  1. Verify JWT signature, `iss`, `aud`, and `exp` (per [authentication-standard.md](authentication-standard.md)).
  2. Reject unauthenticated or expired tokens with `connect_error` (`code: UNAUTHENTICATED`).
  3. Attach `ActorContext` (`userId`, `roles`, `requestId`) to `socket.data.actor` and never trust client-supplied actor fields.
  4. Join the private user room `user:<userId>`.
* **Group room authorization:** Joining `group:<groupId>` requires an explicit `group:subscribe` request. The gateway calls `GroupsService.GetMembership` on Core (`CORE_GRPC_ADDRESS`, default 3s deadline) before calling `socket.join("group:<groupId>")`.

## 2. Room & Redis Pub/Sub naming

| Purpose | Socket.IO room | Redis Pub/Sub channel |
|---|---|---|
| Group-scoped realtime updates (locations, pins, call state) | `group:<groupId>` | `circleup:rt:group:<groupId>` |
| User-scoped events (incoming call ringing, revocation) | `user:<userId>` | `circleup:rt:user:<userId>` |
| System-wide rule invalidation notifications | subscribed group/admin sockets | `circleup:rt:rules` |

### Envelope format

Every Redis Pub/Sub message and server-to-client event wraps its typed payload in a versioned envelope aligned with `packages/common/src/events.ts`:

```json
{
  "version": 1,
  "eventId": "00000000-0000-4000-8000-000000000001",
  "occurredAt": "2026-12-21T14:00:00.000Z",
  "requestId": "00000000-0000-4000-8000-000000000002",
  "payload": {}
}
```

## 3. Client → Server events

All client events accept an optional Socket.IO acknowledgement callback returning `{ ok: true, data?: ... }` or `{ ok: false, error: { code, message, requestId } }`.

| Event | Payload | Behavior & validation |
|---|---|---|
| `group:subscribe` | `{ groupId: uuid }` | Verifies membership via Core `GetMembership` and `features.*` rules. On success, joins `group:<groupId>`. Client then fetches snapshot via `GET /api/v1/location/groups/{groupId}/locations?includePins=true` and `GET /api/v1/calls/groups/{groupId}?status=ACTIVE`. |
| `group:unsubscribe` | `{ groupId: uuid }` | Leaves `group:<groupId>`. |
| `location:update` | `{ sessionId: uuid, latitude: number, longitude: number }` | Validates `latitude ∈ [-90, 90]`, `longitude ∈ [-180, 180]`, applies per-session throttling (default max 1 update / 2s), forwards to `LocationService.UpdateLocation` with trusted actor metadata. |
| `call:decline` | `{ callId: uuid }` | Optional UX hint; records local dismissal and notifies caller if desired without ending the call. |

## 4. Server → Client events

### Location domain (`group:<groupId>`)

| Event | Payload |
|---|---|
| `location:session.started` | `{ sessionId, groupId, userId, status: "ACTIVE", expiresAt }` |
| `location:updated` | `{ sessionId, groupId, userId, latitude, longitude, updatedAt, expiresAt, stale }` |
| `location:session.stopped` | `{ sessionId, groupId, userId, status: "STOPPED", stoppedAt }` |
| `location:session.expired` | `{ sessionId, groupId, userId, status: "EXPIRED", expiredAt }` |
| `location:pin.created` | `{ pinId, groupId, creatorId, label, latitude, longitude, expiresAt, createdAt }` |
| `location:pin.deleted` | `{ pinId, groupId, deletedAt }` |
| `location:pin.expired` | `{ pinId, groupId, expiredAt }` |

### Calls domain (`group:<groupId>` or `user:<userId>`)

| Event | Room | Payload |
|---|---|---|
| `call:incoming` | `user:<userId>` | `{ callId, groupId, eventId?, startedById, type: "AUDIO" \| "VIDEO", createdAt }` |
| `call:participant.joined` | `group:<groupId>` | `{ callId, groupId, participantId, userId, joinedAt }` |
| `call:participant.left` | `group:<groupId>` | `{ callId, groupId, participantId, userId, leftAt }` |
| `call:ended` | `group:<groupId>` | `{ callId, groupId, status: "ENDED", endedAt, reason? }` |
| `call:cancelled` | `group:<groupId>` | `{ callId, groupId, status: "CANCELLED", endedAt, eventId? }` |

### Security, membership & rules

| Event | Room | Payload |
|---|---|---|
| `membership:revoked` | `user:<userId>` | `{ groupId, reason: "REMOVED" \| "GROUP_DELETED" }` — gateway immediately forces `socket.leave("group:<groupId>")` for all sockets of that user. |
| `rules:updated` | `group:<groupId>` | `{ ruleKey, effectiveValue, versionId }` — hints UI to refresh controls; backend enforcement remains authoritative. |
| `realtime:error` | emitting socket | `{ code, message, requestId }` |

## 5. Disconnect, reconnect & revocation rules

1. **Immediate revocation on stop/expiry:** Once `LocationService.StopSharing` commits or a session expires, no further `location:updated` events are published for that session, and `location:session.stopped` / `location:session.expired` is emitted immediately.
2. **Immediate revocation on membership removal:** On consuming `group.member.removed` or `group.deleted`, the gateway removes affected sockets from `group:<groupId>` and emits `membership:revoked`. Active location sharing sessions for that user in that group are stopped; active calls revoke/remove the participant.
3. **Reconnect resync:** Reconnecting clients re-authenticate, re-send `group:subscribe` for open views, and fetch authoritative snapshots via REST (`listVisibleLocations` and `listCalls?status=ACTIVE`). Missed ephemeral Socket.IO updates are not replayed.
4. **LiveKit media boundary:** Audio/video media **never** flows through Socket.IO or gRPC. Clients connect directly to LiveKit using short-lived tokens returned by `CallsService.JoinCall`.
5. **Webhook security:** `POST /api/v1/webhooks/livekit` bypasses user JWT auth and forwards raw request bytes + `Authorization` header to `CallsService.ProcessLiveKitWebhook`, keeping LiveKit API secrets isolated inside `services/calls`.

## 6. Cross-service integration dependencies

* **Member 1 (`core`):**
  * `GroupsService.GetMembership` for every room subscribe, location action, and call action.
  * `RulesService.GetEffectiveRules` / `CheckRule` for `features.*`, `calls.maxParticipants`, and `calls.maxDurationSeconds`.
  * Domain events `group.member.removed`, `group.deleted`, and `rules.updated`.
* **Member 1 (`notifications`):**
  * `NotificationsService.EnqueueNotification` for incoming-call ringing (`template_key: "call.incoming"`, idempotent `deduplication_key: "call:<callId>:user:<userId>"`).
* **Member 3 (`events`):**
  * Calls `CallsService.StartCall` with `event_id` set when triggering an event call.
  * Emits `event.cancelled`, which `calls` consumes to cancel any pending/scheduled event call.

## 7. Performance & logging targets

* **Location update fan-out:** p95 < 3s (measured by Member 4).
* **Call connection time:** < 5s from join request to LiveKit room connection.
* **Privacy in logs:** Never log raw JWTs, LiveKit access tokens, exact user coordinates (`latitude`/`longitude`), or personal data in structured logs. Log only `requestId`, `eventId`, `groupId`, `sessionId`/`callId`, and status codes.

# Architecture Decision Records (ADRs)

## ADR-001: Shared JavaScript Contracts & Exact Cent Math
- **Decision:** Keep validation schemas (`contracts.js`), rule defaults (`rules.js`), HTTP/WS client (`client.js`), and integer-cent math (`expenses.js`) in `@circleup/shared` with `tsc --noEmit` (`checkJs`).
- **Rationale:** Guarantees Web, Admin, Mobile, and Fastify API share identical rounding and policy invariants.

## ADR-002: Transactional Outbox + Redis Pub/Sub for Policy Updates
- **Decision:** Commit rule mutations and `rule_events` rows in the same database transaction; publish version invalidations over Redis (`rules:invalidated`) or in-process broadcast in single-node mode.
- **Rationale:** Prevents stale rule caches across horizontally scaled API instances and triggers instant client re-fetches on WS message or reconnect.

## ADR-003: Atomic Storage Reservation & Post-Upload Verification
- **Decision:** Lock the group row (`FOR UPDATE`) during `/photos/presign` to reserve bytes before issuing upload URLs, then verify magic bytes, dimensions, and actual size with `sharp` on `/photos/confirm`.
- **Rationale:** Prevents concurrent quota bypasses and rejects spoofed or corrupt uploads before publishing thumbnails or incrementing `storage_used_bytes`.

## ADR-004: Server-Authoritative Call Deadlines & Reminder Versioning
- **Decision:** Store explicit `expires_at` on `call_sessions` and `event_version` on `event_reminders`; reconcile overdue rooms on startup and periodically, and cancel prior reminders on event edit/cancel.
- **Rationale:** Survives worker restarts without orphaned active calls or stale event notifications.

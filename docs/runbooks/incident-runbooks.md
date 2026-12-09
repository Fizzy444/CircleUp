# Incident Runbooks

## 1. Call Degradation / Room Exhaustion
- **Symptoms:** `circleup_active_calls` approaching limit, LiveKit room connection errors, or overdue rooms remaining active.
- **Diagnosis:** Check `GET /ready`, `GET /metrics` (`circleup_active_calls`), and LiveKit logs.
- **Mitigation:**
  1. Confirm overdue call reconciliation is closing expired sessions (`call.max_duration_sec`).
  2. Temporarily lower `call.max_participants` or toggle `feature.calls_enabled = false` in Admin Portal if SFU capacity is saturated.
  3. Scale ECS LiveKit tasks and verify `LIVEKIT_URL` connectivity.

## 2. Redis Outage
- **Symptoms:** `GET /ready` returns `503` (`redis: false`), cross-node WS invalidations delayed, BullMQ reminder queue paused.
- **Diagnosis:** Check ElastiCache/Redis health and API error logs.
- **Mitigation:**
  1. Restore or fail over Redis cluster (`infra/docker-compose.yml` or AWS ElastiCache).
  2. Note: DB-backed `rule_events` and `event_reminders` polling (`processDueReminders`) preserve correctness in Postgres while Redis recovers.

## 3. Storage Quota Spike / Abandoned Staging Objects
- **Symptoms:** `circleup_storage_used_bytes` growing rapidly or failed uploads leaving reservations pending.
- **Diagnosis:** Inspect `photos` table for `status = 'reserved'` vs `'published'`.
- **Mitigation:**
  1. Verify `reclaimExpiredReservations()` is running every 60s (`photos.js`).
  2. Lower `media.max_image_bytes` or `media.max_group_storage_bytes` via Admin Portal (propagates immediately).

## 4. Database Failover / Backup Restore
- **Symptoms:** `circleup_up == 0`, `GET /ready` returning `503`.
- **Diagnosis:** Check PostgreSQL primary health and connection pool saturation.
- **Mitigation:**
  1. Promote Multi-AZ standby or restore latest automated RDS snapshot (`infra/terraform/main.tf`).
  2. Verify schema startup (`db.js`) and run `node infra/backup-drill.mjs` to validate RTO/RPO.

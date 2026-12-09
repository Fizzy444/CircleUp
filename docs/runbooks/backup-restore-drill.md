# Backup & Restore Drill Log

- **Drill script:** `node infra/backup-drill.mjs`
- **Timestamp (UTC):** `2026-12-09T06:58:20.460Z`
- **Mode:** Local embedded PGlite cold-snapshot & restore into fresh database directory
- **Verified record:** Group `Drill Group` (`ccab29c8-d421-46ad-95ec-2699163cb2e1`) restored intact after simulated primary loss
- **Measured backup duration (RPO window):** `2217 ms`
- **Measured restore duration (RTO):** `2657 ms`
- **Outcome:** Passed (`ok: true`)

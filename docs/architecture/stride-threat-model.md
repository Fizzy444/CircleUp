# STRIDE Threat Model

| Threat Category | Attack Vector | Mitigation in Code | Verification |
| --- | --- | --- | --- |
| **Spoofing** | Forged JWT, expired refresh token replay, spoofed contact invite | Short-lived 15m JWTs, rotating single-use refresh tokens (`sessions`), SHA-256 invite token digests, verified contact check on addressed invites | `week1.test.js`, `week4.test.js` |
| **Tampering** | Client sends out-of-range DOB, spoofed image MIME/HTML payload, oversized payload, manipulated expense splits | Server AJV schemas (`contracts.js`), `enforceAge()`, magic-byte + `sharp` verification (`storage.js`), server-side `allocateExpense()` (`expenses.js`) | `week2.test.js`, `week4.test.js` |
| **Repudiation** | Duplicate expense/settlement submissions on retry; hidden rule changes | Idempotency keys (`idx_expenses_idempotency`, `idx_settlements_idempotency`), immutable `rule_events` audit rows with `actor` | `week2.test.js`, `moderation.js` |
| **Information Disclosure** | Cross-group IDOR on locations, photos, expenses, events, calls, or media downloads | Mandatory `groupFor(tx, gid, user)` membership check on every route; signed HMAC media URLs verified against active membership; WS broadcasts contain IDs only | `week2.test.js`, `week4.test.js` |
| **Denial of Service** | Concurrent last-seat/quota race, 10MB+ upload flood, unbounded call duration/participants | Group row `FOR UPDATE` locks, Fastify rate limiting (`@fastify/rate-limit`), strict `bodyLimit`, `call.max_participants` & `call.max_duration_sec` enforcement + overdue cleanup | `week1.test.js`, `week2.test.js`, `week3.test.js`, `week4.test.js` |
| **Elevation of Privilege** | Member calling `/admin/*`, org/region admin editing global or foreign org rules/groups | `req.user.admin` + `admin_scope` + `org`/`region` SQL filters in `moderation.js`; public registration never grants admin | `week1.test.js`, `week4.test.js` |

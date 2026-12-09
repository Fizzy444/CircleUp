# Traceability Matrix

| Requirement | API / Shared Implementation | UI Surface | Automated Test Evidence |
| --- | --- | --- | --- |
| Auth, age boundaries & rotating refresh | `apps/api/auth.js`, `packages/shared/rules.js` | `packages/shared/browser.jsx`, `apps/mobile/screen.jsx` | `apps/api/test/week1.test.js` |
| Atomic last-seat group admission & invites | `apps/api/groups.js`, `apps/api/policy.js` | `apps/web/app/member.jsx`, `apps/web/app/join/[token]/page.jsx` | `apps/api/test/week1.test.js`, `apps/api/test/services.mjs` |
| Scoped dynamic rules & live WS propagation | `apps/api/moderation.js`, `apps/api/live.js` | `apps/admin/app/page.jsx`, `packages/shared/client.js` | `apps/api/test/week1.test.js`, `apps/api/test/services.mjs`, `apps/api/test/browser.mjs` |
| Location shares, pins, stop & non-revival | `apps/api/location.js`, `apps/api/live.js` | `apps/web/app/panels.jsx`, `apps/mobile/panels.jsx` | `apps/api/test/week2.test.js`, `apps/api/test/browser.mjs` |
| Photo quota reservation, verification & thumbs | `apps/api/photos.js`, `apps/api/storage.js` | `apps/web/app/panels.jsx`, `apps/mobile/panels.jsx` | `apps/api/test/week2.test.js`, `apps/api/test/browser.mjs` |
| Integer-cent expense math & debt simplification | `packages/shared/expenses.js`, `apps/api/expenses.js` | `apps/web/app/panels.jsx`, `apps/mobile/panels.jsx` | `apps/api/test/week2.test.js`, `apps/api/test/browser.mjs` |
| Events, RSVPs & reminder invalidation | `apps/api/events.js` | `apps/web/app/calls.jsx`, `apps/mobile/calls.jsx` | `apps/api/test/week3.test.js`, `apps/api/test/browser.mjs` |
| Group calls, 8-person cap, expiry & ringing | `apps/api/calls.js`, `apps/api/notifications.js` | `apps/web/app/calls.jsx`, `apps/mobile/calls.jsx` | `apps/api/test/week3.test.js`, `apps/api/test/browser.mjs` |
| STRIDE security & client-tamper rejection | `apps/api/policy.js`, `packages/shared/contracts.js` | Server-enforced across all clients | `apps/api/test/week4.test.js` |
| Metrics, readiness & live demo verification | `apps/api/metrics.js`, `apps/api/app.js` | `/metrics`, `/ready`, `/openapi.json` | `apps/api/test/week4.test.js` |

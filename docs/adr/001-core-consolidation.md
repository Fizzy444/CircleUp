# ADR 001 — Consolidate identity, groups, rules and administration into Core

Status: accepted for Sprint 0.

Identity, authentication, group membership, policy definitions and administration share ownership and frequently require consistent authorization and audit decisions. One Core database boundary permits local foreign keys and future transactions across these closely connected domains. Separate NestJS modules retain domain ownership within Core. Stable protobuf packages remain independently versioned and are served on Core's single gRPC listener. The Gateway exposes public operations through gRPC and gRPC-Web.

The consolidation reduces network calls, duplicated actor/membership lookups and deployment overhead. Core remains independently deployable alongside Notifications, Location, Calls, Expenses, Media and Events. The trade-off is that Core's availability and scaling affect all five related capabilities. Service owners must keep Core modules cohesive and use explicit module interfaces so their boundaries remain clear.

The original eight-service initial migrations were prepared in the baseline commit and were never applied by this workspace. New databases use the combined Core initial migration. A previously provisioned database requires the controlled migration plan in [database migration](../database-migration.md).

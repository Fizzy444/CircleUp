# API contracts

`docs/openapi.yaml` is the versioned REST source of truth. Domain endpoints, including contracts in `/api/v1/auth` and `/api/v1/admin`, are planned. Only `/api/v1/health` and `/api/v1/health/identity` are implemented. The latter executes the identity service health RPC. Generate client types with `pnpm api:generate`. Clients import REST types and use configured base URLs. A physical device must use the development host LAN IP.

Use plural resource names and JSON camelCase fields; path identifiers are UUIDs. Validate bodies, parameter ranges and unknown fields at the gateway. Use 200 for reads/actions, 201 for resource creation and 204 when no response body is defined; maintain the OpenAPI contract when implementing. Paginated reads use opaque `cursor` and `limit` (default 25, max 100). Money int64 values are decimal JSON strings. Mutations accept Idempotency-Key. Every request receives a correlation UUID, propagated internally.

Errors use `{ code, message, requestId }`. Map gRPC INVALID_ARGUMENT to 400, UNAUTHENTICATED to 401, PERMISSION_DENIED to 403, NOT_FOUND to 404, ALREADY_EXISTS/ABORTED to 409, RESOURCE_EXHAUSTED to 429, UNIMPLEMENTED to 501, UNAVAILABLE to 503, DEADLINE_EXCEEDED to 504, INTERNAL to 500. Health demo emits Nest's default exception shape until standardized error handling is implemented.

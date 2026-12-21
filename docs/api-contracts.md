# Public gRPC contracts

Versioned Protocol Buffers under `packages/proto` define the public and internal interfaces. Generate native gRPC and gRPC-Web TypeScript clients together with `pnpm proto:generate`.

| Service | Public implemented RPCs |
|---|---|
| `common.v1.HealthService` | `Check` |
| `identity.v1.IdentityService` | `RegisterUser` |
| `identity.v1.EmailVerificationService` | `RequestVerification`, `VerifyEmail` |
| `identity.v1.LoginService` | `Login`, `RefreshSession` |
| `gateway.v1.BrowserSessionService` | `SignIn`, `Renew` (HTTP-only browser cookies) |

The Gateway accepts binary gRPC-Web at port 3000 and native gRPC over HTTP/2 at port 50050 in local development. Browser and Expo clients use generated gRPC-Web clients. A physical device uses the host LAN address. Browser cookie RPCs require an allowlisted Origin and return only a sign-in status. Token RPCs return access and refresh tokens for native clients.

The Gateway forwards public operations to their owning service via native gRPC and propagates a generated request ID. Other planned domain RPCs remain unimplemented. Internal notification-delivery RPCs are private to the service network.

Use protocol-native gRPC status codes such as INVALID_ARGUMENT, UNAUTHENTICATED, PERMISSION_DENIED, NOT_FOUND, ALREADY_EXISTS, RESOURCE_EXHAUSTED, UNIMPLEMENTED, UNAVAILABLE and DEADLINE_EXCEEDED. Preserve Protobuf field numbers and use additive changes. For browser CORS configure `GATEWAY_ALLOWED_ORIGINS`. In production, serve the web and Gateway over HTTPS on the same site so same-site cookies can accompany gRPC-Web requests. The existing HTTP health route is retained only as an infrastructure probe.

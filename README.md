# CircleUp | Sprint 0

CircleUp is a TypeScript monorepo containing seven independently runnable NestJS services, a gRPC and gRPC-Web gateway, Next.js web and admin shells, and an Expo mobile shell. This sprint establishes the shared foundation and reserves domain implementation for the four members.

- [Development setup](docs/development-setup.md)
- [Architecture](docs/architecture.md)
- [Service ownership](docs/service-ownership.md)
- [Database design and ER diagrams](docs/database-design.md)
- [gRPC contracts](docs/grpc-contracts.md)
- [Public gRPC contracts](docs/api-contracts.md)
- [Authentication standard](docs/authentication-standard.md)
- [Event contracts](docs/event-contracts.md)
- [Realtime contracts](docs/realtime-contracts.md)
- [Git workflow](docs/git-workflow.md)
- [Coding standards](docs/coding-standards.md)
- [Core consolidation decision](docs/adr/001-core-consolidation.md)
- [Existing development database migration](docs/database-migration.md)

`services/` contains `core`, `notifications`, `location`, `calls`, `expenses`, `media` and `events`. The gRPC gateway lives in `apps/gateway` alongside web, admin and mobile clients. Shared contracts and utilities live in `packages/`.

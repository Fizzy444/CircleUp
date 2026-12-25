# Service ownership

| Service | Owner | Database | gRPC address (host development) |
|---|---|---|---|
| core | Member 1 | core_db | localhost:50051 |
| notifications | Member 1 | notifications_db | localhost:50053 |
| location | Member 2 | location_db | localhost:50054 |
| calls | Member 2 | calls_db | localhost:50055 |
| expenses | Member 3 | expenses_db | localhost:50056 |
| media | Member 3 | media_db | localhost:50057 |
| events | Member 3 | events_db | localhost:50058 |

Members own matching gateway and frontend feature directories. Member 4 owns tests, infrastructure, Docker, CI/CD, security scanning, monitoring and deployment. Shared contracts require affected owners’ review. Gateway gRPC-Web 3000 and native gRPC 50050, web 3001, admin 3002, Expo Metro 8081, PostgreSQL 5432 and Redis 6379.

Core serves identity, groups, rules and admin packages through `CORE_GRPC_ADDRESS`. Port 50052 is retired; the six remaining domain services retain their ports.

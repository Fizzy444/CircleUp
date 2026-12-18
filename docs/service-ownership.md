# Service ownership

| Service | Owner | gRPC address (host development) |
|---|---|---|
| identity-groups | Member 1 | localhost:50051 |
| rules-admin | Member 1 | localhost:50052 |
| notifications | Member 1 | localhost:50053 |
| location | Member 2 | localhost:50054 |
| calls | Member 2 | localhost:50055 |
| expenses | Member 3 | localhost:50056 |
| media | Member 3 | localhost:50057 |
| events | Member 3 | localhost:50058 |

Members own matching gateway and frontend feature directories. Member 4 owns tests, infrastructure, Docker, CI/CD, security scanning, monitoring and deployment. Shared contracts require affected owners’ review. Gateway HTTP 3000, web 3001, admin 3002, Expo Metro 8081, PostgreSQL 5432 and Redis 6379.

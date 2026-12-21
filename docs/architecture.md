# Architecture

```mermaid
flowchart TD
  Web --> Gateway
  Admin --> Gateway
  Mobile --> Gateway
  Gateway --> Core
  Gateway --> Notifications
  Gateway --> Location
  Gateway --> Calls
  Gateway --> Expenses
  Gateway --> Media
  Gateway --> Events
  Core --> CoreDB[(core_db)]
  Notifications --> NotificationsDB[(notifications_db)]
  Location --> LocationDB[(location_db)]
  Calls --> CallsDB[(calls_db)]
  Expenses --> ExpensesDB[(expenses_db)]
  Media --> MediaDB[(media_db)]
  Events --> EventsDB[(events_db)]
  Notifications -. gRPC .-> Core
  Location -. gRPC .-> Core
  Calls -. gRPC .-> Core
  Expenses -. gRPC .-> Core
  Media -. gRPC .-> Core
  Events -. gRPC .-> Core
```

Browser and Expo clients speak binary gRPC-Web to the Gateway, which also exposes native gRPC over HTTP/2. Seven NestJS services own their persistence and expose gRPC contracts. Core hosts identity, groups, rules and administration RPCs on one address. Core modules use local NestJS dependencies for internal coordination. Other services access Core through gRPC and enforce applicable rules in their own business operations. Redis/BullMQ is reserved for future asynchronous delivery and caching. Object storage and LiveKit remain future integrations. Shared packages contain contracts and infrastructure-neutral types.

## Core module structure

```text
services/core/
  src/
    auth/           Session and verification contracts
    users/          Identity and profiles
    groups/         Groups and memberships
    invitations/    Group invitations
    rules/          Rule definitions and versions
    admin/          Administration entry points
    moderation/     Reports and moderation actions
    audit/          Audit records
    app.module.ts
    main.ts
  prisma/
    schema.prisma
    migrations/
```

See [ADR 001](adr/001-core-consolidation.md) for the service-boundary decision.

# Architecture

```mermaid
flowchart TD
  Web --> Gateway
  Admin --> Gateway
  Mobile --> Gateway
  Gateway --> IdentityGroups
  Gateway --> RulesAdmin
  Gateway --> Notifications
  Gateway --> Location
  Gateway --> Calls
  Gateway --> Expenses
  Gateway --> Media
  Gateway --> Events
  IdentityGroups --> IdentityDB[(identity_groups)]
  RulesAdmin --> RulesDB[(rules_admin)]
  Notifications --> NotificationsDB[(notifications)]
  Location --> LocationDB[(location)]
  Calls --> CallsDB[(calls)]
  Expenses --> ExpensesDB[(expenses)]
  Media --> MediaDB[(media)]
  Events --> EventsDB[(events)]
```

Clients speak versioned REST to the gateway. Each NestJS service owns its persistence and exposes gRPC contracts; internal communication uses configured addresses, never direct database access. Redis/BullMQ is reserved for future asynchronous delivery. Object storage and LiveKit remain future integrations. Shared packages contain contracts and infrastructure-neutral types. No service imports another service's implementation.

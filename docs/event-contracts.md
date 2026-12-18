# Event contracts

Use the discriminated DomainEvent union in `packages/common/src/events.ts`. Each event has version 1, unique eventId, UTC occurredAt, requestId and typed payload. Deliveries are at least once, so consumers deduplicate by eventId; producer transaction/outbox and retry policy will be implemented later.

| Event | Producer | Intended consumers | Payload |
|---|---|---|---|
| `user.created` | identity-groups | notifications, rules-admin | userId |
| `group.member.joined` | identity-groups | notifications, location | groupId userId |
| `group.member.removed` | identity-groups | notifications, location, calls | groupId userId |
| `group.deleted` | identity-groups | location, calls, expenses, media, events | groupId |
| `rules.updated` | rules-admin | gateway and affected domain services | ruleId versionId |
| `call.started` | calls | notifications | callId groupId |
| `call.ended` | calls | notifications | callId groupId |
| `media.upload.completed` | media | notifications | assetId groupId uploaderId |
| `event.created` | events | notifications | eventId groupId |
| `event.cancelled` | events | notifications, calls | eventId groupId |
| `notification.requested` | any domain | notifications | userId templateKey deduplicationKey |

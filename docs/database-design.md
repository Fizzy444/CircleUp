# Database design

Each service owns its database, credentials and migration history. Generate its Prisma client into the service-local `generated/prisma` directory. This prevents different schemas from overwriting a shared client in the workspace dependency store. UUIDs use Prisma-generated UUID values. All instants use PostgreSQL timestamptz and UTC serialization. Date of birth is a date. External references are scalar UUIDs and have no foreign keys. Local relations explicitly cascade dependent data, restrict history or ownership removal, or clear optional references.

Core owns user, group, membership, invitation, report, moderation, rule and version IDs; region and organization IDs are registration scope identifiers maintained by the identity domain pending a dedicated directory. Notifications owns notification IDs; location owns session and pin IDs; calls owns call IDs; expenses owns expense and settlement IDs; media owns album, asset and upload IDs; events owns event IDs.

Rule precedence is organization > region > global. Scope keys are canonical UUID strings for scoped values and `global` for global values. Rule definitions specify BOOLEAN, INTEGER, STRING or JSON. Age limits, group size, storage bytes, call duration seconds and participant limits are nonnegative integers; feature toggles are booleans. Write rule values and versions atomically.

| Rule key | Data type and unit |
|---|---|
| `registration.minAge` | INTEGER, completed years |
| `groups.joinMinAge` | INTEGER, completed years |
| `groups.minSize` / `groups.maxSize` | INTEGER, members |
| `features.<name>.enabled` | BOOLEAN |
| `media.maxImageBytes` | INTEGER, bytes |
| `media.groupStorageQuotaBytes` | INTEGER, bytes |
| `calls.maxParticipants` | INTEGER, participants |
| `calls.maxDurationSeconds` | INTEGER, seconds |

Future Core rules caching uses Redis keyed by the canonical region/organization scope and rule-set version. Core will invalidate affected scope entries after a committed rule update, emit `rules.updated` carrying the rule and version IDs, and enforce a short TTL to bound stale decisions. Global updates invalidate all dependent effective scope entries; regional updates invalidate the region's dependent organizations. Domain services will fetch effective rules through Core and apply them at the point of each business operation. They must not bypass rule checks because the cache is unavailable. A rule update must validate its data type and scope, preserve history, and prevent inconsistent minimum/maximum values.

The Core database uses local user foreign keys for rule authors, report authors, moderators and optional audit actors. The latter is cleared if the user is removed; the other records retain their author through restricted deletion. All six external services retain scalar user/group references and the original model definitions and migrations.

Application constraints include normalized unique email, age eligibility, group owner membership and role, expiry and atomic invitation usage, membership authorization, rule value type and scope, currency ISO 4217 validation, exact sum of expense shares and percentage basis points, immutable revision snapshots with money as decimal strings, album/group consistency, quota reservation concurrency, single active location session expiry, and reminder cancellation when events cancel. Status transitions, temporal ordering of session/call timestamps, external ID existence and idempotency payload equality require service validation. Location reads must exclude expired sessions and pins; clean expired data and retain only latest position per session. The SQL migration computes PostGIS geography from validated coordinates and creates GiST indexes plus partial uniqueness for active sharing and call membership. Prisma does not model these indexes or generated geography columns; maintain them in SQL migrations. Do not insert or update `position` directly.

## Core

```mermaid
erDiagram
    User {
      uuid id PK
      string email UK
      string passwordHash
      datetime dateOfBirth
      enum status
      enum role
      uuid regionId
      uuid organizationId
      datetime createdAt
      datetime updatedAt
    }
    UserProfile {
      uuid id PK
      uuid userId FK
      string displayName
      string avatarKey
      datetime createdAt
      datetime updatedAt
    }
    User ||--o| UserProfile : user
    UserSession {
      uuid id PK
      uuid userId FK
      string refreshTokenHash UK
      datetime expiresAt
      datetime revokedAt
      datetime createdAt
      datetime updatedAt
    }
    User ||--o{ UserSession : user
    ConsumedRefreshToken {
      uuid id PK
      uuid sessionId FK
      string tokenHash UK
      datetime consumedAt
    }
    UserSession ||--o{ ConsumedRefreshToken : session
    VerificationToken {
      uuid id PK
      uuid userId FK
      string tokenHash UK
      enum purpose
      datetime expiresAt
      datetime usedAt
      datetime createdAt
      datetime updatedAt
    }
    User ||--o{ VerificationToken : user
    Group {
      uuid id PK
      string name
      uuid ownerId FK
      datetime createdAt
      datetime updatedAt
    }
    User ||--o{ Group : owner
    GroupMembership {
      uuid id PK
      uuid groupId FK
      uuid userId FK
      enum role
      datetime createdAt
      datetime updatedAt
    }
    Group ||--o{ GroupMembership : group
    User ||--o{ GroupMembership : user
    GroupInvitation {
      uuid id PK
      uuid groupId FK
      uuid createdById FK
      string tokenHash UK
      datetime expiresAt
      int usageLimit
      int usageCount
      datetime createdAt
      datetime updatedAt
    }
    Group ||--o{ GroupInvitation : group
    User ||--o{ GroupInvitation : creator
    RuleDefinition {
      uuid id PK
      string key UK
      enum dataType
      string description
      datetime createdAt
      datetime updatedAt
    }
    RuleValue {
      uuid id PK
      uuid definitionId FK
      enum scope
      string scopeKey
      json value
      datetime createdAt
      datetime updatedAt
    }
    User ||--o{ RuleVersion : changedBy
    User o|--o{ AuditLog : actor
    User ||--o{ Report : reporter
    User ||--o{ ModerationAction : moderator
    RuleDefinition ||--o{ RuleValue : definition
    RuleVersion {
      uuid id PK
      uuid ruleValueId FK
      int version
      json value
      uuid changedById FK
      datetime createdAt
      datetime updatedAt
    }
    RuleValue ||--o{ RuleVersion : ruleValue
    AuditLog {
      uuid id PK
      uuid actorId FK
      string action
      string resourceType
      uuid resourceId
      json details
      datetime createdAt
      datetime updatedAt
    }
    Report {
      uuid id PK
      uuid reporterId FK
      string targetType
      uuid targetId
      string reason
      enum status
      datetime createdAt
      datetime updatedAt
    }
    ModerationAction {
      uuid id PK
      uuid reportId FK
      uuid moderatorId FK
      string action
      string reason
      datetime createdAt
      datetime updatedAt
    }
    Report ||--o{ ModerationAction : report
```

## notifications

```mermaid
erDiagram
    DeviceToken {
      uuid id PK
      uuid userId
      string token UK
      string platform
      datetime revokedAt
      datetime createdAt
      datetime updatedAt
    }
    Notification {
      uuid id PK
      uuid userId
      string templateKey
      json payload
      string deduplicationKey UK
      datetime readAt
      datetime createdAt
      datetime updatedAt
    }
    NotificationPreference {
      uuid id PK
      uuid userId
      enum channel
      string category
      boolean enabled
      datetime createdAt
      datetime updatedAt
    }
    NotificationDelivery {
      uuid id PK
      uuid notificationId FK
      enum channel
      string destinationRef
      enum status
      int attempts
      datetime nextAttemptAt
      datetime createdAt
      datetime updatedAt
    }
    Notification ||--o{ NotificationDelivery : notification
```

## location

```mermaid
erDiagram
    LocationSharingSession {
      uuid id PK
      uuid groupId
      uuid userId
      datetime expiresAt
      enum status
      datetime createdAt
      datetime updatedAt
    }
    CurrentLocation {
      uuid id PK
      uuid sessionId FK
      float latitude
      float longitude
      geography position
      datetime createdAt
      datetime updatedAt
    }
    LocationSharingSession ||--o| CurrentLocation : session
    MapPin {
      uuid id PK
      uuid groupId
      uuid creatorId
      string label
      float latitude
      float longitude
      geography position
      datetime expiresAt
      datetime createdAt
      datetime updatedAt
    }
```

## calls

```mermaid
erDiagram
    Call {
      uuid id PK
      uuid groupId
      uuid eventId
      uuid createdById
      string roomId UK
      enum type
      enum status
      datetime endedAt
      datetime createdAt
      datetime updatedAt
    }
    CallParticipant {
      uuid id PK
      uuid callId FK
      uuid userId
      datetime joinedAt
      datetime leftAt
      datetime createdAt
      datetime updatedAt
    }
    Call ||--o{ CallParticipant : call
```

## expenses

```mermaid
erDiagram
    Expense {
      uuid id PK
      uuid groupId
      uuid payerId
      uuid createdById
      string description
      bigint amountMinor
      string currency
      enum splitType
      string idempotencyKey
      datetime deletedAt
      datetime createdAt
      datetime updatedAt
    }
    ExpenseShare {
      uuid id PK
      uuid expenseId FK
      uuid userId
      bigint amountMinor
      int percentageBasisPoints
      datetime createdAt
      datetime updatedAt
    }
    Expense ||--o{ ExpenseShare : expense
    ExpenseSettlement {
      uuid id PK
      uuid groupId
      uuid payerId
      uuid recipientId
      bigint amountMinor
      string currency
      string idempotencyKey
      datetime createdAt
      datetime updatedAt
    }
    ExpenseRevision {
      uuid id PK
      uuid expenseId FK
      int version
      uuid actorId
      enum action
      json snapshot
      datetime createdAt
      datetime updatedAt
    }
    Expense ||--o{ ExpenseRevision : expense
```

## media

```mermaid
erDiagram
    Album {
      uuid id PK
      uuid groupId
      uuid creatorId
      string name
      datetime createdAt
      datetime updatedAt
    }
    MediaAsset {
      uuid id PK
      uuid groupId
      uuid uploaderId
      uuid albumId FK
      string objectKey UK
      string filename
      string contentType
      bigint sizeBytes
      string thumbnailKey
      datetime createdAt
      datetime updatedAt
    }
    Album o|--o{ MediaAsset : album
    UploadSession {
      uuid id PK
      uuid groupId
      uuid uploaderId
      string objectKey UK
      bigint expectedBytes
      enum status
      datetime expiresAt
      uuid assetId FK
      datetime createdAt
      datetime updatedAt
    }
    MediaAsset o|--o| UploadSession : asset
    StorageQuotaReservation {
      uuid id PK
      uuid uploadId FK
      uuid groupId
      bigint sizeBytes
      enum status
      datetime expiresAt
      datetime createdAt
      datetime updatedAt
    }
    UploadSession ||--o| StorageQuotaReservation : upload
```

## events

```mermaid
erDiagram
    Event {
      uuid id PK
      uuid groupId
      uuid creatorId
      string title
      string description
      datetime startsAt
      datetime endsAt
      string location
      enum status
      datetime cancelledAt
      datetime createdAt
      datetime updatedAt
    }
    EventRSVP {
      uuid id PK
      uuid eventId FK
      uuid userId
      enum response
      datetime createdAt
      datetime updatedAt
    }
    Event ||--o{ EventRSVP : event
    EventReminder {
      uuid id PK
      uuid eventId FK
      uuid userId
      datetime scheduledAt
      enum status
      datetime createdAt
      datetime updatedAt
    }
    Event ||--o{ EventReminder : event
```

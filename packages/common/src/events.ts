import type { UUID } from './identifiers';
export interface EventPayloads {
  'user.created': { userId: UUID };
  'group.member.joined': { groupId: UUID; userId: UUID };
  'group.member.removed': { groupId: UUID; userId: UUID };
  'group.deleted': { groupId: UUID };
  'rules.updated': { ruleId: UUID; versionId: UUID };
  'call.started': { callId: UUID; groupId: UUID };
  'call.ended': { callId: UUID; groupId: UUID };
  'media.upload.completed': { assetId: UUID; groupId: UUID; uploaderId: UUID };
  'event.created': { eventId: UUID; groupId: UUID };
  'event.cancelled': { eventId: UUID; groupId: UUID };
  'notification.requested': { userId: UUID; templateKey: string; deduplicationKey: string };
}
export type DomainEvent = { [K in keyof EventPayloads]: { name: K; version: 1; eventId: UUID; occurredAt: string; requestId: UUID; payload: EventPayloads[K] } }[keyof EventPayloads];

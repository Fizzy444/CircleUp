import { GrpcAppError, hasRole, isUuid, type ActorContext, type UUID } from '@circleup/common';

export type NotificationChannel = 'PUSH' | 'EMAIL' | 'SMS';

export const NOTIFICATION_CHANNELS = ['PUSH', 'EMAIL', 'SMS'] as const satisfies readonly NotificationChannel[];

export const NOTIFICATION_CATEGORIES = [
  'safety',
  'location',
  'calls',
  'events',
  'expenses',
  'media',
  'groups',
  'system',
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

const CATEGORY_SET = new Set<string>(NOTIFICATION_CATEGORIES);

export const GUARDIAN_AUTHORIZER = Symbol('CIRCLEUP_GUARDIAN_AUTHORIZER');

/**
 * Pluggable authorization port for guardian lock management.
 * Defaults to ADMIN/MODERATOR until the Guardian relationship service (CU-072) is available.
 */
export interface GuardianAuthorizationPort {
  canManageGuardianLock(actor: ActorContext, targetUserId: UUID): Promise<boolean> | boolean;
}

export class DefaultGuardianAuthorizer implements GuardianAuthorizationPort {
  canManageGuardianLock(actor: ActorContext, _targetUserId: UUID): boolean {
    return hasRole(actor, 'ADMIN', 'MODERATOR');
  }
}

export function parseProtoChannel(value: unknown, requestId?: UUID): NotificationChannel {
  if (value === 'CHANNEL_PUSH' || value === 'PUSH' || value === 1) return 'PUSH';
  if (value === 'CHANNEL_EMAIL' || value === 'EMAIL' || value === 2) return 'EMAIL';
  if (value === 'CHANNEL_SMS' || value === 'SMS' || value === 3) return 'SMS';
  throw GrpcAppError.invalidArgument('A valid notification channel (PUSH, EMAIL, SMS) is required.', requestId);
}

export function toProtoChannelNumber(channel: NotificationChannel): number {
  switch (channel) {
    case 'PUSH':
      return 1;
    case 'EMAIL':
      return 2;
    case 'SMS':
      return 3;
  }
}

export function parseCategory(value: unknown, requestId?: UUID): NotificationCategory {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('A valid notification category is required.', requestId);
  }
  const normalized = value.trim().toLowerCase();
  if (!CATEGORY_SET.has(normalized)) {
    throw GrpcAppError.invalidArgument(
      `Unsupported notification category. Allowed values: ${NOTIFICATION_CATEGORIES.join(', ')}.`,
      requestId,
    );
  }
  return normalized as NotificationCategory;
}

export function parseUserUuid(value: unknown, fieldName: string, requestId?: UUID): UUID {
  if (!isUuid(value)) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.toLowerCase();
}

import { GrpcAppError, isUuid, type UUID } from '@circleup/common';

export type GuardianLinkStatusValue = 'PENDING' | 'ACTIVE' | 'DECLINED' | 'REVOKED';
export type ConsentScopeValue = 'ACCOUNT' | 'GROUPS' | 'LOCATION' | 'CALLS' | 'MEDIA' | 'NOTIFICATIONS';

export const GuardianLinkStatusProto = {
  UNSPECIFIED: 0,
  PENDING: 1,
  ACTIVE: 2,
  DECLINED: 3,
  REVOKED: 4,
} as const;

export const ConsentScopeProto = {
  UNSPECIFIED: 0,
  ACCOUNT: 1,
  GROUPS: 2,
  LOCATION: 3,
  CALLS: 4,
  MEDIA: 5,
  NOTIFICATIONS: 6,
} as const;

export function toProtoLinkStatus(value: GuardianLinkStatusValue): number {
  return GuardianLinkStatusProto[value];
}

export function fromProtoLinkStatus(value: unknown, requestId: UUID): GuardianLinkStatusValue | undefined {
  if (value === undefined || value === null || value === 0 || value === '') return undefined;
  if (value === GuardianLinkStatusProto.PENDING || value === 'GUARDIAN_LINK_STATUS_PENDING' || value === 'PENDING') {
    return 'PENDING';
  }
  if (value === GuardianLinkStatusProto.ACTIVE || value === 'GUARDIAN_LINK_STATUS_ACTIVE' || value === 'ACTIVE') {
    return 'ACTIVE';
  }
  if (value === GuardianLinkStatusProto.DECLINED || value === 'GUARDIAN_LINK_STATUS_DECLINED' || value === 'DECLINED') {
    return 'DECLINED';
  }
  if (value === GuardianLinkStatusProto.REVOKED || value === 'GUARDIAN_LINK_STATUS_REVOKED' || value === 'REVOKED') {
    return 'REVOKED';
  }
  throw GrpcAppError.invalidArgument('Invalid guardian link status.', requestId);
}

export function toProtoConsentScope(value: ConsentScopeValue): number {
  return ConsentScopeProto[value];
}

export function fromProtoConsentScope(value: unknown, requestId: UUID): ConsentScopeValue {
  if (value === ConsentScopeProto.ACCOUNT || value === 'CONSENT_SCOPE_ACCOUNT' || value === 'ACCOUNT') return 'ACCOUNT';
  if (value === ConsentScopeProto.GROUPS || value === 'CONSENT_SCOPE_GROUPS' || value === 'GROUPS') return 'GROUPS';
  if (value === ConsentScopeProto.LOCATION || value === 'CONSENT_SCOPE_LOCATION' || value === 'LOCATION') return 'LOCATION';
  if (value === ConsentScopeProto.CALLS || value === 'CONSENT_SCOPE_CALLS' || value === 'CALLS') return 'CALLS';
  if (value === ConsentScopeProto.MEDIA || value === 'CONSENT_SCOPE_MEDIA' || value === 'MEDIA') return 'MEDIA';
  if (
    value === ConsentScopeProto.NOTIFICATIONS ||
    value === 'CONSENT_SCOPE_NOTIFICATIONS' ||
    value === 'NOTIFICATIONS'
  ) {
    return 'NOTIFICATIONS';
  }
  throw GrpcAppError.invalidArgument('Invalid consent scope.', requestId);
}

export function parseUuid(value: unknown, fieldName: string, requestId: UUID): UUID {
  if (!isUuid(value)) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.toLowerCase();
}

export function parseRelationship(value: unknown, requestId: UUID): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('Relationship is required.', requestId);
  }
  const trimmed = value.trim().toUpperCase();
  if (trimmed.length < 2 || trimmed.length > 40) {
    throw GrpcAppError.invalidArgument('Relationship must be between 2 and 40 characters.', requestId);
  }
  return trimmed;
}

export function parsePolicyVersion(value: unknown, requestId: UUID): string {
  if (typeof value !== 'string') {
    throw GrpcAppError.invalidArgument('policyVersion is required.', requestId);
  }
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > 40) {
    throw GrpcAppError.invalidArgument('policyVersion must be between 1 and 40 characters.', requestId);
  }
  return trimmed;
}

export function toProtoTimestamp(date: Date): { seconds: number; nanos: number } {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

export function completedYears(birthDate: Date, now = new Date()): number {
  let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
  if (
    now.getUTCMonth() < birthDate.getUTCMonth() ||
    (now.getUTCMonth() === birthDate.getUTCMonth() && now.getUTCDate() < birthDate.getUTCDate())
  ) {
    age--;
  }
  return age;
}

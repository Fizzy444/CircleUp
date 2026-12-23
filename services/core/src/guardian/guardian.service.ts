import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  createDomainEvent,
  GrpcAppError,
  hasRole,
  isUuid,
  type ActorContext,
  type EventPublisher,
} from '@circleup/common';
import { Prisma, PrismaClient } from '../../generated/prisma';
import { EVENT_PUBLISHER } from '../events/events.module';
import {
  completedYears,
  fromProtoConsentScope,
  fromProtoLinkStatus,
  parsePolicyVersion,
  parseRelationship,
  parseUuid,
  toProtoConsentScope,
  toProtoLinkStatus,
  toProtoTimestamp,
  type ConsentScopeValue,
  type GuardianLinkStatusValue,
} from './guardian.types';

const ADULT_AGE = 18;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface GuardianLinkRow {
  id: string;
  guardianUserId: string;
  wardUserId: string;
  status: GuardianLinkStatusValue;
  requestedById: string;
  relationship: string;
  verifiedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface ConsentRow {
  id: string;
  linkId: string;
  scope: ConsentScopeValue;
  granted: boolean;
  policyVersion: string;
  recordedById: string;
  recordedAt: Date;
  revokedAt: Date | null;
}

function mapLink(row: GuardianLinkRow) {
  return {
    linkId: row.id,
    guardianUserId: row.guardianUserId,
    wardUserId: row.wardUserId,
    status: toProtoLinkStatus(row.status),
    requestedById: row.requestedById,
    relationship: row.relationship,
    createdAt: toProtoTimestamp(row.createdAt),
    updatedAt: toProtoTimestamp(row.updatedAt),
    ...(row.verifiedAt ? { verifiedAt: toProtoTimestamp(row.verifiedAt) } : {}),
    ...(row.revokedAt ? { revokedAt: toProtoTimestamp(row.revokedAt) } : {}),
  };
}

function mapConsent(row: ConsentRow) {
  return {
    consentId: row.id,
    linkId: row.linkId,
    scope: toProtoConsentScope(row.scope),
    granted: row.granted,
    policyVersion: row.policyVersion,
    recordedById: row.recordedById,
    recordedAt: toProtoTimestamp(row.recordedAt),
    ...(row.revokedAt ? { revokedAt: toProtoTimestamp(row.revokedAt) } : {}),
  };
}

@Injectable()
export class GuardianService implements OnModuleDestroy {
  private readonly logger = new Logger(GuardianService.name);

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(EVENT_PUBLISHER) private readonly events: EventPublisher,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  private async notifyUser(userId: string, templateKey: string, dedupKey: string, requestId: string): Promise<void> {
    await this.events
      .publish(
        createDomainEvent('notification.requested', { userId, templateKey, deduplicationKey: dedupKey }, { requestId }),
      )
      .catch(err => {
        const message = err instanceof Error ? err.message : 'unknown error';
        this.logger.warn(JSON.stringify({ msg: 'guardian_notification_failed', templateKey, error: message }));
      });
  }

  async requestGuardianLink(input: Record<string, unknown>, actor: ActorContext) {
    const relationship = parseRelationship(input.relationship, actor.requestId);
    const guardianUserIdInput =
      typeof input.guardianUserId === 'string' && input.guardianUserId.trim() ? input.guardianUserId.trim() : undefined;
    const guardianEmailInput =
      typeof input.guardianEmail === 'string' && input.guardianEmail.trim()
        ? input.guardianEmail.trim().toLowerCase()
        : undefined;

    if (!guardianUserIdInput && !guardianEmailInput) {
      throw GrpcAppError.invalidArgument('Provide guardianUserId or guardianEmail.', actor.requestId);
    }
    if (guardianUserIdInput && !isUuid(guardianUserIdInput)) {
      throw GrpcAppError.invalidArgument('guardianUserId must be a valid UUID.', actor.requestId);
    }
    if (guardianEmailInput && !EMAIL_PATTERN.test(guardianEmailInput)) {
      throw GrpcAppError.invalidArgument('Enter a valid guardian email address.', actor.requestId);
    }

    const guardian = await this.db.user.findUnique({
      where: guardianUserIdInput ? { id: guardianUserIdInput.toLowerCase() } : { email: guardianEmailInput! },
      select: { id: true, status: true, dateOfBirth: true },
    });
    if (!guardian || guardian.status !== 'ACTIVE') {
      throw GrpcAppError.notFound('Active guardian account not found.', actor.requestId);
    }
    if (guardian.id === actor.userId) {
      throw GrpcAppError.invalidArgument('You cannot link yourself as your own guardian.', actor.requestId);
    }
    if (completedYears(guardian.dateOfBirth) < ADULT_AGE) {
      throw GrpcAppError.failedPrecondition('A guardian account must belong to an adult (18+).', actor.requestId);
    }

    const existing = await this.db.guardianLink.findUnique({
      where: { guardianUserId_wardUserId: { guardianUserId: guardian.id, wardUserId: actor.userId } },
    });
    if (existing && (existing.status === 'PENDING' || existing.status === 'ACTIVE')) {
      throw GrpcAppError.alreadyExists('A guardian link already exists between these accounts.', actor.requestId);
    }

    const link = await this.db.$transaction(async tx => {
      const saved = existing
        ? await tx.guardianLink.update({
            where: { id: existing.id },
            data: {
              status: 'PENDING',
              requestedById: actor.userId,
              relationship,
              verifiedAt: null,
              revokedAt: null,
            },
          })
        : await tx.guardianLink.create({
            data: {
              guardianUserId: guardian.id,
              wardUserId: actor.userId,
              status: 'PENDING',
              requestedById: actor.userId,
              relationship,
            },
          });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GUARDIAN_LINK_REQUESTED',
          resourceType: 'GuardianLink',
          resourceId: saved.id,
          details: { guardianUserId: guardian.id, wardUserId: actor.userId, relationship } as Prisma.InputJsonValue,
        },
      });
      return saved;
    });

    await this.notifyUser(guardian.id, 'notification.generic', `guardian-link-req:${link.id}`, actor.requestId);

    this.logger.log(JSON.stringify({ msg: 'guardian_link_requested', linkId: link.id, requestId: actor.requestId }));
    return { link: mapLink(link as GuardianLinkRow) };
  }

  async respondGuardianLink(input: Record<string, unknown>, actor: ActorContext) {
    const linkId = parseUuid(input.linkId, 'linkId', actor.requestId);
    if (typeof input.accept !== 'boolean') {
      throw GrpcAppError.invalidArgument('accept must be a boolean.', actor.requestId);
    }
    const now = new Date();

    const link = await this.db.guardianLink.findUnique({ where: { id: linkId } });
    if (!link) throw GrpcAppError.notFound('Guardian link not found.', actor.requestId);
    if (link.guardianUserId !== actor.userId) {
      throw GrpcAppError.permissionDenied('Only the designated guardian can respond to this request.', actor.requestId);
    }
    if (link.status !== 'PENDING') {
      throw GrpcAppError.failedPrecondition(`Cannot respond to a guardian link in status ${link.status}.`, actor.requestId);
    }

    const nextStatus: GuardianLinkStatusValue = input.accept ? 'ACTIVE' : 'DECLINED';
    const updated = await this.db.$transaction(async tx => {
      const saved = await tx.guardianLink.update({
        where: { id: link.id },
        data: {
          status: nextStatus,
          ...(input.accept ? { verifiedAt: now } : {}),
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: input.accept ? 'GUARDIAN_LINK_ACCEPTED' : 'GUARDIAN_LINK_DECLINED',
          resourceType: 'GuardianLink',
          resourceId: link.id,
          details: { wardUserId: link.wardUserId, status: nextStatus } as Prisma.InputJsonValue,
        },
      });
      return saved;
    });

    await this.notifyUser(
      link.wardUserId,
      'notification.generic',
      `guardian-link-resp:${link.id}:${nextStatus}`,
      actor.requestId,
    );

    this.logger.log(JSON.stringify({ msg: 'guardian_link_responded', linkId: link.id, status: nextStatus, requestId: actor.requestId }));
    return { link: mapLink(updated as GuardianLinkRow) };
  }

  async revokeGuardianLink(input: Record<string, unknown>, actor: ActorContext) {
    const linkId = parseUuid(input.linkId, 'linkId', actor.requestId);
    const now = new Date();

    const link = await this.db.guardianLink.findUnique({ where: { id: linkId } });
    if (!link) throw GrpcAppError.notFound('Guardian link not found.', actor.requestId);

    const isParty = link.guardianUserId === actor.userId || link.wardUserId === actor.userId;
    if (!isParty && !hasRole(actor, 'ADMIN')) {
      throw GrpcAppError.permissionDenied('You do not have permission to revoke this guardian link.', actor.requestId);
    }
    if (link.status === 'REVOKED' || link.status === 'DECLINED') {
      return { link: mapLink(link as GuardianLinkRow) };
    }

    const updated = await this.db.$transaction(async tx => {
      const saved = await tx.guardianLink.update({
        where: { id: link.id },
        data: { status: 'REVOKED', revokedAt: now },
      });
      await tx.consentRecord.updateMany({
        where: { linkId: link.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'GUARDIAN_LINK_REVOKED',
          resourceType: 'GuardianLink',
          resourceId: link.id,
          details: { previousStatus: link.status } as Prisma.InputJsonValue,
        },
      });
      return saved;
    });

    this.logger.log(JSON.stringify({ msg: 'guardian_link_revoked', linkId: link.id, requestId: actor.requestId }));
    return { link: mapLink(updated as GuardianLinkRow) };
  }

  async recordConsent(input: Record<string, unknown>, actor: ActorContext) {
    const linkId = parseUuid(input.linkId, 'linkId', actor.requestId);
    const scope = fromProtoConsentScope(input.scope, actor.requestId);
    if (typeof input.granted !== 'boolean') {
      throw GrpcAppError.invalidArgument('granted must be a boolean.', actor.requestId);
    }
    const policyVersion = parsePolicyVersion(input.policyVersion, actor.requestId);
    const now = new Date();

    const link = await this.db.guardianLink.findUnique({ where: { id: linkId } });
    if (!link) throw GrpcAppError.notFound('Guardian link not found.', actor.requestId);
    if (link.guardianUserId !== actor.userId) {
      throw GrpcAppError.permissionDenied('Only the linked guardian can record consent.', actor.requestId);
    }
    if (link.status !== 'ACTIVE') {
      throw GrpcAppError.failedPrecondition('Guardian link must be ACTIVE to record consent.', actor.requestId);
    }

    const consent = await this.db.$transaction(async tx => {
      const saved = await tx.consentRecord.create({
        data: {
          linkId: link.id,
          scope,
          granted: input.granted as boolean,
          policyVersion,
          recordedById: actor.userId,
          revokedAt: input.granted ? null : now,
        },
      });
      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: input.granted ? 'GUARDIAN_CONSENT_GRANTED' : 'GUARDIAN_CONSENT_REVOKED',
          resourceType: 'ConsentRecord',
          resourceId: saved.id,
          details: { linkId: link.id, scope, granted: input.granted, policyVersion } as Prisma.InputJsonValue,
        },
      });
      return saved;
    });

    this.logger.log(
      JSON.stringify({ msg: 'guardian_consent_recorded', linkId: link.id, scope, granted: input.granted, requestId: actor.requestId }),
    );
    return { consent: mapConsent(consent as ConsentRow) };
  }

  async listGuardianLinks(input: Record<string, unknown>, actor: ActorContext) {
    const statusFilter = fromProtoLinkStatus(input.status, actor.requestId);
    const statusClause = statusFilter ? { status: statusFilter } : {};

    const [asGuardian, asWard] = await Promise.all([
      this.db.guardianLink.findMany({
        where: { guardianUserId: actor.userId, ...statusClause },
        orderBy: { updatedAt: 'desc' },
      }),
      this.db.guardianLink.findMany({
        where: { wardUserId: actor.userId, ...statusClause },
        orderBy: { updatedAt: 'desc' },
      }),
    ]);

    return {
      asGuardian: asGuardian.map(row => mapLink(row as GuardianLinkRow)),
      asWard: asWard.map(row => mapLink(row as GuardianLinkRow)),
    };
  }

  async listConsentRecords(input: Record<string, unknown>, actor: ActorContext) {
    const linkId = parseUuid(input.linkId, 'linkId', actor.requestId);
    const link = await this.db.guardianLink.findUnique({ where: { id: linkId } });
    if (!link) throw GrpcAppError.notFound('Guardian link not found.', actor.requestId);

    const isParty = link.guardianUserId === actor.userId || link.wardUserId === actor.userId;
    if (!isParty && !hasRole(actor, 'ADMIN', 'MODERATOR')) {
      throw GrpcAppError.permissionDenied('You do not have permission to view consent records for this link.', actor.requestId);
    }

    const consents = await this.db.consentRecord.findMany({
      where: { linkId: link.id },
      orderBy: { recordedAt: 'desc' },
    });

    return {
      consents: consents.map(row => mapConsent(row as ConsentRow)),
    };
  }

  async checkGuardianRelationship(input: Record<string, unknown>, actor: ActorContext) {
    const guardianUserId = parseUuid(input.guardianUserId, 'guardianUserId', actor.requestId);
    const wardUserId = parseUuid(input.wardUserId, 'wardUserId', actor.requestId);
    const hasScopeInput = input.requiredScope !== undefined && input.requiredScope !== null && input.requiredScope !== 0;
    const requiredScope = hasScopeInput ? fromProtoConsentScope(input.requiredScope, actor.requestId) : undefined;

    const link = await this.db.guardianLink.findUnique({
      where: { guardianUserId_wardUserId: { guardianUserId, wardUserId } },
      select: { id: true, status: true },
    });

    if (!link || link.status !== 'ACTIVE') {
      return { isGuardian: false, hasConsent: false };
    }

    if (!requiredScope) {
      return { isGuardian: true, hasConsent: true, linkId: link.id };
    }

    const latestConsent = await this.db.consentRecord.findFirst({
      where: { linkId: link.id, scope: requiredScope },
      orderBy: { recordedAt: 'desc' },
      select: { granted: true, revokedAt: true },
    });

    const hasConsent = Boolean(latestConsent && latestConsent.granted && !latestConsent.revokedAt);
    return { isGuardian: true, hasConsent, linkId: link.id };
  }
}

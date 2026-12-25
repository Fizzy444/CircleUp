import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  assertHasRole,
  createDomainEvent,
  createResourceVersion,
  DEFAULT_PAGE_SIZE,
  DEFAULT_POLL_INTERVALS_MS,
  evaluateConditionalRequest,
  GrpcAppError,
  isUuid,
  MAX_PAGE_SIZE,
  type ActorContext,
  type EventPublisher,
} from '@circleup/common';
import { Prisma, PrismaClient } from '../../generated/prisma';
import { EVENT_PUBLISHER } from '../events/events.module';
import { RulesCacheService } from './rules-cache.service';
import {
  getRuleCatalogueEntry,
  PAIRED_MIN_MAX_RULES,
  RULE_CATALOGUE,
  type RuleCatalogueEntry,
} from './rules.catalogue';

export type RuleScopeValue = 'GLOBAL' | 'REGION' | 'ORGANIZATION';

const RuleScopeProto = {
  UNSPECIFIED: 0,
  GLOBAL: 1,
  REGION: 2,
  ORGANIZATION: 3,
} as const;

interface RuleValueWithDefinition {
  id: string;
  scope: RuleScopeValue;
  scopeKey: string;
  value: Prisma.JsonValue;
  updatedAt?: Date;
  definition: { key: string; dataType: string };
}

function parseOptionalScopeUuid(value: unknown, fieldName: string, requestId: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !isUuid(value.trim())) {
    throw GrpcAppError.invalidArgument(`${fieldName} must be a valid UUID.`, requestId);
  }
  return value.trim().toLowerCase();
}

function parseRuleScope(value: unknown, requestId: string): RuleScopeValue {
  if (value === RuleScopeProto.GLOBAL || value === 'RULE_SCOPE_GLOBAL' || value === 'GLOBAL') return 'GLOBAL';
  if (value === RuleScopeProto.REGION || value === 'RULE_SCOPE_REGION' || value === 'REGION') return 'REGION';
  if (
    value === RuleScopeProto.ORGANIZATION ||
    value === 'RULE_SCOPE_ORGANIZATION' ||
    value === 'ORGANIZATION'
  ) {
    return 'ORGANIZATION';
  }
  throw GrpcAppError.invalidArgument('Rule scope must be GLOBAL, REGION, or ORGANIZATION.', requestId);
}

function parseScopeKey(scope: RuleScopeValue, rawScopeKey: unknown, requestId: string): string {
  if (typeof rawScopeKey !== 'string' || !rawScopeKey.trim()) {
    throw GrpcAppError.invalidArgument('scopeKey is required.', requestId);
  }
  const trimmed = rawScopeKey.trim();
  if (scope === 'GLOBAL') {
    if (trimmed !== 'global') {
      throw GrpcAppError.invalidArgument('GLOBAL rules must use scopeKey "global".', requestId);
    }
    return 'global';
  }
  if (!isUuid(trimmed)) {
    throw GrpcAppError.invalidArgument(`${scope} rules require a valid UUID scopeKey.`, requestId);
  }
  return trimmed.toLowerCase();
}

function parseJsonValue(raw: unknown, fieldName: string, requestId: string): Prisma.JsonValue {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw GrpcAppError.invalidArgument(`${fieldName} must be valid JSON.`, requestId);
  }
  try {
    return JSON.parse(raw) as Prisma.JsonValue;
  } catch {
    throw GrpcAppError.invalidArgument(`${fieldName} must be valid JSON.`, requestId);
  }
}

export function validateRuleValue(entry: RuleCatalogueEntry, value: Prisma.JsonValue, requestId: string): void {
  if (entry.dataType === 'BOOLEAN') {
    if (typeof value !== 'boolean') {
      throw GrpcAppError.invalidArgument(`Rule "${entry.key}" requires a boolean value.`, requestId);
    }
    return;
  }
  if (entry.dataType === 'INTEGER') {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw GrpcAppError.invalidArgument(`Rule "${entry.key}" requires an integer value.`, requestId);
    }
    if (entry.min !== undefined && value < entry.min) {
      throw GrpcAppError.invalidArgument(`Rule "${entry.key}" must be >= ${entry.min}.`, requestId);
    }
    if (entry.max !== undefined && value > entry.max) {
      throw GrpcAppError.invalidArgument(`Rule "${entry.key}" must be <= ${entry.max}.`, requestId);
    }
    return;
  }
  if (entry.dataType === 'STRING') {
    if (typeof value !== 'string') {
      throw GrpcAppError.invalidArgument(`Rule "${entry.key}" requires a string value.`, requestId);
    }
    if (entry.allowedValues && !entry.allowedValues.includes(value)) {
      throw GrpcAppError.invalidArgument(
        `Rule "${entry.key}" must be one of: ${entry.allowedValues.join(', ')}.`,
        requestId,
      );
    }
    return;
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw GrpcAppError.invalidArgument(`Rule "${entry.key}" requires a JSON object value.`, requestId);
  }
}

function evaluateCandidate(
  entry: RuleCatalogueEntry,
  effectiveValue: Prisma.JsonValue,
  candidate: Prisma.JsonValue,
  requestId: string,
): boolean {
  switch (entry.checkMode) {
    case 'BOOLEAN':
      if (typeof candidate !== 'boolean') {
        throw GrpcAppError.invalidArgument(`Candidate for "${entry.key}" must be a boolean.`, requestId);
      }
      return effectiveValue === true && candidate === true;
    case 'MIN':
      if (typeof candidate !== 'number' || !Number.isFinite(candidate)) {
        throw GrpcAppError.invalidArgument(`Candidate for "${entry.key}" must be a number.`, requestId);
      }
      return typeof effectiveValue === 'number' && candidate >= effectiveValue;
    case 'MAX':
      if (typeof candidate !== 'number' || !Number.isFinite(candidate)) {
        throw GrpcAppError.invalidArgument(`Candidate for "${entry.key}" must be a number.`, requestId);
      }
      return typeof effectiveValue === 'number' && candidate <= effectiveValue;
    case 'EQUAL':
    default:
      return JSON.stringify(candidate) === JSON.stringify(effectiveValue);
  }
}

function fromProtoTimestamp(input: unknown): string | undefined {
  if (!input) return undefined;
  if (typeof input === 'string') return Number.isFinite(Date.parse(input)) ? input : undefined;
  if (typeof input !== 'object') return undefined;
  const ts = input as { seconds?: number | string | { toNumber(): number }; nanos?: number };
  const seconds =
    typeof ts.seconds === 'number'
      ? ts.seconds
      : typeof ts.seconds === 'string'
        ? Number(ts.seconds)
        : ts.seconds && typeof ts.seconds.toNumber === 'function'
          ? ts.seconds.toNumber()
          : Number.NaN;
  const nanos = ts.nanos ?? 0;
  if (!Number.isFinite(seconds) || !Number.isFinite(nanos)) return undefined;
  const date = new Date(seconds * 1000 + Math.floor(nanos / 1_000_000));
  return Number.isFinite(date.getTime()) ? date.toISOString() : undefined;
}

function toProtoTimestamp(date: Date): { seconds: number; nanos: number } {
  const ms = date.getTime();
  return {
    seconds: Math.floor(ms / 1000),
    nanos: (ms % 1000) * 1_000_000,
  };
}

function parsePageLimit(input: unknown, requestId: string): number {
  if (input === undefined || input === null || input === 0) return DEFAULT_PAGE_SIZE;
  if (typeof input !== 'number' || !Number.isInteger(input) || input < 1 || input > MAX_PAGE_SIZE) {
    throw GrpcAppError.invalidArgument(`Page limit must be an integer between 1 and ${MAX_PAGE_SIZE}.`, requestId);
  }
  return input;
}

function encodeVersionCursor(version: number): string {
  return Buffer.from(JSON.stringify({ v: version }), 'utf8').toString('base64url');
}

function decodeVersionCursor(raw: unknown, requestId: string): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (typeof raw !== 'string') throw GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId);
  try {
    const parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { v?: unknown };
    if (typeof parsed.v !== 'number' || !Number.isInteger(parsed.v) || parsed.v < 1) {
      throw GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId);
    }
    return parsed.v;
  } catch (error) {
    if (error instanceof GrpcAppError) throw error;
    throw GrpcAppError.invalidArgument('Invalid pagination cursor.', requestId);
  }
}

@Injectable()
export class RulesService implements OnModuleDestroy {
  private readonly logger = new Logger(RulesService.name);

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(EVENT_PUBLISHER) private readonly events: EventPublisher,
    @Optional() @Inject(RulesCacheService) private readonly cache?: RulesCacheService,
  ) {}

  async onModuleDestroy(): Promise<void> {
    await this.db.$disconnect();
  }

  async resolveEffectiveMap(regionId?: string, organizationId?: string): Promise<Map<string, Prisma.JsonValue>> {
    const cached = this.cache?.get(regionId, organizationId);
    if (cached) return cached;

    const resolved = new Map<string, Prisma.JsonValue>();
    for (const entry of RULE_CATALOGUE) {
      resolved.set(entry.key, entry.defaultValue as Prisma.JsonValue);
    }

    const scopeFilters: Array<{ scope: RuleScopeValue; scopeKey: string }> = [
      { scope: 'GLOBAL', scopeKey: 'global' },
      ...(regionId ? [{ scope: 'REGION' as const, scopeKey: regionId }] : []),
      ...(organizationId ? [{ scope: 'ORGANIZATION' as const, scopeKey: organizationId }] : []),
    ];

    const rows = (await this.db.ruleValue.findMany({
      where: { OR: scopeFilters },
      include: { definition: { select: { key: true, dataType: true } } },
    })) as RuleValueWithDefinition[];

    // Apply in ascending precedence order so ORGANIZATION overrides REGION overrides GLOBAL.
    const applyScope = (targetScope: RuleScopeValue, targetScopeKey: string) => {
      for (const row of rows) {
        if (row.scope === targetScope && row.scopeKey === targetScopeKey) {
          resolved.set(row.definition.key, row.value);
        }
      }
    };

    applyScope('GLOBAL', 'global');
    if (regionId) applyScope('REGION', regionId);
    if (organizationId) applyScope('ORGANIZATION', organizationId);

    this.cache?.set(resolved, regionId, organizationId);
    return resolved;
  }

  async getEffectiveRules(input: Record<string, unknown>, actor: ActorContext) {
    const regionId = parseOptionalScopeUuid(input.regionId, 'regionId', actor.requestId);
    const organizationId = parseOptionalScopeUuid(input.organizationId, 'organizationId', actor.requestId);

    const resolved = await this.resolveEffectiveMap(regionId, organizationId);
    const rules = [...resolved.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({
        key,
        valueJson: JSON.stringify(value),
      }));

    return { rules };
  }

  async getEffectiveConfiguration(input: Record<string, unknown>, actor: ActorContext) {
    const regionId = parseOptionalScopeUuid(input.regionId, 'regionId', actor.requestId);
    const organizationId = parseOptionalScopeUuid(input.organizationId, 'organizationId', actor.requestId);

    const scopeFilters: Array<{ scope: RuleScopeValue; scopeKey: string }> = [
      { scope: 'GLOBAL', scopeKey: 'global' },
      ...(regionId ? [{ scope: 'REGION' as const, scopeKey: regionId }] : []),
      ...(organizationId ? [{ scope: 'ORGANIZATION' as const, scopeKey: organizationId }] : []),
    ];

    const rows = (await this.db.ruleValue.findMany({
      where: { OR: scopeFilters },
      include: { definition: { select: { key: true, dataType: true } } },
    })) as RuleValueWithDefinition[];

    const resolved = new Map<string, Prisma.JsonValue>();
    for (const entry of RULE_CATALOGUE) {
      resolved.set(entry.key, entry.defaultValue as Prisma.JsonValue);
    }

    let latestUpdatedMs = 0;
    const applyScope = (targetScope: RuleScopeValue, targetScopeKey: string) => {
      for (const row of rows) {
        if (row.scope === targetScope && row.scopeKey === targetScopeKey) {
          resolved.set(row.definition.key, row.value);
          if (row.updatedAt) {
            const ms = row.updatedAt.getTime();
            if (Number.isFinite(ms) && ms > latestUpdatedMs) latestUpdatedMs = ms;
          }
        }
      }
    };

    applyScope('GLOBAL', 'global');
    if (regionId) applyScope('REGION', regionId);
    if (organizationId) applyScope('ORGANIZATION', organizationId);

    const rules = [...resolved.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, value]) => ({
        key,
        valueJson: JSON.stringify(value),
      }));

    // Deterministic content hash guarantees version/ETag changes whenever any effective value changes,
    // including across multiple Core replicas or rollbacks.
    const digest = createHash('sha256')
      .update(JSON.stringify({ regionId: regionId ?? 'global', organizationId: organizationId ?? 'global', rules }))
      .digest('hex')
      .slice(0, 16);
    const updatedAt = latestUpdatedMs > 0 ? new Date(latestUpdatedMs) : new Date(0);
    const meta = createResourceVersion({
      revision: `cfg-${digest}`,
      updatedAt,
      pollIntervalMs: DEFAULT_POLL_INTERVALS_MS.rules,
    });

    const conditionalInput = (
      input.conditional && typeof input.conditional === 'object' ? input.conditional : {}
    ) as { ifNoneMatch?: unknown; ifVersion?: unknown; ifModifiedSince?: unknown };

    const check = evaluateConditionalRequest(
      {
        ifNoneMatch: typeof conditionalInput.ifNoneMatch === 'string' ? conditionalInput.ifNoneMatch : undefined,
        ifVersion: typeof conditionalInput.ifVersion === 'string' ? conditionalInput.ifVersion : undefined,
        ifModifiedSince: fromProtoTimestamp(conditionalInput.ifModifiedSince),
      },
      meta,
    );

    const versionPayload = {
      version: meta.version,
      etag: meta.etag,
      updatedAt: toProtoTimestamp(updatedAt),
    };

    return {
      notModified: check.notModified,
      version: versionPayload,
      pollIntervalMs: meta.pollIntervalMs ?? DEFAULT_POLL_INTERVALS_MS.rules,
      rules: check.notModified ? [] : rules,
    };
  }

  async checkRule(input: Record<string, unknown>, actor: ActorContext) {
    const key = typeof input.key === 'string' ? input.key.trim() : '';
    if (!key) {
      throw GrpcAppError.invalidArgument('Rule key is required.', actor.requestId);
    }
    const entry = getRuleCatalogueEntry(key);
    if (!entry) {
      throw GrpcAppError.notFound(`Unknown rule key "${key}".`, actor.requestId);
    }

    const regionId = parseOptionalScopeUuid(input.regionId, 'regionId', actor.requestId);
    const organizationId = parseOptionalScopeUuid(input.organizationId, 'organizationId', actor.requestId);
    const candidate = parseJsonValue(input.candidateJson, 'candidateJson', actor.requestId);

    const resolved = await this.resolveEffectiveMap(regionId, organizationId);
    const effectiveValue = resolved.get(key) ?? (entry.defaultValue as Prisma.JsonValue);
    const allowed = evaluateCandidate(entry, effectiveValue, candidate, actor.requestId);

    return { allowed };
  }

  private async validatePairedBounds(
    entry: RuleCatalogueEntry,
    value: Prisma.JsonValue,
    scope: RuleScopeValue,
    scopeKey: string,
    requestId: string,
  ): Promise<void> {
    if (typeof value !== 'number') return;
    for (const pair of PAIRED_MIN_MAX_RULES) {
      if (entry.key !== pair.minKey && entry.key !== pair.maxKey) continue;
      const counterpartKey = entry.key === pair.minKey ? pair.maxKey : pair.minKey;
      const counterpartEntry = getRuleCatalogueEntry(counterpartKey);
      if (!counterpartEntry) continue;

      const resolved = await this.resolveEffectiveMap(
        scope === 'REGION' ? scopeKey : undefined,
        scope === 'ORGANIZATION' ? scopeKey : undefined,
      );
      const counterpartValue = resolved.get(counterpartKey) ?? (counterpartEntry.defaultValue as Prisma.JsonValue);
      if (typeof counterpartValue !== 'number') continue;

      const minVal = entry.key === pair.minKey ? value : counterpartValue;
      const maxVal = entry.key === pair.maxKey ? value : counterpartValue;
      if (minVal > maxVal) {
        throw GrpcAppError.invalidArgument(
          `Rule "${pair.minKey}" (${minVal}) cannot exceed "${pair.maxKey}" (${maxVal}).`,
          requestId,
        );
      }
    }
  }

  async updateRule(input: Record<string, unknown>, actor: ActorContext) {
    assertHasRole(actor, 'ADMIN');

    const key = typeof input.key === 'string' ? input.key.trim() : '';
    const entry = getRuleCatalogueEntry(key);
    if (!entry) {
      throw GrpcAppError.notFound(`Unknown rule key "${key}".`, actor.requestId);
    }

    const scope = parseRuleScope(input.scope, actor.requestId);
    const scopeKey = parseScopeKey(scope, input.scopeKey, actor.requestId);
    const value = parseJsonValue(input.valueJson, 'valueJson', actor.requestId);
    validateRuleValue(entry, value, actor.requestId);

    const expectedVersion =
      input.expectedVersion !== undefined && input.expectedVersion !== null ? Number(input.expectedVersion) : undefined;
    if (expectedVersion !== undefined && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) {
      throw GrpcAppError.invalidArgument('expectedVersion must be a positive integer.', actor.requestId);
    }

    await this.validatePairedBounds(entry, value, scope, scopeKey, actor.requestId);

    const result = await this.db.$transaction(async tx => {
      const definition = await tx.ruleDefinition.upsert({
        where: { key: entry.key },
        create: {
          key: entry.key,
          dataType: entry.dataType,
          description: entry.description,
        },
        update: {
          description: entry.description,
        },
      });

      const existing = await tx.ruleValue.findUnique({
        where: {
          definitionId_scope_scopeKey: {
            definitionId: definition.id,
            scope,
            scopeKey,
          },
        },
        include: {
          versions: { orderBy: { version: 'desc' }, take: 1 },
        },
      });

      const currentVersion = existing?.versions[0]?.version ?? 0;
      if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
        throw GrpcAppError.aborted(
          `Rule version conflict: expected ${expectedVersion}, current is ${currentVersion}.`,
          actor.requestId,
        );
      }

      const nextVersion = currentVersion + 1;
      const ruleValue = existing
        ? await tx.ruleValue.update({
            where: { id: existing.id },
            data: { value: value as Prisma.InputJsonValue },
          })
        : await tx.ruleValue.create({
            data: {
              definitionId: definition.id,
              scope,
              scopeKey,
              value: value as Prisma.InputJsonValue,
            },
          });

      const ruleVersion = await tx.ruleVersion.create({
        data: {
          ruleValueId: ruleValue.id,
          version: nextVersion,
          value: value as Prisma.InputJsonValue,
          changedById: actor.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'RULE_UPDATED',
          resourceType: 'RuleValue',
          resourceId: ruleValue.id,
          details: {
            key: entry.key,
            code: entry.code,
            scope,
            scopeKey,
            version: nextVersion,
            value,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        ruleValueId: ruleValue.id,
        ruleVersionId: ruleVersion.id,
        version: nextVersion,
      };
    });

    this.cache?.invalidate(scope, scopeKey);

    const event = createDomainEvent(
      'rules.updated',
      { ruleId: result.ruleValueId, versionId: result.ruleVersionId },
      { requestId: actor.requestId },
    );
    await this.events.publish(event).catch(err => {
      const message = err instanceof Error ? err.message : 'unknown error';
      this.logger.warn(JSON.stringify({ msg: 'rules_updated_publish_failed', ruleValueId: result.ruleValueId, error: message }));
    });

    this.logger.log(
      JSON.stringify({
        msg: 'rule_updated',
        key: entry.key,
        code: entry.code,
        scope,
        scopeKey,
        version: result.version,
        requestId: actor.requestId,
      }),
    );

    return result;
  }

  async listRuleVersions(input: Record<string, unknown>, actor: ActorContext) {
    assertHasRole(actor, 'ADMIN', 'MODERATOR');

    const key = typeof input.key === 'string' ? input.key.trim() : '';
    const entry = getRuleCatalogueEntry(key);
    if (!entry) {
      throw GrpcAppError.notFound(`Unknown rule key "${key}".`, actor.requestId);
    }
    const scope = parseRuleScope(input.scope, actor.requestId);
    const scopeKey = parseScopeKey(scope, input.scopeKey, actor.requestId);
    const page = (input.page && typeof input.page === 'object' ? input.page : {}) as { limit?: unknown; cursor?: unknown };
    const limit = parsePageLimit(page.limit, actor.requestId);
    const cursorVersion = decodeVersionCursor(page.cursor, actor.requestId);

    const ruleValue = await this.db.ruleValue.findFirst({
      where: { definition: { key: entry.key }, scope, scopeKey },
      select: { id: true },
    });
    if (!ruleValue) {
      return { versions: [], page: { nextCursor: '' } };
    }

    const rows = await this.db.ruleVersion.findMany({
      where: {
        ruleValueId: ruleValue.id,
        ...(cursorVersion !== undefined ? { version: { lt: cursorVersion } } : {}),
      },
      orderBy: { version: 'desc' },
      take: limit + 1,
    });

    const hasMore = rows.length > limit;
    const items = hasMore ? rows.slice(0, limit) : rows;
    const last = items[items.length - 1];

    return {
      versions: items.map(row => ({
        ruleVersionId: row.id,
        ruleValueId: row.ruleValueId,
        version: row.version,
        valueJson: JSON.stringify(row.value),
        changedById: row.changedById,
        createdAt: toProtoTimestamp(row.createdAt),
      })),
      page: {
        nextCursor: hasMore && last ? encodeVersionCursor(last.version) : '',
      },
    };
  }

  async rollbackRule(input: Record<string, unknown>, actor: ActorContext) {
    assertHasRole(actor, 'ADMIN');

    const key = typeof input.key === 'string' ? input.key.trim() : '';
    const entry = getRuleCatalogueEntry(key);
    if (!entry) {
      throw GrpcAppError.notFound(`Unknown rule key "${key}".`, actor.requestId);
    }
    const scope = parseRuleScope(input.scope, actor.requestId);
    const scopeKey = parseScopeKey(scope, input.scopeKey, actor.requestId);
    const targetVersion = Number(input.targetVersion);
    if (!Number.isInteger(targetVersion) || targetVersion < 1) {
      throw GrpcAppError.invalidArgument('targetVersion must be a positive integer.', actor.requestId);
    }
    const expectedVersion =
      input.expectedVersion !== undefined && input.expectedVersion !== null ? Number(input.expectedVersion) : undefined;
    if (expectedVersion !== undefined && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) {
      throw GrpcAppError.invalidArgument('expectedVersion must be a positive integer.', actor.requestId);
    }

    const result = await this.db.$transaction(async tx => {
      const ruleValue = await tx.ruleValue.findFirst({
        where: { definition: { key: entry.key }, scope, scopeKey },
        include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      });
      if (!ruleValue) {
        throw GrpcAppError.notFound(`No overrides found for rule "${entry.key}" in scope ${scope}:${scopeKey}.`, actor.requestId);
      }

      const currentVersion = ruleValue.versions[0]?.version ?? 0;
      if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
        throw GrpcAppError.aborted(
          `Rule version conflict: expected ${expectedVersion}, current is ${currentVersion}.`,
          actor.requestId,
        );
      }

      const targetRecord = await tx.ruleVersion.findUnique({
        where: { ruleValueId_version: { ruleValueId: ruleValue.id, version: targetVersion } },
      });
      if (!targetRecord) {
        throw GrpcAppError.notFound(`Version ${targetVersion} not found for rule "${entry.key}".`, actor.requestId);
      }

      validateRuleValue(entry, targetRecord.value, actor.requestId);
      const nextVersion = currentVersion + 1;

      await tx.ruleValue.update({
        where: { id: ruleValue.id },
        data: { value: targetRecord.value as Prisma.InputJsonValue },
      });

      const createdVersion = await tx.ruleVersion.create({
        data: {
          ruleValueId: ruleValue.id,
          version: nextVersion,
          value: targetRecord.value as Prisma.InputJsonValue,
          changedById: actor.userId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorId: actor.userId,
          action: 'RULE_ROLLED_BACK',
          resourceType: 'RuleValue',
          resourceId: ruleValue.id,
          details: {
            key: entry.key,
            code: entry.code,
            scope,
            scopeKey,
            version: nextVersion,
            rolledBackToVersion: targetVersion,
            rolledBackFromVersion: currentVersion,
            value: targetRecord.value,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        ruleValueId: ruleValue.id,
        ruleVersionId: createdVersion.id,
        version: nextVersion,
        rolledBackFromVersion: currentVersion,
        valueJson: JSON.stringify(targetRecord.value),
      };
    });

    this.cache?.invalidate(scope, scopeKey);

    const event = createDomainEvent(
      'rules.updated',
      { ruleId: result.ruleValueId, versionId: result.ruleVersionId },
      { requestId: actor.requestId },
    );
    await this.events.publish(event).catch(err => {
      const message = err instanceof Error ? err.message : 'unknown error';
      this.logger.warn(JSON.stringify({ msg: 'rules_rollback_publish_failed', ruleValueId: result.ruleValueId, error: message }));
    });

    this.logger.log(
      JSON.stringify({
        msg: 'rule_rolled_back',
        key: entry.key,
        code: entry.code,
        scope,
        scopeKey,
        fromVersion: result.rolledBackFromVersion,
        toVersion: targetVersion,
        newVersion: result.version,
        requestId: actor.requestId,
      }),
    );

    return result;
  }

  async seedCatalogueDefinitions(): Promise<number> {
    for (const entry of RULE_CATALOGUE) {
      await this.db.ruleDefinition.upsert({
        where: { key: entry.key },
        create: {
          key: entry.key,
          dataType: entry.dataType,
          description: entry.description,
        },
        update: {
          description: entry.description,
        },
      });
    }
    return RULE_CATALOGUE.length;
  }
}

import type { MetadataReader, MetadataWriter } from './metadata';

export const IF_NONE_MATCH_HEADER = 'if-none-match';
export const IF_MODIFIED_SINCE_HEADER = 'if-modified-since';
export const ETAG_HEADER = 'etag';
export const LAST_MODIFIED_HEADER = 'last-modified';
export const RESOURCE_VERSION_HEADER = 'x-resource-version';
export const POLL_INTERVAL_HEADER = 'x-poll-interval-ms';
export const IF_RESOURCE_VERSION_HEADER = 'x-if-resource-version';

export const DEFAULT_POLL_INTERVALS_MS = {
  rules: 60_000,
  notifications: 15_000,
  groups: 30_000,
  events: 30_000,
  expenses: 30_000,
  location: 5_000,
} as const;

export const MIN_POLL_INTERVAL_MS = 1_000;
export const MAX_POLL_INTERVAL_MS = 5 * 60_000;

export interface ResourceVersionMetadata {
  version: string;
  etag: string;
  updatedAt: string;
  pollIntervalMs?: number;
}

export interface ConditionalRequestCriteria {
  ifNoneMatch?: string;
  ifVersion?: string;
  ifModifiedSince?: string;
}

export interface ConditionalCheckResult {
  notModified: boolean;
  reason: 'etag_match' | 'version_match' | 'not_modified_since' | 'modified';
  version: string;
  etag: string;
  updatedAt: string;
}

const VALID_VERSION_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

export function formatStrongEtag(value: string): string {
  const cleaned = value.trim().replace(/^W\//i, '').replace(/^"+|"+$/g, '');
  if (!cleaned || /[\r\n"]/.test(cleaned)) {
    throw new Error('Invalid ETag value.');
  }
  return `"${cleaned}"`;
}

export function formatWeakEtag(value: string): string {
  return `W/${formatStrongEtag(value)}`;
}

export function normalizeEtag(raw: string | undefined | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed === '*') return '*';
  const unweakened = trimmed.replace(/^W\//i, '');
  if (unweakened.startsWith('"') && unweakened.endsWith('"') && unweakened.length >= 2) {
    return unweakened;
  }
  if (/[\s,"]/.test(unweakened)) {
    return null;
  }
  return `"${unweakened}"`;
}

export function parseIfNoneMatch(headerValue: string | undefined | null): string[] {
  if (typeof headerValue !== 'string' || !headerValue.trim()) {
    return [];
  }
  const results: string[] = [];
  for (const part of headerValue.split(',')) {
    const normalized = normalizeEtag(part);
    if (normalized) {
      results.push(normalized);
    }
  }
  return results;
}

export function isEtagMatch(ifNoneMatch: string | undefined | null, currentEtag: string): boolean {
  const target = normalizeEtag(currentEtag);
  if (!target) return false;
  const candidates = parseIfNoneMatch(ifNoneMatch);
  return candidates.some(candidate => candidate === '*' || candidate === target);
}

export function computeVersionToken(revision: number | string, updatedAtIso?: string): string {
  const rev = typeof revision === 'number' ? String(Math.max(0, Math.floor(revision))) : revision.trim();
  if (!rev || !VALID_VERSION_PATTERN.test(rev)) {
    throw new Error('Invalid resource version token.');
  }
  if (!updatedAtIso) {
    return rev;
  }
  const parsed = Date.parse(updatedAtIso);
  if (!Number.isFinite(parsed)) {
    throw new Error('Invalid updatedAt timestamp.');
  }
  return `${rev}-${parsed}`;
}

export function createResourceVersion(input: {
  revision: number | string;
  updatedAt?: string | Date;
  weak?: boolean;
  pollIntervalMs?: number;
}): ResourceVersionMetadata {
  const updatedAtDate =
    input.updatedAt instanceof Date
      ? input.updatedAt
      : input.updatedAt
        ? new Date(input.updatedAt)
        : new Date();
  if (!Number.isFinite(updatedAtDate.getTime())) {
    throw new Error('Invalid updatedAt timestamp.');
  }
  const updatedAt = updatedAtDate.toISOString();
  const version = computeVersionToken(input.revision, updatedAt);
  const etag = input.weak ? formatWeakEtag(version) : formatStrongEtag(version);
  return {
    version,
    etag,
    updatedAt,
    ...(input.pollIntervalMs !== undefined ? { pollIntervalMs: clampPollIntervalMs(input.pollIntervalMs) } : {}),
  };
}

export function evaluateConditionalRequest(
  criteria: ConditionalRequestCriteria,
  current: ResourceVersionMetadata,
): ConditionalCheckResult {
  if (criteria.ifNoneMatch && isEtagMatch(criteria.ifNoneMatch, current.etag)) {
    return {
      notModified: true,
      reason: 'etag_match',
      version: current.version,
      etag: current.etag,
      updatedAt: current.updatedAt,
    };
  }

  if (criteria.ifVersion && criteria.ifVersion.trim() === current.version) {
    return {
      notModified: true,
      reason: 'version_match',
      version: current.version,
      etag: current.etag,
      updatedAt: current.updatedAt,
    };
  }

  if (criteria.ifModifiedSince) {
    const sinceMs = Date.parse(criteria.ifModifiedSince);
    const currentMs = Date.parse(current.updatedAt);
    if (Number.isFinite(sinceMs) && Number.isFinite(currentMs) && currentMs <= sinceMs) {
      return {
        notModified: true,
        reason: 'not_modified_since',
        version: current.version,
        etag: current.etag,
        updatedAt: current.updatedAt,
      };
    }
  }

  return {
    notModified: false,
    reason: 'modified',
    version: current.version,
    etag: current.etag,
    updatedAt: current.updatedAt,
  };
}

function readHeader(source: MetadataReader | Record<string, unknown>, key: string): string | undefined {
  let raw: unknown;
  if (typeof (source as MetadataReader).get === 'function') {
    raw = (source as MetadataReader).get(key);
  } else {
    const record = source as Record<string, unknown>;
    raw = record[key] ?? record[key.toLowerCase()];
  }
  if (Array.isArray(raw)) {
    return typeof raw[0] === 'string' ? raw[0].trim() : undefined;
  }
  return typeof raw === 'string' ? raw.trim() : undefined;
}

export function readConditionalRequestHeaders(
  source: MetadataReader | Record<string, unknown>,
): ConditionalRequestCriteria {
  const ifNoneMatch = readHeader(source, IF_NONE_MATCH_HEADER);
  const ifVersion = readHeader(source, IF_RESOURCE_VERSION_HEADER);
  const ifModifiedSince = readHeader(source, IF_MODIFIED_SINCE_HEADER);
  return {
    ...(ifNoneMatch ? { ifNoneMatch } : {}),
    ...(ifVersion ? { ifVersion } : {}),
    ...(ifModifiedSince ? { ifModifiedSince } : {}),
  };
}

export function applyPollingResponseHeaders(
  target: MetadataWriter,
  meta: ResourceVersionMetadata,
): void {
  target.set(ETAG_HEADER, meta.etag);
  target.set(RESOURCE_VERSION_HEADER, meta.version);
  target.set(LAST_MODIFIED_HEADER, new Date(meta.updatedAt).toUTCString());
  if (meta.pollIntervalMs !== undefined) {
    target.set(POLL_INTERVAL_HEADER, String(clampPollIntervalMs(meta.pollIntervalMs)));
  }
}

export function clampPollIntervalMs(
  requestedMs: number,
  options: { minMs?: number; maxMs?: number; fallbackMs?: number } = {},
): number {
  const minMs = options.minMs ?? MIN_POLL_INTERVAL_MS;
  const maxMs = options.maxMs ?? MAX_POLL_INTERVAL_MS;
  const fallbackMs = options.fallbackMs ?? DEFAULT_POLL_INTERVALS_MS.groups;
  if (!Number.isFinite(requestedMs)) {
    return fallbackMs;
  }
  return Math.min(maxMs, Math.max(minMs, Math.floor(requestedMs)));
}

export function buildResourceVersionKey(resourceType: string, resourceId: string): string {
  const type = resourceType.trim().toLowerCase();
  const id = resourceId.trim().toLowerCase();
  if (!type || !id || !/^[a-z0-9._-]+$/.test(type) || !/^[a-z0-9._:-]+$/.test(id)) {
    throw new Error('Invalid resource version key components.');
  }
  return `${type}:${id}`;
}

export class InMemoryVersionTracker {
  private readonly entries = new Map<string, { revision: number; meta: ResourceVersionMetadata }>();

  get(resourceType: string, resourceId: string): ResourceVersionMetadata | null {
    return this.entries.get(buildResourceVersionKey(resourceType, resourceId))?.meta ?? null;
  }

  bump(
    resourceType: string,
    resourceId: string,
    updatedAt: string | Date = new Date(),
  ): ResourceVersionMetadata {
    const key = buildResourceVersionKey(resourceType, resourceId);
    const nextRevision = (this.entries.get(key)?.revision ?? 0) + 1;
    const meta = createResourceVersion({ revision: nextRevision, updatedAt });
    this.entries.set(key, { revision: nextRevision, meta });
    return meta;
  }

  delete(resourceType: string, resourceId: string): boolean {
    return this.entries.delete(buildResourceVersionKey(resourceType, resourceId));
  }
}

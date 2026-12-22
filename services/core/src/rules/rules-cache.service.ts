import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma';

export type RuleScopeCacheKey = 'GLOBAL' | 'REGION' | 'ORGANIZATION';

interface CacheEntry {
  values: Map<string, Prisma.JsonValue>;
  version: number;
  expiresAt: number;
}

const DEFAULT_TTL_MS = 30_000;

export function scopeCacheKey(regionId?: string, organizationId?: string): string {
  return `${regionId || 'global'}::${organizationId || 'global'}`;
}

/**
 * Versioned in-process cache for effective rule resolution.
 * Invalidations follow scope hierarchy:
 * - GLOBAL invalidates all cached scopes.
 * - REGION invalidates the region and any organization entries cached under it.
 * - ORGANIZATION invalidates only entries targeting that organization.
 */
@Injectable()
export class RulesCacheService {
  private readonly entries = new Map<string, CacheEntry>();
  private version = 1;
  private ttlMs = DEFAULT_TTL_MS;

  get currentVersion(): number {
    return this.version;
  }

  get(regionId?: string, organizationId?: string, nowMs = Date.now()): Map<string, Prisma.JsonValue> | undefined {
    const key = scopeCacheKey(regionId, organizationId);
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= nowMs) {
      this.entries.delete(key);
      return undefined;
    }
    return new Map(entry.values);
  }

  set(
    values: Map<string, Prisma.JsonValue>,
    regionId?: string,
    organizationId?: string,
    nowMs = Date.now(),
  ): void {
    const key = scopeCacheKey(regionId, organizationId);
    this.entries.set(key, {
      values: new Map(values),
      version: this.version,
      expiresAt: nowMs + this.ttlMs,
    });
  }

  invalidate(scope: RuleScopeCacheKey, scopeKey: string): void {
    this.version++;
    if (scope === 'GLOBAL') {
      this.entries.clear();
      return;
    }
    const normalized = scopeKey.toLowerCase();
    for (const key of this.entries.keys()) {
      const [regionPart, orgPart] = key.split('::');
      if (scope === 'REGION' && regionPart === normalized) {
        this.entries.delete(key);
      } else if (scope === 'ORGANIZATION' && orgPart === normalized) {
        this.entries.delete(key);
      }
    }
  }

  clear(): void {
    this.version++;
    this.entries.clear();
  }
}

import type { ActorContext } from './metadata';

export interface RulesScope {
  regionId?: string;
  organizationId?: string;
}

export interface RuleEntryDto {
  key: string;
  valueJson: string;
}

export interface RulesClientTransport {
  getEffectiveRules(
    request: { regionId: string; organizationId: string },
    actor: ActorContext,
  ): Promise<{ rules: RuleEntryDto[] }>;
  checkRule(
    request: { key: string; regionId: string; organizationId: string; candidateJson: string },
    actor: ActorContext,
  ): Promise<{ allowed: boolean }>;
}

export interface RulesClientOptions {
  /** Cache TTL for effective rules per scope in milliseconds. Default: 30 seconds. */
  cacheTtlMs?: number;
  /** Clock function for deterministic testing. */
  now?: () => number;
}

interface CacheEntry {
  values: Map<string, unknown>;
  expiresAt: number;
  version: number;
}

export const DEFAULT_RULES_CACHE_TTL_MS = 30_000;

export function buildRulesScopeKey(scope: RulesScope = {}): string {
  const region = scope.regionId?.trim().toLowerCase() || 'global';
  const organization = scope.organizationId?.trim().toLowerCase() || 'global';
  return `${region}::${organization}`;
}

/**
 * Shared client library for reading and checking dynamic rules with short-TTL
 * scoped caching and immediate invalidation on `rules.updated` domain events.
 */
export class RulesClient {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly cacheTtlMs: number;
  private readonly now: () => number;
  private generation = 1;

  constructor(
    private readonly transport: RulesClientTransport,
    options: RulesClientOptions = {},
  ) {
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_RULES_CACHE_TTL_MS;
    this.now = options.now ?? (() => Date.now());
  }

  /** Monotonic local invalidation version, useful for diagnostics or conditional caching. */
  get currentGeneration(): number {
    return this.generation;
  }

  async getEffectiveRules(scope: RulesScope, actor: ActorContext): Promise<Map<string, unknown>> {
    const cacheKey = buildRulesScopeKey(scope);
    const nowMs = this.now();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > nowMs && cached.version === this.generation) {
      return new Map(cached.values);
    }

    const response = await this.transport.getEffectiveRules(
      {
        regionId: scope.regionId?.trim().toLowerCase() ?? '',
        organizationId: scope.organizationId?.trim().toLowerCase() ?? '',
      },
      actor,
    );

    const parsed = new Map<string, unknown>();
    for (const entry of response.rules ?? []) {
      try {
        parsed.set(entry.key, JSON.parse(entry.valueJson));
      } catch {
        // Ignore malformed entries rather than poisoning the entire scope map.
      }
    }

    if (this.cacheTtlMs > 0) {
      this.cache.set(cacheKey, {
        values: parsed,
        expiresAt: nowMs + this.cacheTtlMs,
        version: this.generation,
      });
    }

    return new Map(parsed);
  }

  async getBoolean(key: string, scope: RulesScope, actor: ActorContext, fallback: boolean): Promise<boolean> {
    const rules = await this.getEffectiveRules(scope, actor);
    const value = rules.get(key);
    return typeof value === 'boolean' ? value : fallback;
  }

  async getInteger(key: string, scope: RulesScope, actor: ActorContext, fallback: number): Promise<number> {
    const rules = await this.getEffectiveRules(scope, actor);
    const value = rules.get(key);
    return typeof value === 'number' && Number.isInteger(value) ? value : fallback;
  }

  async isFeatureEnabled(featureName: string, scope: RulesScope, actor: ActorContext, fallback = true): Promise<boolean> {
    return this.getBoolean(`features.${featureName}.enabled`, scope, actor, fallback);
  }

  async checkRule(
    key: string,
    candidate: unknown,
    scope: RulesScope,
    actor: ActorContext,
  ): Promise<boolean> {
    const response = await this.transport.checkRule(
      {
        key,
        regionId: scope.regionId?.trim().toLowerCase() ?? '',
        organizationId: scope.organizationId?.trim().toLowerCase() ?? '',
        candidateJson: JSON.stringify(candidate),
      },
      actor,
    );
    return Boolean(response.allowed);
  }

  /** Invalidates either a single scope or all cached scopes. */
  invalidate(scope?: RulesScope): void {
    if (!scope) {
      this.generation++;
      this.cache.clear();
      return;
    }
    const targetKey = buildRulesScopeKey(scope);
    this.cache.delete(targetKey);
  }

  /** Event consumer hook for `rules.updated` domain events. */
  handleRulesUpdatedEvent(): void {
    this.invalidate();
  }
}

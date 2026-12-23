export type RuleDataTypeValue = 'BOOLEAN' | 'INTEGER' | 'STRING' | 'JSON';
export type RuleCheckMode = 'BOOLEAN' | 'MIN' | 'MAX' | 'EQUAL';

export interface RuleCatalogueEntry {
  readonly code: string;
  readonly key: string;
  readonly dataType: RuleDataTypeValue;
  readonly defaultValue: boolean | number | string | Record<string, unknown>;
  readonly description: string;
  readonly checkMode: RuleCheckMode;
  readonly min?: number;
  readonly max?: number;
  readonly allowedValues?: readonly string[];
}

/**
 * Canonical CircleUp dynamic rules catalogue (CFG-01 to CFG-21).
 * Precedence during resolution: ORGANIZATION > REGION > GLOBAL > catalogue default.
 */
export const RULE_CATALOGUE: readonly RuleCatalogueEntry[] = [
  {
    code: 'CFG-01',
    key: 'registration.minAge',
    dataType: 'INTEGER',
    defaultValue: 18,
    description: 'Minimum completed years of age required for standard registration.',
    checkMode: 'MIN',
    min: 0,
    max: 120,
  },
  {
    code: 'CFG-02',
    key: 'registration.requireEmailVerification',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Whether new accounts must verify their email address before sign-in.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-03',
    key: 'registration.teenParentConsentRequired',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Whether teen accounts require verified guardian consent to activate.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-04',
    key: 'groups.joinMinAge',
    dataType: 'INTEGER',
    defaultValue: 13,
    description: 'Minimum completed years of age required to join a group.',
    checkMode: 'MIN',
    min: 0,
    max: 120,
  },
  {
    code: 'CFG-05',
    key: 'groups.minSize',
    dataType: 'INTEGER',
    defaultValue: 2,
    description: 'Minimum member count allowed for an active group.',
    checkMode: 'MIN',
    min: 1,
    max: 500,
  },
  {
    code: 'CFG-06',
    key: 'groups.maxSize',
    dataType: 'INTEGER',
    defaultValue: 50,
    description: 'Maximum member count allowed in a single group.',
    checkMode: 'MAX',
    min: 2,
    max: 500,
  },
  {
    code: 'CFG-07',
    key: 'groups.inviteExpirySeconds',
    dataType: 'INTEGER',
    defaultValue: 604800,
    description: 'Maximum lifetime of a group invitation link in seconds (default 7 days).',
    checkMode: 'MAX',
    min: 300,
    max: 2592000,
  },
  {
    code: 'CFG-08',
    key: 'groups.inviteMaxUses',
    dataType: 'INTEGER',
    defaultValue: 25,
    description: 'Maximum redemption count permitted per group invitation.',
    checkMode: 'MAX',
    min: 1,
    max: 1000,
  },
  {
    code: 'CFG-09',
    key: 'features.location.enabled',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Feature toggle enabling live location sharing and expiring map pins.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-10',
    key: 'features.calls.enabled',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Feature toggle enabling audio and video group calls.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-11',
    key: 'features.expenses.enabled',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Feature toggle enabling group expenses and settlements.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-12',
    key: 'features.media.enabled',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Feature toggle enabling shared photo albums and media uploads.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-13',
    key: 'features.events.enabled',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Feature toggle enabling group events, RSVPs, and reminders.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-14',
    key: 'features.polls.enabled',
    dataType: 'BOOLEAN',
    defaultValue: true,
    description: 'Feature toggle enabling group place polls.',
    checkMode: 'BOOLEAN',
  },
  {
    code: 'CFG-15',
    key: 'location.maxSharingSeconds',
    dataType: 'INTEGER',
    defaultValue: 86400,
    description: 'Maximum duration of a single live location sharing session in seconds.',
    checkMode: 'MAX',
    min: 60,
    max: 604800,
  },
  {
    code: 'CFG-16',
    key: 'location.updateMinIntervalMs',
    dataType: 'INTEGER',
    defaultValue: 2000,
    description: 'Minimum interval between accepted location updates per session in milliseconds.',
    checkMode: 'MIN',
    min: 500,
    max: 60000,
  },
  {
    code: 'CFG-17',
    key: 'location.maxPinSeconds',
    dataType: 'INTEGER',
    defaultValue: 604800,
    description: 'Maximum lifetime of a one-time expiring map pin in seconds.',
    checkMode: 'MAX',
    min: 60,
    max: 2592000,
  },
  {
    code: 'CFG-18',
    key: 'calls.maxParticipants',
    dataType: 'INTEGER',
    defaultValue: 8,
    description: 'Maximum concurrent participants allowed in a group call.',
    checkMode: 'MAX',
    min: 2,
    max: 100,
  },
  {
    code: 'CFG-19',
    key: 'calls.maxDurationSeconds',
    dataType: 'INTEGER',
    defaultValue: 3600,
    description: 'Maximum allowed duration of a group call in seconds.',
    checkMode: 'MAX',
    min: 60,
    max: 14400,
  },
  {
    code: 'CFG-20',
    key: 'media.maxImageBytes',
    dataType: 'INTEGER',
    defaultValue: 10485760,
    description: 'Maximum size of a single uploaded image in bytes (default 10 MB).',
    checkMode: 'MAX',
    min: 1024,
    max: 104857600,
  },
  {
    code: 'CFG-21',
    key: 'media.groupStorageQuotaBytes',
    dataType: 'INTEGER',
    defaultValue: 524288000,
    description: 'Total media storage quota per group in bytes (default 500 MB).',
    checkMode: 'MAX',
    min: 1048576,
    max: 107374182400,
  },
] as const;

export const RULE_CATALOGUE_BY_KEY: ReadonlyMap<string, RuleCatalogueEntry> = new Map(
  RULE_CATALOGUE.map(entry => [entry.key, entry]),
);

export const RULE_CATALOGUE_BY_CODE: ReadonlyMap<string, RuleCatalogueEntry> = new Map(
  RULE_CATALOGUE.map(entry => [entry.code, entry]),
);

export function getRuleCatalogueEntry(key: string): RuleCatalogueEntry | undefined {
  return RULE_CATALOGUE_BY_KEY.get(key);
}

export const PAIRED_MIN_MAX_RULES: ReadonlyArray<{ minKey: string; maxKey: string }> = [
  { minKey: 'groups.minSize', maxKey: 'groups.maxSize' },
];

export type { UUID } from './identifiers';
export interface PageRequest { limit?: number; cursor?: string; }
export interface PageInfo { nextCursor?: string; }
export interface ApiError { code: string; message: string; requestId: string; }
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_GRPC_DEADLINE_MS = 3000;
export * from './events';
export * from './errors';
export * from './metadata';
export * from './polling';
export * from './rules-client';

import type { UUID } from './identifiers';
export type { UUID } from './identifiers';
export type AccountRole = 'USER' | 'ADMIN' | 'MODERATOR';
export type GroupRole = 'OWNER' | 'ADMIN' | 'MEMBER';
export interface ActorContext { userId: UUID; roles: AccountRole[]; requestId: UUID; }
export interface PageRequest { limit?: number; cursor?: string; }
export interface PageInfo { nextCursor?: string; }
export interface ApiError { code: string; message: string; requestId: UUID; }
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
export const DEFAULT_GRPC_DEADLINE_MS = 3000;
export * from './events';

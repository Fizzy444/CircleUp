import { Code, ConnectError, ConnectRouter, HandlerContext } from '@connectrpc/connect';
import { Metadata } from '@grpc/grpc-js';
import { ClientGrpc } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import {
  IDEMPOTENCY_KEY_HEADER,
  REQUEST_ID_HEADER,
  applyActorMetadata,
  parseActorContext,
  readIdempotencyKey,
  readRequestId,
  toSafeClientError,
} from '@circleup/common';
import { Channel, NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';

type Options = { deadline: Date };
type Rpc<I, O> = (input: I, metadata: Metadata, options: Options) => Observable<O>;
type RawTimestamp = { seconds?: string | number; nanos?: number };

interface RawPreference {
  id: string;
  userId: string;
  channel: number;
  category: string;
  enabled: boolean;
  guardianLocked: boolean;
  lockedById?: string;
  lockedAt?: RawTimestamp;
  updatedAt?: RawTimestamp;
}

interface NotificationsClient {
  enqueueNotification: Rpc<{ userId: string; templateKey: string; deduplicationKey: string; channel: number }, { notificationId: string }>;
  listNotifications: Rpc<{ page?: { limit?: number; cursor?: string } }, { notificationIds: string[]; page?: { nextCursor?: string } }>;
  getPreferences: Rpc<{ userId?: string }, { preferences?: RawPreference[] }>;
  updatePreference: Rpc<{ channel: number; category: string; enabled: boolean }, { preference?: RawPreference }>;
  setGuardianLock: Rpc<{ userId: string; channel: number; category: string; locked: boolean; enabled?: boolean }, { preference?: RawPreference }>;
  checkPreference: Rpc<{ userId: string; channel: number; category: string }, { allowed: boolean; enabled: boolean; guardianLocked: boolean }>;
}

function toProtoTimestamp(ts?: RawTimestamp) {
  return ts ? { seconds: BigInt(ts.seconds ?? 0), nanos: Number(ts.nanos ?? 0) } : undefined;
}

function toProtoPreference(pref?: RawPreference) {
  if (!pref) return undefined;
  return {
    id: pref.id,
    userId: pref.userId,
    channel: pref.channel as Channel,
    category: pref.category,
    enabled: pref.enabled,
    guardianLocked: pref.guardianLocked,
    ...(pref.lockedById ? { lockedById: pref.lockedById } : {}),
    lockedAt: toProtoTimestamp(pref.lockedAt),
    updatedAt: toProtoTimestamp(pref.updatedAt),
  };
}

export function createNotificationsRoutes(notificationsClient: ClientGrpc) {
  const notifications = notificationsClient.getService<NotificationsClient>('NotificationsService');

  async function relay<I, O>(input: I, ctx: HandlerContext, call: Rpc<I, O>, timeout = 10_000): Promise<O> {
    const requestId = readRequestId(ctx.requestHeader) ?? randomUUID();
    const metadata = new Metadata();
    metadata.set(REQUEST_ID_HEADER, requestId);
    const actor = parseActorContext(ctx.requestHeader, requestId);
    if (actor) {
      applyActorMetadata(metadata, actor);
    }
    const idempotencyKey = readIdempotencyKey(ctx.requestHeader);
    if (idempotencyKey) {
      metadata.set(IDEMPOTENCY_KEY_HEADER, idempotencyKey);
    }
    ctx.responseHeader.set(REQUEST_ID_HEADER, requestId);
    ctx.responseHeader.set('cache-control', 'no-store');
    try {
      return await firstValueFrom(call(input, metadata, { deadline: new Date(Date.now() + timeout) }));
    } catch (error) {
      const safe = toSafeClientError(error, requestId);
      throw new ConnectError(safe.message, safe.code as Code, {
        [REQUEST_ID_HEADER]: requestId,
        'cache-control': 'no-store',
      });
    }
  }

  return (router: ConnectRouter) => {
    router.service(NotificationsService, {
      enqueueNotification: (request, ctx) =>
        relay(
          {
            userId: request.userId,
            templateKey: request.templateKey,
            deduplicationKey: request.deduplicationKey,
            channel: request.channel,
          },
          ctx,
          notifications.enqueueNotification,
        ),
      listNotifications: (request, ctx) =>
        relay(
          { page: request.page ? { limit: request.page.limit, cursor: request.page.cursor } : undefined },
          ctx,
          notifications.listNotifications,
        ),
      getPreferences: async (request, ctx) => {
        const res = await relay({ userId: request.userId }, ctx, notifications.getPreferences);
        return {
          preferences: (res.preferences ?? [])
            .map(toProtoPreference)
            .filter((item): item is NonNullable<typeof item> => item !== undefined),
        };
      },
      updatePreference: async (request, ctx) => {
        const res = await relay(
          { channel: request.channel, category: request.category, enabled: request.enabled },
          ctx,
          notifications.updatePreference,
        );
        return { preference: toProtoPreference(res.preference) };
      },
      setGuardianLock: async (request, ctx) => {
        const res = await relay(
          {
            userId: request.userId,
            channel: request.channel,
            category: request.category,
            locked: request.locked,
            enabled: request.enabled,
          },
          ctx,
          notifications.setGuardianLock,
        );
        return { preference: toProtoPreference(res.preference) };
      },
      checkPreference: (request, ctx) =>
        relay(
          { userId: request.userId, channel: request.channel, category: request.category },
          ctx,
          notifications.checkPreference,
        ),
    });
  };
}

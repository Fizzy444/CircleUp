import { RulesService } from '@circleup/generated/web/rules/v1/rules_pb';
import { PlacesService } from '@circleup/generated/web/admin/v1/places_pb';
import { Code, ConnectError, createClient, type Interceptor } from '@connectrpc/connect';
import { createGrpcWebTransport } from '@connectrpc/connect-web';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { BrowserSessionService } from '@circleup/generated/web/gateway/v1/browser_session_pb';
import { AdminService } from '@circleup/generated/web/admin/v1/admin_pb';
import { AdminDirectoryService } from '@circleup/generated/web/admin/v1/directory_pb';
import { AdminAuditDashboardService } from '@circleup/generated/web/admin/v1/audit_pb';
import { ModerationQueueService } from '@circleup/generated/web/admin/v1/moderation_pb';
import { AdminIdentityGroupOpsService } from '@circleup/generated/web/admin/v1/admin_ops_pb';
import { NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';

const baseUrl = process.env.NEXT_PUBLIC_GRPC_URL ?? 'http://localhost:3000';
const fetchWithCredentials: typeof globalThis.fetch = (input, init) =>
  globalThis.fetch(input, { ...init, credentials: 'include' });

const sessionTransport = createGrpcWebTransport({ baseUrl, fetch: fetchWithCredentials });
export const session = createClient(BrowserSessionService, sessionTransport);

let renewal: Promise<boolean> | undefined;
export function renewSession(): Promise<boolean> {
  if (!renewal) {
    const refresh = async () => (await session.renew({})).signedIn;
    const run = async () =>
      typeof navigator !== 'undefined' && navigator.locks
        ? await navigator.locks.request('circleup-session-renewal', refresh)
        : await refresh();
    renewal = run().finally(() => {
      renewal = undefined;
    });
  }
  return renewal;
}

const renewOnUnauthenticated: Interceptor = next => async req => {
  try {
    return await next(req);
  } catch (error) {
    if (
      req.service.typeName !== BrowserSessionService.typeName &&
      ConnectError.from(error).code === Code.Unauthenticated &&
      (await renewSession().catch(() => false))
    ) {
      return await next(req);
    }
    throw error;
  }
};

const transport = createGrpcWebTransport({
  baseUrl,
  fetch: fetchWithCredentials,
  interceptors: [renewOnUnauthenticated],
});

export const identity = createClient(IdentityService, transport);
export const directory = createClient(AdminDirectoryService, transport);
export const audit = createClient(AdminAuditDashboardService, transport);
export const moderation = createClient(ModerationQueueService, transport);
export const admin = createClient(AdminService, transport);
export const operations = createClient(AdminIdentityGroupOpsService, transport);
export const notifications = createClient(NotificationsService, transport);

export const places=createClient(PlacesService,transport);
export const rules=createClient(RulesService,transport);

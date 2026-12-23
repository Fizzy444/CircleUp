import { createClient } from '@connectrpc/connect';
import { createGrpcWebTransport } from '@connectrpc/connect-web';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { EmailVerificationService } from '@circleup/generated/web/identity/v1/verification_pb';
import { BrowserSessionService } from '@circleup/generated/web/gateway/v1/browser_session_pb';
import { NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { AdminService } from '@circleup/generated/web/admin/v1/admin_pb';
import { ModerationQueueService } from '@circleup/generated/web/admin/v1/moderation_pb';

export const transport = createGrpcWebTransport({
  baseUrl: process.env.NEXT_PUBLIC_GRPC_URL ?? 'http://localhost:3000',
  fetch: (input, init) => globalThis.fetch(input, { ...init, credentials: 'include' }),
});
export const identityClient = createClient(IdentityService, transport);
export const verificationClient = createClient(EmailVerificationService, transport);
export const browserSessionClient = createClient(BrowserSessionService, transport);
export const notificationsClient = createClient(NotificationsService, transport);
export const reportClient = createClient(AdminService, transport);
export const blockClient = createClient(ModerationQueueService, transport);

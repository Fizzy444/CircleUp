import { createClient } from '@connectrpc/connect';
import { createGrpcWebTransport } from '@connectrpc/connect-web';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { EmailVerificationService } from '@circleup/generated/web/identity/v1/verification_pb';
import { BrowserSessionService } from '@circleup/generated/web/gateway/v1/browser_session_pb';
import { NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { AdminService } from '@circleup/generated/web/admin/v1/admin_pb';
import { ModerationQueueService } from '@circleup/generated/web/admin/v1/moderation_pb';
import { GroupsService } from '@circleup/generated/web/groups/v1/groups_pb';
import { RulesService } from '@circleup/generated/web/rules/v1/rules_pb';
import { LocationService } from '@circleup/generated/web/location/v1/location_pb';
import { CallsService } from '@circleup/generated/web/calls/v1/calls_pb';
import { GuardianService } from '@circleup/generated/web/guardian/v1/guardian_pb';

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
export const groupsClient = createClient(GroupsService, transport);
export const rulesClient = createClient(RulesService, transport);
export const locationClient = createClient(LocationService, transport);
export const callsClient = createClient(CallsService, transport);
export const guardianClient = createClient(GuardianService, transport);

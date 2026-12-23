import { createClient } from '@connectrpc/connect';
import { createGrpcWebTransport } from '@connectrpc/connect-web';
import { fetch } from 'expo/fetch';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { LoginService } from '@circleup/generated/web/identity/v1/login_pb';
import { EmailVerificationService } from '@circleup/generated/web/identity/v1/verification_pb';
import { NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { AdminService } from '@circleup/generated/web/admin/v1/admin_pb';
import { ModerationQueueService } from '@circleup/generated/web/admin/v1/moderation_pb';

export const transport = createGrpcWebTransport({ baseUrl: process.env.EXPO_PUBLIC_GRPC_URL ?? 'http://localhost:3000', fetch: fetch as unknown as typeof globalThis.fetch });
export const identityClient = createClient(IdentityService, transport);
export const loginClient = createClient(LoginService, transport);
export const verificationClient = createClient(EmailVerificationService, transport);
export const notificationsClient = createClient(NotificationsService, transport);
export const reportClient = createClient(AdminService, transport);
export const blockClient = createClient(ModerationQueueService, transport);

import { createClient } from '@connectrpc/connect';
import { createGrpcWebTransport } from '@connectrpc/connect-web';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { EmailVerificationService } from '@circleup/generated/web/identity/v1/verification_pb';
import { BrowserSessionService } from '@circleup/generated/web/gateway/v1/browser_session_pb';

const transport = createGrpcWebTransport({
  baseUrl: process.env.NEXT_PUBLIC_GRPC_URL ?? 'http://localhost:3000',
  fetch: (input, init) => globalThis.fetch(input, { ...init, credentials: 'include' }),
});
export const identityClient = createClient(IdentityService, transport);
export const verificationClient = createClient(EmailVerificationService, transport);
export const browserSessionClient = createClient(BrowserSessionService, transport);

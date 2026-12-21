import { createClient } from '@connectrpc/connect';
import { createGrpcWebTransport } from '@connectrpc/connect-web';
import { fetch } from 'expo/fetch';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
import { LoginService } from '@circleup/generated/web/identity/v1/login_pb';

const transport = createGrpcWebTransport({ baseUrl: process.env.EXPO_PUBLIC_GRPC_URL ?? 'http://localhost:3000', fetch: fetch as unknown as typeof globalThis.fetch });
export const identityClient = createClient(IdentityService, transport);
export const loginClient = createClient(LoginService, transport);

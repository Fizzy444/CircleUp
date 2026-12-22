import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ClientGrpc } from '@nestjs/microservices';
import { connectNodeAdapter } from '@connectrpc/connect-node';
import { cors } from '@connectrpc/connect';
import { createServer } from 'node:http2';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { DEFAULT_SERVICE_PORTS, listEnv, portEnv } from '@circleup/config';
import { REQUEST_ID_HEADER } from '@circleup/common';
import { AppModule } from './app.module';
import { CORE_GRPC, NOTIFICATIONS_GRPC, isActiveGatewayGrpcPath } from './grpc-clients/service-registry';
import { createAuthInterceptor } from './auth/auth-guard';
import { createAuthRoutes } from './auth/auth-rpc';
import { createNotificationsRoutes } from './notifications/notifications-rpc';
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const allowedOrigins = new Set(listEnv('GATEWAY_ALLOWED_ORIGINS', ['http://localhost:3001', 'http://localhost:3002']));
  app.enableCors({ origin: (origin: string | undefined, callback: (error: Error | null, allowed: boolean) => void) => callback(null, Boolean(origin && allowedOrigins.has(origin))), credentials: true, methods: [...cors.allowedMethods], allowedHeaders: [...cors.allowedHeaders, REQUEST_ID_HEADER], exposedHeaders: [...cors.exposedHeaders, REQUEST_ID_HEADER] });
  const core = app.get<ClientGrpc>(CORE_GRPC);
  const notifications = app.get<ClientGrpc>(NOTIFICATIONS_GRPC);
  const authRoutes = createAuthRoutes(core, allowedOrigins);
  const notificationsRoutes = createNotificationsRoutes(notifications);
  const handler = connectNodeAdapter({
    routes: router => {
      authRoutes(router);
      notificationsRoutes(router);
    },
    interceptors: [createAuthInterceptor({ allowedOrigins })],
    connect: false,
    grpc: true,
    grpcWeb: true,
    readMaxBytes: 64 * 1024,
  });
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (isActiveGatewayGrpcPath(req.url)) return handler(req, res);
    next();
  });
  const native = createServer(handler);
  native.listen(portEnv('GATEWAY_GRPC_PORT', DEFAULT_SERVICE_PORTS.gatewayGrpc));
  app.getHttpServer().once('close', () => native.close());
  await app.listen(portEnv('PORT', DEFAULT_SERVICE_PORTS.gatewayHttp));
}
void bootstrap();

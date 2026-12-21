import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ClientGrpc } from '@nestjs/microservices';
import { connectNodeAdapter } from '@connectrpc/connect-node';
import { cors } from '@connectrpc/connect';
import { createServer } from 'node:http2';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppModule } from './app.module';
import { CORE_GRPC } from './core-client/core-client.module';
import { createAuthRoutes } from './auth/auth-rpc';
async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  const allowedOrigins = new Set((process.env.GATEWAY_ALLOWED_ORIGINS ?? 'http://localhost:3001,http://localhost:3002').split(',').map(origin => origin.trim()).filter(Boolean));
  app.enableCors({ origin: (origin: string | undefined, callback: (error: Error | null, allowed: boolean) => void) => callback(null, Boolean(origin && allowedOrigins.has(origin))), credentials: true, methods: [...cors.allowedMethods], allowedHeaders: [...cors.allowedHeaders], exposedHeaders: [...cors.exposedHeaders, 'x-request-id'] });
  const core = app.get<ClientGrpc>(CORE_GRPC);
  const handler = connectNodeAdapter({ routes: createAuthRoutes(core, allowedOrigins), connect: false, grpc: true, grpcWeb: true, readMaxBytes: 64 * 1024 });
  app.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (/^\/(identity|gateway|common)\.v1\./.test(req.url ?? '')) return handler(req, res);
    next();
  });
  const native = createServer(handler);
  native.listen(Number(process.env.GATEWAY_GRPC_PORT ?? 50050));
  app.getHttpServer().once('close', () => native.close());
  await app.listen(Number(process.env.PORT ?? 3000));
}
void bootstrap();

import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { resolve } from 'node:path';
import { AppModule } from './app.module';
import { grpcAddress } from './config';
const protoRoot = resolve(__dirname, '../../../packages/proto');
async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
    transport: Transport.GRPC,
    options: { url: grpcAddress, package: ["common.v1", "notifications.v1"], protoPath: ["common/v1/health.proto", "notifications/v1/notifications.proto", "notifications/v1/verification_email.proto"].map(file => resolve(protoRoot, file)), loader: { includeDirs: [protoRoot] } },
  });
  app.enableShutdownHooks();
  app.enableShutdownHooks();
  await app.listen();
}
void bootstrap();

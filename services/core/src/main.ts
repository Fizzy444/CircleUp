import 'reflect-metadata';
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { MicroserviceOptions, Transport } from '@nestjs/microservices';
import { resolve } from 'node:path';
import { AppModule } from './app.module';
import { grpcAddress } from './config';
const protoRoot = resolve(__dirname, '../../../packages/proto');
async function bootstrap() {
  const app = await NestFactory.createMicroservice<MicroserviceOptions>(AppModule, {
    transport: Transport.GRPC,
    options: { url: grpcAddress, package: ["common.v1", "identity.v1", "groups.v1", "rules.v1", "admin.v1", "guardian.v1"], protoPath: ["common/v1/health.proto", "identity/v1/identity.proto", "identity/v1/login.proto", "identity/v1/verification.proto", "groups/v1/groups.proto", "rules/v1/rules.proto", "admin/v1/places.proto", "admin/v1/admin.proto", "admin/v1/directory.proto", "admin/v1/moderation.proto", "admin/v1/audit.proto", "admin/v1/admin_ops.proto", "guardian/v1/guardian.proto"].map(file => resolve(protoRoot, file)), loader: { includeDirs: [protoRoot] } },
  });
  app.enableShutdownHooks();
  await app.listen();
}
void bootstrap();

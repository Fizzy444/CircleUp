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
    options: { url: grpcAddress, package: ["common.v1", "rules.v1"], protoPath: ["common/v1/health.proto", "rules/v1/rules.proto"].map(file => resolve(protoRoot, file)), loader: { includeDirs: [protoRoot] } },
  });
  app.enableShutdownHooks();
  await app.listen();
}
void bootstrap();

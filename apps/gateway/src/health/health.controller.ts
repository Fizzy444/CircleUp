import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { credentials, loadPackageDefinition, Metadata, ServiceError } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

interface HealthClient {
  check(request: object, metadata: Metadata, options: { deadline: Date }, callback: (error: ServiceError | null, result: { service: string; status: number }) => void): void;
  close(): void;
}
@Controller('api/v1/health')
export class HealthController {
  @Get()
  local() { return { status: 'ok' }; }

  @Get('identity')
  async identity() {
    const root = resolve(__dirname, '../../../../packages/proto');
    const pkg = loadPackageDefinition(loadSync(resolve(root, 'common/v1/health.proto'), { includeDirs: [root] })) as unknown as { common: { v1: { HealthService: new (address: string, creds: ReturnType<typeof credentials.createInsecure>) => HealthClient } } };
    const client = new pkg.common.v1.HealthService(process.env.IDENTITY_GROUPS_GRPC_ADDRESS ?? 'localhost:50051', credentials.createInsecure());
    const metadata = new Metadata();
    metadata.set('x-request-id', randomUUID());
    try {
      return await new Promise((resolve, reject) => {
        client.check({}, metadata, { deadline: new Date(Date.now() + 3000) }, (error, result) => error ? reject(new ServiceUnavailableException('Identity health check unavailable')) : resolve(result));
      });
    } finally { client.close(); }
  }
}

import { Controller, Get, Inject, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { Metadata } from '@grpc/grpc-js';
import { ClientGrpc } from '@nestjs/microservices';
import { randomUUID } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import { CORE_GRPC } from '../core-client/core-client.module';

interface HealthClient {
  check(request: object, metadata: Metadata, options: { deadline: Date }): Observable<{ service: string; status: number }>;
}
@Controller('api/v1/health')
export class HealthController implements OnModuleInit {
  private client!: HealthClient;

  constructor(@Inject(CORE_GRPC) private readonly core: ClientGrpc) {}

  onModuleInit() {
    this.client = this.core.getService<HealthClient>('HealthService');
  }

  @Get()
  local() { return { status: 'ok' }; }

  @Get(['core', 'identity'])
  async coreHealth() {
    const metadata = new Metadata();
    metadata.set('x-request-id', randomUUID());
    try {
      return await firstValueFrom(this.client.check({}, metadata, { deadline: new Date(Date.now() + 3000) }));
    } catch {
      throw new ServiceUnavailableException('Core health check unavailable');
    }
  }
}

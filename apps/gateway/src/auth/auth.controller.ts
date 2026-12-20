import { Body, Controller, HttpException, Inject, OnModuleInit, Post } from '@nestjs/common';
import { ClientGrpc } from '@nestjs/microservices';
import { Metadata, status } from '@grpc/grpc-js';
import { randomUUID } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import { CORE_GRPC } from '../core-client/core-client.module';

interface RegistrationClient {
  registerUser(input: Record<string, unknown>, metadata: Metadata, options: { deadline: Date }): Observable<{ userId: string; displayName: string; accountStatus: string }>;
}

const fields = new Set(['email', 'password', 'dateOfBirth', 'regionId', 'organizationId', 'displayName']);

@Controller('api/v1/auth')
export class AuthController implements OnModuleInit {
  private identity!: RegistrationClient;

  constructor(@Inject(CORE_GRPC) private readonly core: ClientGrpc) {}

  onModuleInit() {
    this.identity = this.core.getService<RegistrationClient>('IdentityService');
  }

  @Post('register')
  async register(@Body() input: unknown) {
    const requestId = randomUUID();
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.entries(input).some(([key, value]) => !fields.has(key) || typeof value !== 'string')) {
      throw new HttpException({ code: 'INVALID_ARGUMENT', message: 'Invalid registration fields.', requestId }, 400);
    }
    const metadata = new Metadata();
    metadata.set('x-request-id', requestId);
    try {
      return await firstValueFrom(this.identity.registerUser(input as Record<string, unknown>, metadata, { deadline: new Date(Date.now() + 10000) }));
    } catch (error) {
      const rpc = error as { code?: number; details?: string };
      const mapped = {
        [status.INVALID_ARGUMENT]: [400, 'INVALID_ARGUMENT'],
        [status.ALREADY_EXISTS]: [409, 'ALREADY_EXISTS'],
        [status.FAILED_PRECONDITION]: [503, 'FAILED_PRECONDITION'],
        [status.UNAVAILABLE]: [503, 'UNAVAILABLE'],
        [status.DEADLINE_EXCEEDED]: [504, 'DEADLINE_EXCEEDED'],
      } as Record<number, [number, string]>;
      const [http, code] = mapped[rpc.code ?? -1] ?? [500, 'INTERNAL'];
      throw new HttpException({ code, message: http < 500 ? rpc.details ?? 'Registration failed.' : 'Registration is temporarily unavailable.', requestId }, http);
    }
  }
}

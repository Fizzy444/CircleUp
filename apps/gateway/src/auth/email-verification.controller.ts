import { Body, Controller, HttpCode, HttpException, Inject, OnModuleInit, Post } from '@nestjs/common';
import { ClientGrpc } from '@nestjs/microservices';
import { Metadata, status } from '@grpc/grpc-js';
import { randomUUID } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import { CORE_GRPC } from '../core-client/core-client.module';

interface Client {
  requestVerification(input: { email: string }, metadata: Metadata, options: { deadline: Date }): Observable<{ accepted: boolean }>;
  verifyEmail(input: { token: string }, metadata: Metadata, options: { deadline: Date }): Observable<{ userId: string; accountStatus: string }>;
}

@Controller('api/v1/auth')
export class EmailVerificationController implements OnModuleInit {
  private client!: Client;
  constructor(@Inject(CORE_GRPC) private readonly core: ClientGrpc) {}
  onModuleInit() { this.client = this.core.getService<Client>('EmailVerificationService'); }

  @Post('request-verification')
  @HttpCode(202)
  request(@Body() body: unknown) {
    return this.relay(body, 'email', (value, metadata, options) => this.client.requestVerification({ email: value }, metadata, options));
  }

  @Post('verify-email')
  @HttpCode(200)
  verify(@Body() body: unknown) {
    return this.relay(body, 'token', (value, metadata, options) => this.client.verifyEmail({ token: value }, metadata, options));
  }

  private async relay<T>(body: unknown, field: string, call: (value: string, metadata: Metadata, options: { deadline: Date }) => Observable<T>) {
    const requestId = randomUUID();
    if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length !== 1 || typeof (body as Record<string, unknown>)[field] !== 'string') {
      throw new HttpException({ code: 'INVALID_ARGUMENT', message: 'Invalid verification request.', requestId }, 400);
    }
    const metadata = new Metadata();
    metadata.set('x-request-id', requestId);
    try { return await firstValueFrom(call((body as Record<string, string>)[field], metadata, { deadline: new Date(Date.now() + 15000) })); }
    catch (error) {
      const rpc = error as { code?: number; details?: string };
      if (rpc.code === status.INVALID_ARGUMENT) throw new HttpException({ code: 'INVALID_ARGUMENT', message: rpc.details ?? 'Invalid verification request.', requestId }, 400);
      throw new HttpException({ code: 'UNAVAILABLE', message: 'Verification is temporarily unavailable.', requestId }, 503);
    }
  }
}

import { Body, Controller, Header, HttpCode, HttpException, Inject, OnModuleInit, Post } from '@nestjs/common';
import { ClientGrpc } from '@nestjs/microservices';
import { Metadata, status } from '@grpc/grpc-js';
import { randomUUID } from 'node:crypto';
import { Observable, firstValueFrom } from 'rxjs';
import { CORE_GRPC } from '../core-client/core-client.module';

interface Client {
  login(input: { email: string; password: string }, metadata: Metadata, options: { deadline: Date }): Observable<{ accessToken: string; refreshToken: string; expiresIn: number }>;
  refreshSession(input: { refreshToken: string }, metadata: Metadata, options: { deadline: Date }): Observable<{ accessToken: string; refreshToken: string; expiresIn: number; refreshExpiresIn: number }>;
}

@Controller('api/v1/auth')
export class LoginController implements OnModuleInit {
  private client!: Client;
  constructor(@Inject(CORE_GRPC) private readonly core: ClientGrpc) {}
  onModuleInit() { this.client = this.core.getService<Client>('LoginService'); }

  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(@Body() input: unknown) {
    const requestId = randomUUID();
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 2 || typeof (input as Record<string, unknown>).email !== 'string' || typeof (input as Record<string, unknown>).password !== 'string') {
      throw new HttpException({ code: 'INVALID_ARGUMENT', message: 'Enter your email and password.', requestId }, 400);
    }
    const metadata = new Metadata();
    metadata.set('x-request-id', requestId);
    try { return await firstValueFrom(this.client.login(input as { email: string; password: string }, metadata, { deadline: new Date(Date.now() + 10000) })); }
    catch (error) {
      const rpc = error as { code?: number };
      if (rpc.code === status.UNAUTHENTICATED) throw new HttpException({ code: 'UNAUTHENTICATED', message: 'Invalid email or password, or account is unavailable.', requestId }, 401);
      throw new HttpException({ code: 'UNAVAILABLE', message: 'Login is temporarily unavailable.', requestId }, 503);
    }
  }

  @Post('refresh')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async refresh(@Body() input: unknown) {
    const requestId = randomUUID();
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || typeof (input as Record<string, unknown>).refreshToken !== 'string') {
      throw new HttpException({ code: 'INVALID_ARGUMENT', message: 'Invalid session renewal request.', requestId }, 400);
    }
    const metadata = new Metadata();
    metadata.set('x-request-id', requestId);
    try {
      return await firstValueFrom(this.client.refreshSession(input as { refreshToken: string }, metadata, { deadline: new Date(Date.now() + 15000) }));
    } catch (error) {
      const rpc = error as { code?: number };
      if (rpc.code === status.UNAUTHENTICATED) throw new HttpException({ code: 'UNAUTHENTICATED', message: 'Your session has expired. Sign in again.', requestId }, 401);
      throw new HttpException({ code: 'UNAVAILABLE', message: 'Session renewal is temporarily unavailable.', requestId }, 503);
    }
  }
}

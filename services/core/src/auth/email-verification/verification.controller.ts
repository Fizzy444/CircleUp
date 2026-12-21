import { Controller, Inject, Logger } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { VerificationService } from './verification.service';
import { PublicRpc } from '../grpc-auth.guard';

@PublicRpc()
@Controller()
export class VerificationController {
  private readonly logger = new Logger(VerificationController.name);
  constructor(@Inject(VerificationService) private readonly verification: VerificationService) {}

  @GrpcMethod('EmailVerificationService', 'RequestVerification')
  async request(input: { email?: unknown }) {
    try { return await this.verification.request(input.email); }
    catch (error) {
      if (error instanceof RpcException) throw error;
      this.logger.error('Verification request failed', error instanceof Error ? error.name : undefined);
      throw new RpcException({ code: status.INTERNAL, message: 'Verification is temporarily unavailable.' });
    }
  }

  @GrpcMethod('EmailVerificationService', 'VerifyEmail')
  async verify(input: { token?: unknown }) {
    try { return await this.verification.verify(input.token); }
    catch (error) { if (error instanceof RpcException) throw error; throw new RpcException({ code: status.INTERNAL, message: 'Verification is temporarily unavailable.' }); }
  }
}

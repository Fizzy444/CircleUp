import { Controller, Inject, Logger } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { Metadata, status } from '@grpc/grpc-js';
import { readRequestId } from '@circleup/common';
import { AuthService } from './auth.service';
import { VerificationService } from './email-verification/verification.service';
import { PublicRpc } from './grpc-auth.guard';

@Controller()
export class AuthController {
  private readonly logger = new Logger(AuthController.name);
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(VerificationService) private readonly verification: VerificationService,
  ) {}

  @PublicRpc()
  @GrpcMethod('IdentityService', 'RegisterUser')
  async register(input: Record<string, unknown>, metadata?: Metadata) {
    try {
      const requestId = metadata ? readRequestId(metadata) : undefined;
      const account = await this.auth.register(input, requestId);
      try {
        await this.verification.request(input.email);
      } catch {
        // Registration has already committed. The pending account can request another link.
        this.logger.warn('Initial verification request failed');
      }
      return account;
    } catch (error) {
      if (error instanceof RpcException) throw error;
      throw new RpcException({ code: status.INTERNAL, message: 'Registration is temporarily unavailable.' });
    }
  }
}

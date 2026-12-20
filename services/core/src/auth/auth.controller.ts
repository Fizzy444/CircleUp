import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { AuthService } from './auth.service';

@Controller()
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @GrpcMethod('IdentityService', 'RegisterUser')
  async register(input: Record<string, unknown>) {
    try {
      return await this.auth.register(input);
    } catch (error) {
      if (error instanceof RpcException) throw error;
      throw new RpcException({ code: status.INTERNAL, message: 'Registration is temporarily unavailable.' });
    }
  }
}

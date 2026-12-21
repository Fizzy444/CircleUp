import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { LoginService } from './login.service';
import { RefreshService } from './refresh.service';
import { PublicRpc } from '../grpc-auth.guard';

@PublicRpc()
@Controller()
export class LoginController {
  constructor(@Inject(LoginService) private readonly loginService: LoginService, @Inject(RefreshService) private readonly refreshService: RefreshService) {}
  @GrpcMethod('LoginService', 'Login')
  async login(input: { email?: unknown; password?: unknown }) {
    try { return await this.loginService.login(input); }
    catch (error) { if (error instanceof RpcException) throw error; throw new RpcException({ code: status.INTERNAL, message: 'Login is temporarily unavailable.' }); }
  }
  @GrpcMethod('LoginService', 'RefreshSession')
  async refresh(input: { refreshToken?: unknown }) {
    try { return await this.refreshService.refresh(input.refreshToken); }
    catch (error) { if (error instanceof RpcException) throw error; throw new RpcException({ code: status.INTERNAL, message: 'Session renewal is temporarily unavailable.' }); }
  }
}

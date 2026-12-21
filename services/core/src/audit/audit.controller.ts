import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { Roles } from '../auth/grpc-auth.guard';

@Roles('ADMIN', 'MODERATOR')
@Controller()
export class AuditController {
  @GrpcMethod('AdminService', 'ListAuditLogs')
  listAuditLogs(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'ListAuditLogs is reserved for feature implementation' });
  }
}

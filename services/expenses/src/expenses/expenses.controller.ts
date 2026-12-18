import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class ExpensesController {
  @GrpcMethod('ExpensesService', 'CreateExpense')
  createExpense(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CreateExpense is reserved for feature implementation' });
  }
  @GrpcMethod('ExpensesService', 'RecordSettlement')
  recordSettlement(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'RecordSettlement is reserved for feature implementation' });
  }
}

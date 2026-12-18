import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class MediaController {
  @GrpcMethod('MediaService', 'CreateUpload')
  createUpload(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CreateUpload is reserved for feature implementation' });
  }
  @GrpcMethod('MediaService', 'CompleteUpload')
  completeUpload(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CompleteUpload is reserved for feature implementation' });
  }
}

import { Controller } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';

@Controller()
export class LocationController {
  @GrpcMethod('LocationService', 'StartSharing')
  startSharing(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'StartSharing is reserved for feature implementation' });
  }
  @GrpcMethod('LocationService', 'StopSharing')
  stopSharing(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'StopSharing is reserved for feature implementation' });
  }
  @GrpcMethod('LocationService', 'UpdateLocation')
  updateLocation(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'UpdateLocation is reserved for feature implementation' });
  }
  @GrpcMethod('LocationService', 'CreateMapPin')
  createMapPin(): never {
    throw new RpcException({ code: status.UNIMPLEMENTED, message: 'CreateMapPin is reserved for feature implementation' });
  }
}

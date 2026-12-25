import { Controller, Inject } from '@nestjs/common';
import { Metadata } from '@grpc/grpc-js';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { requireActorContext, toGrpcErrorPayload } from '@circleup/common';
import { DeviceTokensService } from './device-tokens.service';

@Controller()
export class PushController {
  constructor(@Inject(DeviceTokensService) private readonly deviceTokens: DeviceTokensService) {}

  private async run<T>(metadata: Metadata, handler: (actor: ReturnType<typeof requireActorContext>) => Promise<T>): Promise<T> {
    try {
      const actor = requireActorContext(metadata);
      return await handler(actor);
    } catch (error) {
      throw new RpcException(toGrpcErrorPayload(error));
    }
  }

  @GrpcMethod('NotificationsService', 'RegisterDeviceToken')
  registerDeviceToken(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.deviceTokens.registerDeviceToken(input, actor));
  }

  @GrpcMethod('NotificationsService', 'RevokeDeviceToken')
  revokeDeviceToken(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.deviceTokens.revokeDeviceToken(input, actor));
  }

  @GrpcMethod('NotificationsService', 'ListDeviceTokens')
  listDeviceTokens(_input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.deviceTokens.listDeviceTokens(actor));
  }
}

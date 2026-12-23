import { Controller, Inject } from '@nestjs/common';
import { Metadata } from '@grpc/grpc-js';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { requireActorContext, toGrpcErrorPayload } from '@circleup/common';
import { NotificationsService } from './notifications.service';

@Controller()
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}

  private async run<T>(metadata: Metadata, handler: (actor: ReturnType<typeof requireActorContext>) => Promise<T>): Promise<T> {
    try {
      const actor = requireActorContext(metadata);
      return await handler(actor);
    } catch (error) {
      throw new RpcException(toGrpcErrorPayload(error));
    }
  }

  @GrpcMethod('NotificationsService', 'EnqueueNotification')
  enqueueNotification(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.notifications.enqueueNotification(input, actor));
  }

  @GrpcMethod('NotificationsService', 'ListNotifications')
  listNotifications(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.notifications.listNotifications(input, actor));
  }

  @GrpcMethod('NotificationsService', 'MarkNotificationRead')
  markNotificationRead(input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.notifications.markNotificationRead(input, actor));
  }

  @GrpcMethod('NotificationsService', 'MarkAllNotificationsRead')
  markAllNotificationsRead(_input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.notifications.markAllNotificationsRead(actor));
  }

  @GrpcMethod('NotificationsService', 'GetUnreadCount')
  getUnreadCount(_input: Record<string, unknown>, metadata: Metadata) {
    return this.run(metadata, actor => this.notifications.getUnreadCount(actor));
  }
}

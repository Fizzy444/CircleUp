import type { ClientGrpc } from '@nestjs/microservices';
import { NotificationsService } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { createDomainRoutes } from '../grpc-clients/domain-routes';

export function createNotificationsRoutes(client: ClientGrpc) {
  return createDomainRoutes(client, 'notifications', [NotificationsService]);
}

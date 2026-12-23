import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { ActorContext } from '@circleup/common';
import { NotificationEventsConsumer } from '../events/notification-events.consumer';
import { NotificationsService } from './notifications.service';

function systemActor(userId: string, requestId: string): ActorContext {
  return { userId, roles: ['ADMIN'], requestId };
}

/**
 * Registers CU-076 inbox & push hand-off handlers onto the shared BullMQ
 * NotificationEventsConsumer created in CU-023/CU-077.
 */
@Injectable()
export class NotificationEventsRegistrar implements OnModuleInit {
  constructor(
    @Inject(NotificationEventsConsumer) private readonly consumer: NotificationEventsConsumer,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.consumer.registerHandler('user.created', async event => {
      await this.notifications.enqueueNotification(
        {
          userId: event.payload.userId,
          templateKey: 'user.welcome',
          deduplicationKey: `user.created:${event.payload.userId}`,
          channel: 'PUSH',
        },
        systemActor(event.payload.userId, event.requestId),
      );
    });

    this.consumer.registerHandler('group.member.joined', async event => {
      await this.notifications.enqueueNotification(
        {
          userId: event.payload.userId,
          templateKey: 'group.member.joined',
          deduplicationKey: `group.member.joined:${event.eventId}`,
          channel: 'PUSH',
        },
        systemActor(event.payload.userId, event.requestId),
        { payload: { groupId: event.payload.groupId } },
      );
    });

    this.consumer.registerHandler('group.member.removed', async event => {
      await this.notifications.enqueueNotification(
        {
          userId: event.payload.userId,
          templateKey: 'group.member.removed',
          deduplicationKey: `group.member.removed:${event.eventId}`,
          channel: 'PUSH',
        },
        systemActor(event.payload.userId, event.requestId),
        { payload: { groupId: event.payload.groupId } },
      );
    });

    this.consumer.registerHandler('notification.requested', async event => {
      await this.notifications.enqueueNotification(
        {
          userId: event.payload.userId,
          templateKey: event.payload.templateKey,
          deduplicationKey: event.payload.deduplicationKey,
          channel: 'PUSH',
        },
        systemActor(event.payload.userId, event.requestId),
      );
    });
  }
}

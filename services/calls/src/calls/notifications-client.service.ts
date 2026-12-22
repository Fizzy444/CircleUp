import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Metadata } from '@grpc/grpc-js';
import { ClientGrpc } from '@nestjs/microservices';
import { firstValueFrom, Observable } from 'rxjs';
import { applyActorMetadata } from '@circleup/common';
import { grpcDeadlineMs } from '../config';
import { ActorContext, NOTIFICATIONS_GRPC } from './calls.types';

const CHANNEL_PUSH = 1;

export interface NotificationsCallsPort {
  notifyIncomingCall(recipientUserId: string, callId: string, actor: ActorContext): Promise<void>;
}

interface NotificationsGrpcClient {
  enqueueNotification(
    request: { userId: string; templateKey: string; deduplicationKey: string; channel: number },
    metadata: Metadata,
    options: { deadline: Date },
  ): Observable<{ notificationId: string }>;
}

@Injectable()
export class NotificationsClientService implements OnModuleInit, NotificationsCallsPort {
  private readonly logger = new Logger(NotificationsClientService.name);
  private client!: NotificationsGrpcClient;

  constructor(@Inject(NOTIFICATIONS_GRPC) private readonly notifications: ClientGrpc) {}

  onModuleInit(): void {
    this.client = this.notifications.getService<NotificationsGrpcClient>('NotificationsService');
  }

  async notifyIncomingCall(recipientUserId: string, callId: string, actor: ActorContext): Promise<void> {
    const metadata = new Metadata();
    applyActorMetadata(metadata, actor);
    const deadline = new Date(Date.now() + grpcDeadlineMs);
    try {
      await firstValueFrom(
        this.client.enqueueNotification(
          {
            userId: recipientUserId,
            templateKey: 'call.incoming',
            deduplicationKey: `call:${callId}:user:${recipientUserId}`,
            channel: CHANNEL_PUSH,
          },
          metadata,
          { deadline },
        ),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'notification unavailable';
      this.logger.warn(
        JSON.stringify({ msg: 'call_notification_skipped', callId, recipientUserId, requestId: actor.requestId, error: message }),
      );
    }
  }
}

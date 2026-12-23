import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { PushDispatchPort, PushDispatchRequest, PushDispatchResult } from '../notifications/push-dispatch.port';
import { DeviceTokensService, maskDeviceToken } from './device-tokens.service';

export const FCM_TRANSPORT = Symbol('CIRCLEUP_FCM_TRANSPORT');

export interface FcmSendMessage {
  token: string;
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface FcmSendResult {
  ok: boolean;
  messageId?: string;
  errorCode?: 'UNREGISTERED' | 'INVALID_ARGUMENT' | 'UNAVAILABLE' | 'UNKNOWN';
}

export interface FcmTransportPort {
  send(message: FcmSendMessage): Promise<FcmSendResult>;
}

/**
 * Development/staging fallback transport used before Firebase credentials (CU-133)
 * are configured. Logs only masked token previews.
 */
@Injectable()
export class MockFcmTransport implements FcmTransportPort {
  private readonly logger = new Logger(MockFcmTransport.name);

  async send(message: FcmSendMessage): Promise<FcmSendResult> {
    const messageId = `mock-fcm-${randomUUID()}`;
    this.logger.log(
      JSON.stringify({
        msg: 'mock_fcm_accepted',
        messageId,
        tokenPreview: maskDeviceToken(message.token),
      }),
    );
    return { ok: true, messageId };
  }
}

/**
 * Firebase Cloud Messaging HTTP v1 transport using built-in fetch (zero extra dependencies).
 * Activated when FCM_PROJECT_ID and FCM_ACCESS_TOKEN are supplied.
 */
export class FcmHttpV1Transport implements FcmTransportPort {
  constructor(
    private readonly projectId: string,
    private readonly accessToken: string,
  ) {}

  async send(message: FcmSendMessage): Promise<FcmSendResult> {
    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.accessToken}`,
      },
      body: JSON.stringify({
        message: {
          token: message.token,
          notification: {
            title: message.title,
            body: message.body,
          },
          ...(message.data ? { data: message.data } : {}),
        },
      }),
    });

    if (response.ok) {
      const json = (await response.json()) as { name?: string };
      return { ok: true, messageId: json.name ?? randomUUID() };
    }

    const bodyText = await response.text().catch(() => '');
    if (response.status === 404 || bodyText.includes('UNREGISTERED')) {
      return { ok: false, errorCode: 'UNREGISTERED' };
    }
    if (response.status === 400 || bodyText.includes('INVALID_ARGUMENT')) {
      return { ok: false, errorCode: 'INVALID_ARGUMENT' };
    }
    if (response.status >= 500 || response.status === 429) {
      return { ok: false, errorCode: 'UNAVAILABLE' };
    }
    return { ok: false, errorCode: 'UNKNOWN' };
  }
}

@Injectable()
export class FcmPushDispatcher implements PushDispatchPort {
  private readonly logger = new Logger(FcmPushDispatcher.name);

  constructor(
    @Inject(DeviceTokensService) private readonly deviceTokens: DeviceTokensService,
    @Inject(FCM_TRANSPORT) private readonly transport: FcmTransportPort,
  ) {}

  async dispatchPush(request: PushDispatchRequest): Promise<PushDispatchResult> {
    const tokens = await this.deviceTokens.listActiveTokensForUser(request.userId);
    if (tokens.length === 0) {
      return { dispatched: false, deliveredCount: 0, failedCount: 0, providerMessageIds: [] };
    }

    let deliveredCount = 0;
    let failedCount = 0;
    const providerMessageIds: string[] = [];

    for (const device of tokens) {
      const result = await this.transport
        .send({
          token: device.token,
          title: request.title,
          body: request.body,
          data: {
            notificationId: request.notificationId,
            templateKey: request.templateKey,
            category: request.category,
            ...(request.data ?? {}),
          },
        })
        .catch((): FcmSendResult => ({ ok: false, errorCode: 'UNAVAILABLE' }));

      if (result.ok && result.messageId) {
        deliveredCount++;
        providerMessageIds.push(result.messageId);
      } else {
        failedCount++;
        if (result.errorCode === 'UNREGISTERED' || result.errorCode === 'INVALID_ARGUMENT') {
          await this.deviceTokens.revokeInvalidToken(device.token);
        }
      }
    }

    this.logger.log(
      JSON.stringify({
        msg: 'push_dispatch_completed',
        notificationId: request.notificationId,
        templateKey: request.templateKey,
        deliveredCount,
        failedCount,
      }),
    );

    return {
      dispatched: deliveredCount > 0,
      deliveredCount,
      failedCount,
      providerMessageIds,
    };
  }
}

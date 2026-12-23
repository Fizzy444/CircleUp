export const PUSH_DISPATCHER = Symbol('CIRCLEUP_PUSH_DISPATCHER');

export interface PushDispatchRequest {
  notificationId: string;
  userId: string;
  templateKey: string;
  title: string;
  body: string;
  category: string;
  deduplicationKey: string;
  data?: Record<string, string>;
}

export interface PushDispatchResult {
  dispatched: boolean;
  deliveredCount: number;
  failedCount: number;
  providerMessageIds: string[];
}

export interface PushDispatchPort {
  dispatchPush(request: PushDispatchRequest): Promise<PushDispatchResult>;
}

/**
 * Default placeholder dispatcher for CU-076.
 * Replaced by the DeviceToken + FCM push delivery module in CU-138.
 */
export class NoopPushDispatcher implements PushDispatchPort {
  async dispatchPush(): Promise<PushDispatchResult> {
    return {
      dispatched: false,
      deliveredCount: 0,
      failedCount: 0,
      providerMessageIds: [],
    };
  }
}

import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { GrpcAppError } from '@circleup/common';
import {
  MAX_SMS_BODY_LENGTH,
  maskPhoneNumber,
  normalizeE164Phone,
  type DeliveryResult,
  type SmsDeliveryAdapter,
  type SmsMessage,
} from './notification-adapter.types';

export interface RecordedSms {
  to: string;
  maskedTo: string;
  body: string;
  result: DeliveryResult;
}

const DEFAULT_MAX_RECORDED = 100;

/**
 * Mock SMS delivery adapter for local development and automated tests.
 * Validates E.164 recipients and message length, masks phone numbers in logs,
 * and stores a bounded in-memory ring buffer of accepted messages.
 */
export class MockSmsAdapter implements SmsDeliveryAdapter {
  private readonly logger = new Logger(MockSmsAdapter.name);
  private readonly sent: RecordedSms[] = [];

  constructor(
    private readonly options: { maxRecorded?: number; failWith?: Error } = {},
  ) {}

  async send(message: SmsMessage): Promise<DeliveryResult> {
    const normalizedPhone = normalizeE164Phone(message.to);
    if (!normalizedPhone) {
      throw GrpcAppError.invalidArgument('Recipient phone number must be in E.164 format.');
    }
    if (typeof message.body !== 'string' || message.body.trim().length === 0 || message.body.length > MAX_SMS_BODY_LENGTH) {
      throw GrpcAppError.invalidArgument(`SMS body must be 1-${MAX_SMS_BODY_LENGTH} characters.`);
    }
    if (this.options.failWith) {
      throw GrpcAppError.unavailable('SMS delivery is unavailable.');
    }

    const result: DeliveryResult = {
      provider: 'mock-sms',
      messageId: `mock-sms-${randomUUID()}`,
      acceptedAt: new Date().toISOString(),
    };
    const maskedTo = maskPhoneNumber(normalizedPhone);
    const limit = this.options.maxRecorded ?? DEFAULT_MAX_RECORDED;
    if (this.sent.length >= limit) {
      this.sent.shift();
    }
    this.sent.push({
      to: normalizedPhone,
      maskedTo,
      body: message.body.trim(),
      result,
    });
    this.logger.log(`Mock SMS accepted (to=${maskedTo}, messageId=${result.messageId})`);
    return result;
  }

  getSentMessages(): readonly RecordedSms[] {
    return this.sent;
  }

  clear(): void {
    this.sent.length = 0;
  }
}

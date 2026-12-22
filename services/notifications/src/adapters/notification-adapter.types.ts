export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface SmsMessage {
  to: string;
  body: string;
}

export interface DeliveryResult {
  provider: string;
  messageId: string;
  acceptedAt: string;
}

export interface EmailDeliveryAdapter {
  send(message: EmailMessage): Promise<DeliveryResult>;
}

export interface SmsDeliveryAdapter {
  send(message: SmsMessage): Promise<DeliveryResult>;
}

export const EMAIL_ADAPTER = Symbol('CIRCLEUP_EMAIL_ADAPTER');
export const SMS_ADAPTER = Symbol('CIRCLEUP_SMS_ADAPTER');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const E164_PHONE_PATTERN = /^\+[1-9]\d{6,14}$/;

export const MAX_EMAIL_LENGTH = 254;
export const MAX_EMAIL_SUBJECT_LENGTH = 200;
export const MAX_EMAIL_TEXT_LENGTH = 50_000;
export const MAX_SMS_BODY_LENGTH = 1600;

export function isValidEmailAddress(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= MAX_EMAIL_LENGTH && EMAIL_PATTERN.test(value.trim());
}

export function normalizeE164Phone(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const compact = value.replace(/[\s()-]/g, '');
  return E164_PHONE_PATTERN.test(compact) ? compact : null;
}

export function maskPhoneNumber(e164: string): string {
  const tail = e164.slice(-4);
  return `***${tail}`;
}

export function extractSafeErrorCode(error: unknown): string {
  if (
    error &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^[A-Z0-9_]+$/.test(error.code)
  ) {
    return error.code;
  }
  return 'UNKNOWN';
}

import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';
import { GrpcAppError } from '@circleup/common';
import {
  MAX_EMAIL_SUBJECT_LENGTH,
  MAX_EMAIL_TEXT_LENGTH,
  extractSafeErrorCode,
  isValidEmailAddress,
  type DeliveryResult,
  type EmailDeliveryAdapter,
  type EmailMessage,
} from './notification-adapter.types';

export interface SmtpConfig {
  host: string;
  port: number;
  from: string;
  secure: boolean;
  requireTLS: boolean;
  user?: string;
  pass?: string;
}

export interface EmailTransportLike {
  sendMail(options: {
    from: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<{ accepted: unknown[]; messageId?: string }>;
  close(): void;
}

function validateEmailMessage(message: EmailMessage): { to: string; subject: string; text: string; html?: string } {
  if (!isValidEmailAddress(message.to)) {
    throw GrpcAppError.invalidArgument('Invalid recipient email address.');
  }
  if (typeof message.subject !== 'string' || message.subject.trim().length === 0 || message.subject.length > MAX_EMAIL_SUBJECT_LENGTH) {
    throw GrpcAppError.invalidArgument(`Email subject must be 1-${MAX_EMAIL_SUBJECT_LENGTH} characters.`);
  }
  if (/[\r\n]/.test(message.subject)) {
    throw GrpcAppError.invalidArgument('Email subject must not contain line breaks.');
  }
  if (typeof message.text !== 'string' || message.text.trim().length === 0 || message.text.length > MAX_EMAIL_TEXT_LENGTH) {
    throw GrpcAppError.invalidArgument('Email body is invalid.');
  }
  return {
    to: message.to.trim().toLowerCase(),
    subject: message.subject.trim(),
    text: message.text,
    ...(message.html ? { html: message.html } : {}),
  };
}

export function readSmtpConfigFromEnv(): SmtpConfig | null {
  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SMTP_FROM?.trim();
  if (!host || !from) {
    return null;
  }
  const port = Number(process.env.SMTP_PORT ?? 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw GrpcAppError.failedPrecondition('SMTP port configuration is invalid.');
  }
  return {
    host,
    port,
    from,
    secure: process.env.SMTP_SECURE === 'true',
    requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASSWORD,
  };
}

export class SmtpEmailAdapter implements EmailDeliveryAdapter {
  private readonly logger = new Logger(SmtpEmailAdapter.name);

  constructor(
    private readonly getConfig: () => SmtpConfig | null = readSmtpConfigFromEnv,
    private readonly createTransport: (config: SmtpConfig) => EmailTransportLike = config =>
      nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.secure,
        requireTLS: config.requireTLS,
        auth: config.user ? { user: config.user, pass: config.pass } : undefined,
        connectionTimeout: 4000,
        greetingTimeout: 4000,
        socketTimeout: 8000,
      }),
  ) {}

  async send(message: EmailMessage): Promise<DeliveryResult> {
    const validated = validateEmailMessage(message);
    const config = this.getConfig();
    if (!config) {
      throw GrpcAppError.failedPrecondition('SMTP is not configured.');
    }

    const transport = this.createTransport(config);
    try {
      const result = await transport.sendMail({
        from: config.from,
        to: validated.to,
        subject: validated.subject,
        text: validated.text,
        ...(validated.html ? { html: validated.html } : {}),
      });
      if (!result.accepted.length) {
        throw new Error('Email rejected');
      }
      return {
        provider: 'smtp',
        messageId: result.messageId || randomUUID(),
        acceptedAt: new Date().toISOString(),
      };
    } catch (error) {
      this.logger.warn(`SMTP email delivery failed (${extractSafeErrorCode(error)})`);
      throw GrpcAppError.unavailable('Email delivery is unavailable.');
    } finally {
      transport.close();
    }
  }
}

export interface RecordedEmail {
  message: EmailMessage;
  result: DeliveryResult;
}

const DEFAULT_MAX_RECORDED = 100;

export class MockEmailAdapter implements EmailDeliveryAdapter {
  private readonly logger = new Logger(MockEmailAdapter.name);
  private readonly sent: RecordedEmail[] = [];

  constructor(
    private readonly options: { maxRecorded?: number; failWith?: Error } = {},
  ) {}

  async send(message: EmailMessage): Promise<DeliveryResult> {
    const validated = validateEmailMessage(message);
    if (this.options.failWith) {
      throw GrpcAppError.unavailable('Email delivery is unavailable.');
    }
    const result: DeliveryResult = {
      provider: 'mock-email',
      messageId: `mock-email-${randomUUID()}`,
      acceptedAt: new Date().toISOString(),
    };
    const limit = this.options.maxRecorded ?? DEFAULT_MAX_RECORDED;
    if (this.sent.length >= limit) {
      this.sent.shift();
    }
    this.sent.push({ message: validated, result });
    this.logger.debug(`Mock email accepted (messageId=${result.messageId})`);
    return result;
  }

  getSentMessages(): readonly RecordedEmail[] {
    return this.sent;
  }

  clear(): void {
    this.sent.length = 0;
  }
}

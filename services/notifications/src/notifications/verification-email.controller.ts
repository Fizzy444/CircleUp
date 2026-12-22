import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import nodemailer from 'nodemailer';

@Controller()
export class VerificationEmailController {
  private readonly logger = new Logger(VerificationEmailController.name);

  @GrpcMethod('VerificationEmailService', 'SendVerificationEmail')
  async send(input: { email?: string; verificationUrl?: string }) {
    return this.sendLinkEmail({
      email: input.email,
      url: input.verificationUrl,
      label: 'verification',
      subject: 'Verify your CircleUp email',
      buildText: link =>
        `Confirm your email address by opening this link and selecting Verify email:\n\n${link}\n\nThe link expires in 30 minutes. If you did not request it, ignore this email.`,
    });
  }

  @GrpcMethod('VerificationEmailService', 'SendPasswordResetEmail')
  async sendPasswordReset(input: { email?: string; resetUrl?: string }) {
    return this.sendLinkEmail({
      email: input.email,
      url: input.resetUrl,
      label: 'password reset',
      subject: 'Reset your CircleUp password',
      buildText: link =>
        `Reset your CircleUp password by opening this link:\n\n${link}\n\nThe link expires in 30 minutes. If you did not request a password reset, you can safely ignore this email.`,
    });
  }

  private async sendLinkEmail(input: {
    email?: string;
    url?: string;
    label: string;
    subject: string;
    buildText: (url: string) => string;
  }) {
    if (
      typeof input.email !== 'string' ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) ||
      typeof input.url !== 'string'
    ) {
      throw new RpcException({ code: status.INVALID_ARGUMENT, message: `Invalid ${input.label} email.` });
    }
    let link: URL;
    try {
      link = new URL(input.url);
    } catch {
      throw new RpcException({ code: status.INVALID_ARGUMENT, message: `Invalid ${input.label} URL.` });
    }
    if (!['https:', 'http:'].includes(link.protocol)) {
      throw new RpcException({ code: status.INVALID_ARGUMENT, message: `Invalid ${input.label} URL.` });
    }
    const host = process.env.SMTP_HOST;
    const from = process.env.SMTP_FROM;
    if (!host || !from) {
      throw new RpcException({ code: status.FAILED_PRECONDITION, message: 'SMTP is not configured.' });
    }
    const transport = nodemailer.createTransport({
      host,
      port: Number(process.env.SMTP_PORT ?? 587),
      secure: process.env.SMTP_SECURE === 'true',
      requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 4000,
      greetingTimeout: 4000,
      socketTimeout: 8000,
    });
    try {
      const result = await transport.sendMail({
        from,
        to: input.email,
        subject: input.subject,
        text: input.buildText(link.toString()),
      });
      if (!result.accepted.length) throw new Error('Email rejected');
      return { sent: true };
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)
          ? error.code
          : 'UNKNOWN';
      this.logger.warn(`SMTP ${input.label} email failed (${code})`);
      throw new RpcException({ code: status.UNAVAILABLE, message: 'Email delivery is unavailable.' });
    } finally {
      transport.close();
    }
  }
}

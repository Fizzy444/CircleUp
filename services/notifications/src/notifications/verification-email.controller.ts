import { Controller, Logger } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import nodemailer from 'nodemailer';

@Controller()
export class VerificationEmailController {
  private readonly logger = new Logger(VerificationEmailController.name);

  @GrpcMethod('VerificationEmailService', 'SendVerificationEmail')
  async send(input: { email?: string; verificationUrl?: string }) {
    if (typeof input.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) || typeof input.verificationUrl !== 'string') {
      throw new RpcException({ code: status.INVALID_ARGUMENT, message: 'Invalid verification email.' });
    }
    let link: URL;
    try { link = new URL(input.verificationUrl); }
    catch { throw new RpcException({ code: status.INVALID_ARGUMENT, message: 'Invalid verification URL.' }); }
    if (!['https:', 'http:'].includes(link.protocol)) throw new RpcException({ code: status.INVALID_ARGUMENT, message: 'Invalid verification URL.' });
    const host = process.env.SMTP_HOST;
    const from = process.env.SMTP_FROM;
    if (!host || !from) throw new RpcException({ code: status.FAILED_PRECONDITION, message: 'SMTP is not configured.' });
    const transport = nodemailer.createTransport({ host, port: Number(process.env.SMTP_PORT ?? 587), secure: process.env.SMTP_SECURE === 'true', requireTLS: process.env.SMTP_REQUIRE_TLS !== 'false',
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD } : undefined,
      connectionTimeout: 4000, greetingTimeout: 4000, socketTimeout: 8000,
    });
    try {
      const result = await transport.sendMail({ from, to: input.email, subject: 'Verify your CircleUp email', text: `Confirm your email address by opening this link and selecting Verify email:\n\n${link.toString()}\n\nThe link expires in 30 minutes. If you did not request it, ignore this email.` });
      if (!result.accepted.length) throw new Error('Email rejected');
      return { sent: true };
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error
        && typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'UNKNOWN';
      this.logger.warn(`SMTP verification email failed (${code})`);
      throw new RpcException({ code: status.UNAVAILABLE, message: 'Email delivery is unavailable.' });
    } finally { transport.close(); }
  }
}

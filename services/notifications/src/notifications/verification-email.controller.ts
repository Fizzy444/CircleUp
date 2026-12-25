import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { GrpcAppError } from '@circleup/common';
import {
  EMAIL_ADAPTER,
  isValidEmailAddress,
  type EmailDeliveryAdapter,
} from '../adapters/notification-adapter.types';

@Controller()
export class VerificationEmailController {
  constructor(@Inject(EMAIL_ADAPTER) private readonly emailAdapter: EmailDeliveryAdapter) {}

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
    if (!isValidEmailAddress(input.email) || typeof input.url !== 'string') {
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
    try {
      await this.emailAdapter.send({
        to: input.email,
        subject: input.subject,
        text: input.buildText(link.toString()),
      });
      return { sent: true };
    } catch (error) {
      if (error instanceof GrpcAppError) {
        throw new RpcException(error.toRpcPayload());
      }
      throw new RpcException({ code: status.UNAVAILABLE, message: 'Email delivery is unavailable.' });
    }
  }
}

import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ClientGrpc, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { createHash, randomBytes } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import { PrismaClient } from '../../../generated/prisma';
import { hashPassword, isValidPassword } from '../password';
import { VERIFICATION_EMAIL_GRPC } from './verification.service';

const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const tokenLifetimeMs = 30 * 60_000;
const requestCooldownMs = 60_000;

interface PasswordResetEmailClient {
  sendPasswordResetEmail(
    request: { email: string; resetUrl: string },
    options: { deadline: Date },
  ): Observable<{ sent: boolean }>;
}

/**
 * Handles forgot-password requests and single-use password reset token consumption.
 * Mirrors email verification anti-enumeration, cooldown, and lock-ordering guarantees,
 * and revokes all active refresh sessions when a password reset completes.
 */
@Injectable()
export class PasswordResetService implements OnModuleDestroy {
  private readonly logger = new Logger(PasswordResetService.name);

  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(VERIFICATION_EMAIL_GRPC) private readonly notifications: ClientGrpc,
  ) {}

  async onModuleDestroy() {
    await this.db.$disconnect();
  }

  async requestReset(email: unknown): Promise<{ accepted: boolean }> {
    if (typeof email !== 'string' || email.length > 254 || !emailPattern.test(email.trim())) {
      throw new RpcException({ code: status.INVALID_ARGUMENT, message: 'Enter a valid email address.' });
    }
    const normalized = email.trim().toLowerCase();
    const token = randomBytes(32).toString('base64url');

    const issued = await this.db.$transaction(async tx => {
      // Serialize concurrent reset requests for the same active account.
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE email = ${normalized} AND status = 'ACTIVE' FOR UPDATE`;
      const user = rows[0];
      if (!user) return null;

      const now = new Date();
      const recent = await tx.verificationToken.findFirst({
        where: {
          userId: user.id,
          purpose: 'PASSWORD_RESET',
          usedAt: null,
          createdAt: { gt: new Date(now.getTime() - requestCooldownMs) },
        },
        select: { id: true },
      });
      if (recent) return null;

      await tx.verificationToken.updateMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: now },
      });

      return tx.verificationToken.create({
        data: {
          userId: user.id,
          tokenHash: tokenHash(token),
          purpose: 'PASSWORD_RESET',
          expiresAt: new Date(now.getTime() + tokenLifetimeMs),
        },
        select: { id: true },
      });
    });

    if (issued) {
      try {
        const link = new URL(process.env.PASSWORD_RESET_URL ?? 'http://localhost:3001/reset-password');
        link.searchParams.set('token', token);
        const client = this.notifications.getService<PasswordResetEmailClient>('VerificationEmailService');
        const result = await firstValueFrom(
          client.sendPasswordResetEmail(
            { email: normalized, resetUrl: link.toString() },
            { deadline: new Date(Date.now() + 10_000) },
          ),
        );
        if (!result.sent) throw new Error('Email was not sent');
      } catch {
        await this.db.verificationToken.updateMany({
          where: { id: issued.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        this.logger.warn('Password reset email could not be delivered');
      }
    }

    // Identical response for unknown, non-active, throttled, and active accounts avoids enumeration.
    return { accepted: true };
  }

  async resetPassword(token: unknown, newPassword: unknown): Promise<{ reset: boolean }> {
    if (typeof token !== 'string' || !tokenPattern.test(token)) {
      throw this.invalidToken();
    }
    if (!isValidPassword(newPassword)) {
      throw new RpcException({
        code: status.INVALID_ARGUMENT,
        message: 'Password must contain at least 12 characters and at most 256 bytes.',
      });
    }

    // Compute scrypt hash outside the transaction to avoid holding row locks during CPU work.
    const passwordHash = await hashPassword(newPassword);

    return this.db.$transaction(async tx => {
      const now = new Date();
      const record = await tx.verificationToken.findUnique({
        where: { tokenHash: tokenHash(token) },
      });
      if (!record || record.purpose !== 'PASSWORD_RESET' || record.usedAt || record.expiresAt <= now) {
        throw this.invalidToken();
      }

      // Lock ordering matches issuance and session operations: User first, then tokens/sessions.
      const users = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${record.userId}::uuid AND status = 'ACTIVE' FOR UPDATE`;
      if (!users.length) {
        throw this.invalidToken();
      }

      const consumedAt = new Date();
      const consumed = await tx.verificationToken.updateMany({
        where: { id: record.id, purpose: 'PASSWORD_RESET', usedAt: null, expiresAt: { gt: consumedAt } },
        data: { usedAt: consumedAt },
      });
      if (consumed.count !== 1) {
        throw this.invalidToken();
      }

      await tx.verificationToken.updateMany({
        where: { userId: record.userId, purpose: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: consumedAt },
      });
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash },
        select: { id: true },
      });
      // Revoke all active refresh sessions so compromised sessions cannot survive a reset.
      await tx.userSession.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: consumedAt },
      });

      return { reset: true };
    });
  }

  private invalidToken(): RpcException {
    return new RpcException({
      code: status.INVALID_ARGUMENT,
      message: 'This password reset link is invalid or expired. Request a new link.',
    });
  }
}

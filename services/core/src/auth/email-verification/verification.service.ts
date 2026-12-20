import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ClientGrpc, RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { createHash, randomBytes } from 'node:crypto';
import { firstValueFrom, Observable } from 'rxjs';
import { PrismaClient } from '../../../generated/prisma';

export const VERIFICATION_EMAIL_GRPC = 'VERIFICATION_EMAIL_GRPC';
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
const tokenLifetimeMs = 30 * 60_000;
const requestCooldownMs = 60_000;

interface VerificationEmailClient {
  sendVerificationEmail(request: { email: string; verificationUrl: string }, options: { deadline: Date }): Observable<{ sent: boolean }>;
}

@Injectable()
export class VerificationService implements OnModuleDestroy {
  private readonly logger = new Logger(VerificationService.name);
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient, @Inject(VERIFICATION_EMAIL_GRPC) private readonly notifications: ClientGrpc) {}

  async onModuleDestroy() { await this.db.$disconnect(); }

  async request(email: unknown) {
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      throw new RpcException({ code: status.INVALID_ARGUMENT, message: 'Enter a valid email address.' });
    }
    const normalized = email.trim().toLowerCase();
    const token = randomBytes(32).toString('base64url');
    const issued = await this.db.$transaction(async tx => {
      // Serialize requests for the same pending account, including concurrent resends.
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE email = ${normalized} AND status = 'PENDING' FOR UPDATE`;
      const user = rows[0];
      if (!user) return null;
      const now = new Date();
      const recent = await tx.verificationToken.findFirst({ where: { userId: user.id, purpose: 'EMAIL', usedAt: null, createdAt: { gt: new Date(now.getTime() - requestCooldownMs) } } });
      if (recent) return null;
      await tx.verificationToken.updateMany({ where: { userId: user.id, purpose: 'EMAIL', usedAt: null }, data: { usedAt: now } });
      return tx.verificationToken.create({ data: { userId: user.id, tokenHash: tokenHash(token), purpose: 'EMAIL', expiresAt: new Date(now.getTime() + tokenLifetimeMs) }, select: { id: true } });
    });

    if (issued) {
      try {
        const link = new URL(process.env.EMAIL_VERIFICATION_URL ?? 'http://localhost:3001/verify-email');
        link.searchParams.set('token', token);
        const client = this.notifications.getService<VerificationEmailClient>('VerificationEmailService');
        const result = await firstValueFrom(client.sendVerificationEmail({ email: normalized, verificationUrl: link.toString() }, { deadline: new Date(Date.now() + 10000) }));
        if (!result.sent) throw new Error('Email was not sent');
      } catch {
        await this.db.verificationToken.updateMany({ where: { id: issued.id, usedAt: null }, data: { usedAt: new Date() } });
        this.logger.warn('Verification email could not be delivered');
      }
    }
    // The same response for unknown, active, throttled and pending addresses avoids enumeration.
    return { accepted: true };
  }

  async verify(token: unknown) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw this.invalidToken();
    return this.db.$transaction(async tx => {
      const now = new Date();
      const record = await tx.verificationToken.findUnique({ where: { tokenHash: tokenHash(token) } });
      if (!record || record.purpose !== 'EMAIL' || record.usedAt || record.expiresAt <= now) throw this.invalidToken();
      // Lock order matches issuance: user first, then verification token.
      const users = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "User" WHERE id = ${record.userId}::uuid AND status = 'PENDING' FOR UPDATE`;
      if (!users.length) throw this.invalidToken();
      const consumedAt = new Date();
      const consumed = await tx.verificationToken.updateMany({ where: { id: record.id, usedAt: null, expiresAt: { gt: consumedAt } }, data: { usedAt: consumedAt } });
      if (consumed.count !== 1) throw this.invalidToken();
      const user = await tx.user.update({ where: { id: record.userId }, data: { status: 'ACTIVE' }, select: { id: true, status: true } });
      return { userId: user.id, accountStatus: user.status };
    });
  }

  private invalidToken() { return new RpcException({ code: status.INVALID_ARGUMENT, message: 'This verification link is invalid or expired. Request a new link.' }); }
}

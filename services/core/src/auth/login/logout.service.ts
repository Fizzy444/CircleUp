import { Inject, Injectable } from '@nestjs/common';
import { PrismaClient } from '../../../generated/prisma';
import { hashRefreshToken } from '../session-tokens';

const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface LogoutResult {
  revoked: boolean;
}

/**
 * Idempotently revokes a refresh session identified by either its current refresh token
 * or a previously consumed token belonging to the same session.
 */
@Injectable()
export class LogoutService {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async logout(token: unknown): Promise<LogoutResult> {
    if (typeof token !== 'string' || !REFRESH_TOKEN_PATTERN.test(token)) {
      return { revoked: false };
    }

    const presentedHash = hashRefreshToken(token);
    return this.db.$transaction(
      async tx => {
        const current = await tx.userSession.findUnique({
          where: { refreshTokenHash: presentedHash },
          select: { id: true, userId: true },
        });
        const previous = current
          ? null
          : await tx.consumedRefreshToken.findUnique({
              where: { tokenHash: presentedHash },
              select: { session: { select: { id: true, userId: true } } },
            });
        const candidate = current ?? previous?.session;
        if (!candidate) {
          return { revoked: false };
        }

        // Match RefreshService lock ordering (User -> UserSession) to avoid deadlocks.
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${candidate.userId}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT id FROM "UserSession" WHERE id = ${candidate.id}::uuid FOR UPDATE`;
        const session = await tx.userSession.findUnique({
          where: { id: candidate.id },
          select: { id: true, revokedAt: true },
        });
        if (!session || session.revokedAt) {
          return { revoked: false };
        }

        await tx.userSession.update({
          where: { id: session.id },
          data: { revokedAt: new Date() },
        });
        return { revoked: true };
      },
      { isolationLevel: 'ReadCommitted', maxWait: 6000, timeout: 8000 },
    );
  }
}

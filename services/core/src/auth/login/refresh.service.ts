import { Inject, Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { PrismaClient } from '../../../generated/prisma';
import { accessLifetimeSeconds, createRefreshToken, hashRefreshToken, signAccessToken, signingSecret } from '../session-tokens';

function invalidSession() { return new RpcException({ code: status.UNAUTHENTICATED, message: 'Your session has expired. Sign in again.' }); }

@Injectable()
export class RefreshService {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async refresh(token: unknown) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw invalidSession();
    const secret = signingSecret();
    const presentedHash = hashRefreshToken(token);
    const rotated = await this.db.$transaction(async tx => {
      const current = await tx.userSession.findUnique({ where: { refreshTokenHash: presentedHash }, select: { id: true, userId: true } });
      const previous = current ? null : await tx.consumedRefreshToken.findUnique({ where: { tokenHash: presentedHash }, select: { session: { select: { id: true, userId: true } } } });
      const candidate = current ?? previous?.session;
      if (!candidate) return null;

      // All session issuance operations lock the user first, then the session.
      const users = await tx.$queryRaw<{ id: string; role: string; status: string }[]>`SELECT id, role, status FROM "User" WHERE id = ${candidate.userId}::uuid FOR UPDATE`;
      if (!users.length) return null;
      await tx.$queryRaw`SELECT id FROM "UserSession" WHERE id = ${candidate.id}::uuid FOR UPDATE`;
      const session = await tx.userSession.findUnique({ where: { id: candidate.id } });
      const now = new Date();
      if (!session || session.revokedAt || session.expiresAt <= now) return null;

      // If another request rotated the hash while we waited, this is also reuse.
      if (session.refreshTokenHash !== presentedHash || previous) {
        await tx.userSession.update({ where: { id: session.id }, data: { revokedAt: now } });
        return null;
      }
      if (users[0].status !== 'ACTIVE') {
        await tx.userSession.update({ where: { id: session.id }, data: { revokedAt: now } });
        return null;
      }
      const refreshExpiresIn = Math.floor((session.expiresAt.getTime() - now.getTime()) / 1000);
      if (refreshExpiresIn <= 0) return null;

      const expiresIn = Math.min(accessLifetimeSeconds, refreshExpiresIn);
      const { refreshToken, refreshTokenHash } = createRefreshToken();
      const accessToken = signAccessToken(users[0].id, users[0].role, secret, expiresIn);
      await tx.consumedRefreshToken.create({ data: { sessionId: session.id, tokenHash: presentedHash } });
      await tx.userSession.update({ where: { id: session.id }, data: { refreshTokenHash } });
      return { accessToken, refreshToken, expiresIn, refreshExpiresIn };
    }, { isolationLevel: 'ReadCommitted', maxWait: 6000, timeout: 8000 });
    // Return an error only after the transaction commits a detected replay revocation.
    if (!rotated) throw invalidSession();
    return rotated;
  }
}

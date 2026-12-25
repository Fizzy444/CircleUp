import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { scrypt, timingSafeEqual } from 'node:crypto';
import { PrismaClient } from '../../../generated/prisma';
import { accessLifetimeSeconds, createRefreshToken, refreshLifetimeMs, signAccessToken, signingSecret } from '../session-tokens';

const hashFormat = /^scrypt\$32768\$8\$3\$([a-f0-9]{32})\$([a-f0-9]{128})$/;

async function verifyPassword(password: string, stored?: string) {
  const parsed = stored?.match(hashFormat);
  const salt = parsed ? Buffer.from(parsed[1], 'hex') : Buffer.alloc(16);
  const expected = parsed ? Buffer.from(parsed[2], 'hex') : Buffer.alloc(64);
  const actual = await new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
  const matches = timingSafeEqual(actual, expected);
  return Boolean(parsed && matches);
}

function unauthorized() { return new RpcException({ code: status.UNAUTHENTICATED, message: 'Invalid email or password, or account is unavailable.' }); }

@Injectable()
export class LoginService implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}
  async onModuleDestroy() { await this.db.$disconnect(); }

  async login(input: { email?: unknown; password?: unknown }) {
    if (typeof input.email !== 'string' || input.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()) || typeof input.password !== 'string' || !input.password || Buffer.byteLength(input.password) > 256) throw unauthorized();
    const secret = signingSecret();
    const user = await this.db.user.findUnique({ where: { email: input.email.trim().toLowerCase() }, select: { id: true, passwordHash: true } });
    const matches = await verifyPassword(input.password, user?.passwordHash);
    if (!user || !matches) throw unauthorized();

    const { refreshToken, refreshTokenHash } = createRefreshToken();
    return this.db.$transaction(async tx => {
      // An account or password may change after the initial credential read.
      const rows = await tx.$queryRaw<{ id: string; role: string }[]>`SELECT id, role FROM "User" WHERE id = ${user.id}::uuid AND status = 'ACTIVE' AND "passwordHash" = ${user.passwordHash} FOR UPDATE`;
      const active = rows[0];
      if (!active) throw unauthorized();
      const accessToken = signAccessToken(active.id, active.role, secret, accessLifetimeSeconds);
      await tx.userSession.create({ data: { userId: active.id, refreshTokenHash, expiresAt: new Date(Date.now() + refreshLifetimeMs) } });
      return { accessToken, refreshToken, expiresIn: accessLifetimeSeconds };
    });
  }
}

import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { GrpcAppError, type UUID } from '@circleup/common';
import { PrismaClient } from '../../generated/prisma';

export interface ActiveAccountOptions {
  requireActiveSession?: boolean;
  requestId?: UUID;
  now?: Date;
}

export interface ActiveAccountRecord {
  id: string;
  role: string;
  status: string;
}

/**
 * Verifies that an authenticated actor's account still exists, is ACTIVE,
 * and (optionally) still has at least one non-revoked, unexpired refresh session.
 */
@Injectable()
export class ActiveAccountService implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async onModuleDestroy() {
    await this.db.$disconnect();
  }

  async assertActive(userId: UUID, options: ActiveAccountOptions = {}): Promise<ActiveAccountRecord> {
    const now = options.now ?? new Date();
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, status: true },
    });

    if (!user || user.status !== 'ACTIVE') {
      throw GrpcAppError.unauthenticated('Your session has expired. Sign in again.', options.requestId);
    }

    if (options.requireActiveSession !== false) {
      const session = await this.db.userSession.findFirst({
        where: {
          userId,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        select: { id: true },
      });
      if (!session) {
        throw GrpcAppError.unauthenticated('Your session has expired. Sign in again.', options.requestId);
      }
    }

    return user;
  }
}

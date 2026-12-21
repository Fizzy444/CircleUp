import { Inject, Injectable } from '@nestjs/common';
import { type ActorContext, GrpcAppError, hasRole, isUuid } from '@circleup/common';
import { PrismaClient } from '../../generated/prisma';
import { ActiveAccountService } from '../auth/active-account.service';

export interface GetUserResponse {
  userId: string;
  displayName: string;
  accountStatus: string;
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(PrismaClient) private readonly db: PrismaClient,
    @Inject(ActiveAccountService) private readonly activeAccount: ActiveAccountService,
  ) {}

  async getUser(input: { userId?: unknown }, actor: ActorContext): Promise<GetUserResponse> {
    if (!isUuid(input.userId)) {
      throw GrpcAppError.invalidArgument('A valid userId is required.', actor.requestId);
    }
    const targetUserId = input.userId.toLowerCase();

    await this.activeAccount.assertActive(actor.userId, { requestId: actor.requestId });

    const isSelf = targetUserId === actor.userId;
    const isPrivileged = hasRole(actor, 'ADMIN', 'MODERATOR');
    if (!isSelf && !isPrivileged) {
      throw GrpcAppError.permissionDenied('You do not have permission to view this user.', actor.requestId);
    }

    const user = await this.db.user.findUnique({
      where: { id: targetUserId },
      select: {
        id: true,
        status: true,
        profile: { select: { displayName: true } },
      },
    });
    if (!user) {
      throw GrpcAppError.notFound('User not found.', actor.requestId);
    }

    return {
      userId: user.id,
      displayName: user.profile?.displayName ?? '',
      accountStatus: user.status,
    };
  }
}

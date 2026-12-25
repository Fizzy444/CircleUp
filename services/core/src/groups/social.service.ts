import { Inject, Injectable } from '@nestjs/common';
import { GrpcAppError, type ActorContext } from '@circleup/common';
import { PrismaClient, type Prisma } from '../../generated/prisma';
import { parseUuid } from './groups.types';

type Input = Record<string, unknown>;
const DM_PAGE_SIZE = 50;

function pairKey(a: string, b: string): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

@Injectable()
export class SocialService {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  private async blockedSet(tx: Prisma.TransactionClient, userId: string): Promise<Set<string>> {
    const rows = await tx.userBlock.findMany({
      where: { OR: [{ blockerId: userId }, { blockedUserId: userId }] },
      select: { blockerId: true, blockedUserId: true },
    });
    return new Set(rows.map(r => (r.blockerId === userId ? r.blockedUserId : r.blockerId)));
  }

  private async assertAcceptedFriend(tx: Prisma.TransactionClient, userId: string, peerId: string, requestId?: string) {
    if (userId === peerId) {
      throw GrpcAppError.invalidArgument('You cannot message yourself.', requestId);
    }
    const blocked = await this.blockedSet(tx, userId);
    if (blocked.has(peerId)) {
      throw GrpcAppError.permissionDenied('Direct messages are unavailable for this user.', requestId);
    }
    const rel = await tx.friendship.findFirst({
      where: {
        status: 'ACCEPTED',
        OR: [
          { requesterId: userId, addresseeId: peerId },
          { requesterId: peerId, addresseeId: userId },
        ],
      },
      select: { id: true },
    });
    if (!rel) {
      throw GrpcAppError.permissionDenied('Add this member as a friend to send direct messages.', requestId);
    }
  }

  async sendFriendRequest(input: Input, actor: ActorContext) {
    const rawUserId = typeof input.userId === 'string' ? input.userId.trim() : '';
    const rawEmail = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    if (!rawUserId && !rawEmail) {
      throw GrpcAppError.invalidArgument('Provide a user ID or email address.', actor.requestId);
    }
    const targetId = rawUserId ? parseUuid(rawUserId, 'userId', actor.requestId) : undefined;

    return this.db.$transaction(async tx => {
      const target = await tx.user.findFirst({
        where: targetId ? { id: targetId } : { email: rawEmail },
        select: {
          id: true,
          status: true,
          profile: { select: { displayName: true } },
        },
      });
      if (!target || target.status === 'DELETED' || target.status === 'SUSPENDED') {
        throw GrpcAppError.notFound('User not found.', actor.requestId);
      }
      if (target.id === actor.userId) {
        throw GrpcAppError.invalidArgument('You cannot send a friend request to yourself.', actor.requestId);
      }
      const blocked = await this.blockedSet(tx, actor.userId);
      if (blocked.has(target.id)) {
        throw GrpcAppError.permissionDenied('Cannot send a friend request to this user.', actor.requestId);
      }

      const displayName = target.profile?.displayName || 'CircleUp user';
      const existing = await tx.friendship.findFirst({
        where: {
          OR: [
            { requesterId: actor.userId, addresseeId: target.id },
            { requesterId: target.id, addresseeId: actor.userId },
          ],
        },
      });

      if (existing) {
        if (existing.status === 'ACCEPTED') {
          return { requestId: existing.id, status: 'accepted', displayName };
        }
        if (existing.addresseeId === actor.userId) {
          const accepted = await tx.friendship.update({
            where: { id: existing.id },
            data: { status: 'ACCEPTED' },
          });
          return { requestId: accepted.id, status: 'accepted', displayName };
        }
        return { requestId: existing.id, status: 'pending', displayName };
      }

      const created = await tx.friendship.create({
        data: {
          requesterId: actor.userId,
          addresseeId: target.id,
          status: 'PENDING',
        },
      });
      return { requestId: created.id, status: 'pending', displayName };
    });
  }

  async respondFriendRequest(input: Input, actor: ActorContext) {
    const requestId = parseUuid(input.requestId, 'requestId', actor.requestId);
    const accept = Boolean(input.accept);

    return this.db.$transaction(async tx => {
      const row = await tx.friendship.findUnique({
        where: { id: requestId },
        include: { requester: { select: { profile: { select: { displayName: true } } } } },
      });
      if (!row || row.addresseeId !== actor.userId || row.status !== 'PENDING') {
        throw GrpcAppError.notFound('Friend request not found.', actor.requestId);
      }
      const displayName = row.requester.profile?.displayName || 'CircleUp user';
      if (!accept) {
        await tx.friendship.delete({ where: { id: requestId } });
        return { requestId, status: 'declined', displayName };
      }
      const blocked = await this.blockedSet(tx, actor.userId);
      if (blocked.has(row.requesterId)) {
        throw GrpcAppError.permissionDenied('Cannot accept request from a blocked user.', actor.requestId);
      }
      await tx.friendship.update({ where: { id: requestId }, data: { status: 'ACCEPTED' } });
      return { requestId, status: 'accepted', displayName };
    });
  }

  async cancelFriendRequest(input: Input, actor: ActorContext) {
    const requestId = parseUuid(input.requestId, 'requestId', actor.requestId);
    return this.db.$transaction(async tx => {
      const row = await tx.friendship.findUnique({ where: { id: requestId } });
      if (!row || (row.requesterId !== actor.userId && row.addresseeId !== actor.userId)) {
        throw GrpcAppError.notFound('Friend request not found.', actor.requestId);
      }
      await tx.friendship.delete({ where: { id: requestId } });
      return { requestId, status: 'cancelled', displayName: '' };
    });
  }

  async listSocialOverview(actor: ActorContext) {
    return this.db.$transaction(async tx => {
      const blocked = await this.blockedSet(tx, actor.userId);
      const rows = await tx.friendship.findMany({
        where: {
          OR: [{ requesterId: actor.userId }, { addresseeId: actor.userId }],
        },
        include: {
          requester: { select: { id: true, profile: { select: { displayName: true } } } },
          addressee: { select: { id: true, profile: { select: { displayName: true } } } },
        },
        orderBy: { updatedAt: 'desc' },
      });

      const friends: Array<{
        friendshipId: string;
        userId: string;
        displayName: string;
        status: string;
        lastMessage: string;
        lastMessageAt: string;
        lastSenderId: string;
        createdAt: string;
      }> = [];
      const incoming: typeof friends = [];
      const outgoing: typeof friends = [];
      const pairKeys: string[] = [];

      for (const row of rows) {
        const isRequester = row.requesterId === actor.userId;
        const peer = isRequester ? row.addressee : row.requester;
        if (blocked.has(peer.id)) continue;
        const entry = {
          friendshipId: row.id,
          userId: peer.id,
          displayName: peer.profile?.displayName || 'CircleUp user',
          status: row.status.toLowerCase(),
          lastMessage: '',
          lastMessageAt: '',
          lastSenderId: '',
          createdAt: row.createdAt.toISOString(),
        };
        if (row.status === 'ACCEPTED') {
          friends.push(entry);
          pairKeys.push(pairKey(actor.userId, peer.id));
        } else if (isRequester) {
          outgoing.push(entry);
        } else {
          incoming.push(entry);
        }
      }

      if (pairKeys.length > 0) {
        const recent = await tx.directMessage.findMany({
          where: { pairKey: { in: pairKeys } },
          orderBy: { sequence: 'desc' },
          distinct: ['pairKey'],
          select: { pairKey: true, body: true, createdAt: true, senderId: true },
        });
        const latestByPair = new Map(recent.map(m => [m.pairKey, m]));
        for (const f of friends) {
          const msg = latestByPair.get(pairKey(actor.userId, f.userId));
          if (msg) {
            f.lastMessage = msg.body;
            f.lastMessageAt = msg.createdAt.toISOString();
            f.lastSenderId = msg.senderId;
          }
        }
        friends.sort((a, b) => {
          const ta = a.lastMessageAt || a.createdAt;
          const tb = b.lastMessageAt || b.createdAt;
          return tb.localeCompare(ta);
        });
      }

      return { friends, incoming, outgoing };
    });
  }

  async listDirectMessages(input: Input, actor: ActorContext) {
    const peerId = parseUuid(input.peerId, 'peerId', actor.requestId);
    const before = input.before ? parseUuid(input.before, 'before', actor.requestId) : undefined;
    const key = pairKey(actor.userId, peerId);

    return this.db.$transaction(async tx => {
      await this.assertAcceptedFriend(tx, actor.userId, peerId, actor.requestId);
      const cursor = before ? await tx.directMessage.findFirst({ where: { pairKey: key, id: before } }) : null;
      if (before && !cursor) {
        throw GrpcAppError.invalidArgument('Invalid history cursor.', actor.requestId);
      }
      const rows = await tx.directMessage.findMany({
        where: { pairKey: key, sequence: cursor ? { lt: cursor.sequence } : undefined },
        orderBy: { sequence: 'desc' },
        take: DM_PAGE_SIZE + 1,
        include: { sender: { select: { profile: { select: { displayName: true } } } } },
      });
      const page = rows.slice(0, DM_PAGE_SIZE).reverse();
      return {
        more: rows.length > DM_PAGE_SIZE,
        messages: page.map(row => ({
          messageId: row.id,
          body: row.body,
          authorId: row.senderId,
          author: row.sender.profile?.displayName || 'CircleUp user',
          createdAt: row.createdAt.toISOString(),
          edited: false,
          mine: row.senderId === actor.userId,
          canDelete: false,
          replyTo: '',
          quote: '',
        })),
      };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async sendDirectMessage(input: Input, actor: ActorContext) {
    const peerId = parseUuid(input.peerId, 'peerId', actor.requestId);
    const messageId = parseUuid(input.messageId, 'messageId', actor.requestId);
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    if (!body || body.length > 2000 || body.includes('\0')) {
      throw GrpcAppError.invalidArgument('Enter 1–2000 characters.', actor.requestId);
    }
    const key = pairKey(actor.userId, peerId);

    return this.db.$transaction(async tx => {
      await this.assertAcceptedFriend(tx, actor.userId, peerId, actor.requestId);
      await tx.directMessage.createMany({
        data: [{ id: messageId, pairKey: key, senderId: actor.userId, recipientId: peerId, body }],
        skipDuplicates: true,
      });
      const saved = await tx.directMessage.findUnique({ where: { id: messageId } });
      if (saved?.pairKey !== key || saved.senderId !== actor.userId) {
        throw GrpcAppError.invalidArgument('Message ID unavailable.', actor.requestId);
      }
      return { messageId };
    });
  }
}

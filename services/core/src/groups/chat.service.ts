import { Inject, Injectable } from '@nestjs/common';
import { GrpcAppError, type ActorContext } from '@circleup/common';
import { PrismaClient, type Prisma } from '../../generated/prisma';
import { parseUuid } from './groups.types';

type Input = Record<string, unknown>;
const pageSize = 50;

@Injectable()
export class ChatService {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  private async membership(tx: Prisma.TransactionClient, groupId: string, actor: ActorContext) {
    const member = await tx.groupMembership.findUnique({
      where: { groupId_userId: { groupId, userId: actor.userId } },
      select: { role: true, group: { select: { status: true } } },
    });
    if (!member || member.group.status !== 'ACTIVE') {
      throw GrpcAppError.permissionDenied('Chat requires active circle membership.', actor.requestId);
    }
    return member.role !== 'MEMBER';
  }

  private async visible(tx: Prisma.TransactionClient, groupId: string, userId: string) {
    const blocks = await tx.userBlock.findMany({
      where: { OR: [{ blockerId: userId }, { blockedUserId: userId }] },
      select: { blockerId: true, blockedUserId: true },
    });
    const hidden = blocks.map(b => b.blockerId === userId ? b.blockedUserId : b.blockerId);
    return { groupId, deleted: false, authorId: { notIn: hidden } };
  }

  async listMessages(input: Input, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const before = input.before ? parseUuid(input.before, 'before', actor.requestId) : undefined;
    return this.db.$transaction(async tx => {
      const moderator = await this.membership(tx, groupId, actor);
      const visible = await this.visible(tx, groupId, actor.userId);
      const cursor = before && await tx.chatMessage.findFirst({ where: { groupId, id: before } });
      if (before && !cursor) throw GrpcAppError.invalidArgument('Invalid history cursor.', actor.requestId);
      const rows = await tx.chatMessage.findMany({
        where: { ...visible, sequence: cursor ? { lt: cursor.sequence } : undefined },
        orderBy: { sequence: 'desc' }, take: pageSize + 1,
        include: { author: { select: { profile: { select: { displayName: true } } } } },
      });
      const page = rows.slice(0, pageSize).reverse();
      const ids = page.flatMap(row => row.replyTo ? [row.replyTo] : []);
      const parents = ids.length ? await tx.chatMessage.findMany({
        where: { ...visible, id: { in: ids } }, select: { id: true, body: true },
      }) : [];
      const quotes = new Map(parents.map(row => [row.id, row.body.slice(0, 120)]));
      return {
        more: rows.length > pageSize,
        messages: page.map(row => ({
          messageId: row.id, body: row.body, authorId: row.authorId,
          author: row.author.profile?.displayName || 'CircleUp user',
          createdAt: row.createdAt.toISOString(), edited: row.edited,
          mine: row.authorId === actor.userId,
          canDelete: moderator || row.authorId === actor.userId,
          replyTo: row.replyTo ?? '', quote: quotes.get(row.replyTo ?? '') ?? '',
        })),
      };
    }, { isolationLevel: 'RepeatableRead' });
  }

  async write(action: 'send' | 'edit' | 'delete', input: Input, actor: ActorContext) {
    const groupId = parseUuid(input.groupId, 'groupId', actor.requestId);
    const messageId = parseUuid(input.messageId, 'messageId', actor.requestId);
    const body = typeof input.body === 'string' ? input.body.trim() : '';
    if (action !== 'delete' && (!body || body.length > 2000 || body.includes('\0'))) {
      throw GrpcAppError.invalidArgument('Enter 1–2000 characters.', actor.requestId);
    }
    return this.db.$transaction(async tx => {
      const moderator = await this.membership(tx, groupId, actor);
      if (action === 'send') {
        const replyTo = input.replyTo ? parseUuid(input.replyTo, 'replyTo', actor.requestId) : null;
        if (replyTo) {
          const visible = await this.visible(tx, groupId, actor.userId);
          const parent = await tx.chatMessage.findFirst({ where: { ...visible, id: replyTo } });
          if (!parent) throw GrpcAppError.notFound('Original message unavailable.', actor.requestId);
        }
        // Retries use the original client UUID and never overwrite an edit or deletion.
        await tx.chatMessage.createMany({
          data: [{ id: messageId, groupId, authorId: actor.userId, body, replyTo }],
          skipDuplicates: true,
        });
        const saved = await tx.chatMessage.findUnique({ where: { id: messageId } });
        if (saved?.groupId !== groupId || saved.authorId !== actor.userId) {
          throw GrpcAppError.invalidArgument('Message ID unavailable.', actor.requestId);
        }
      } else {
        const result = await tx.chatMessage.updateMany({
          where: { id: messageId, groupId, deleted: false,
            authorId: action === 'delete' && moderator ? undefined : actor.userId },
          data: action === 'delete' ? { deleted: true, body: '' } : { body, edited: true },
        });
        if (!result.count) throw GrpcAppError.notFound('Message unavailable.', actor.requestId);
      }
      return { messageId };
    });
  }
}

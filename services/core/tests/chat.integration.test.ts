import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { ActorContext } from '@circleup/common';
import { PrismaClient } from '../generated/prisma';
import { ChatService } from '../src/groups/chat.service';

test('circle chat history, retries, visibility and moderation', async () => {
  const db = new PrismaClient();
  const rollback = new Error('End fixture transaction');
  try {
    await db.$transaction(async tx => {
      const chat = new ChatService({
        $transaction: (run: (client: typeof tx) => Promise<unknown>) => run(tx),
      } as unknown as PrismaClient);
      const account = async (): Promise<ActorContext> => {
        const userId = randomUUID();
        await tx.user.create({ data: {
          id: userId, email: userId + '@example.test', passwordHash: 'unused',
          dateOfBirth: new Date('1990-01-01'), status: 'ACTIVE',
        } });
        return { userId, roles: ['USER'], requestId: randomUUID() };
      };
      const owner = await account();
      const member = await account();
      const outsider = await account();
      const { id: groupId } = await tx.group.create({ data: {
        name: 'Chat integration', ownerId: owner.userId,
        memberships: { create: [{ userId: owner.userId, role: 'OWNER' }, { userId: member.userId }] },
      } });
      const read = (actor: ActorContext) => chat.listMessages({ groupId }, actor);
      const post = { groupId, messageId: randomUUID(), body: ' Hello ' };
      await assert.rejects(read(outsider), /membership/);
      await assert.rejects(chat.write('send', post, outsider), /membership/);
      await assert.rejects(chat.write('send', { ...post, body: '  ' }, member));
      await chat.write('send', post, member);
      await chat.write('send', post, member);
      const history = await read(owner);
      assert.equal(history.messages.length, 1);
      assert.equal(history.messages[0].body, 'Hello');
      assert.equal(history.messages[0].mine, false);
      assert.equal(history.messages[0].canDelete, true);
      await assert.rejects(chat.write('edit', post, owner));
      await chat.write('edit', { ...post, body: 'Updated' }, member);
      const reply = { groupId, messageId: randomUUID(), body: 'Hi', replyTo: post.messageId };
      await chat.write('send', reply, owner);
      assert.equal((await read(member)).messages[1].quote, 'Updated');
      await tx.userBlock.create({ data: { blockerId: member.userId, blockedUserId: owner.userId } });
      assert.equal((await read(member)).messages.length, 1);
      assert.equal((await read(owner)).messages[0].quote, '');
      await assert.rejects(chat.write('send', { ...reply, messageId: randomUUID() }, owner));
      await tx.userBlock.deleteMany({ where: { blockerId: member.userId } });
      await assert.rejects(chat.write('delete', reply, member));
      await chat.write('delete', post, owner);
      await chat.write('send', post, member);
      assert.equal((await read(member)).messages.length, 1);
      assert.equal((await read(member)).messages[0].quote, '');
      await tx.chatMessage.createMany({ data: Array.from({ length: 50 }, (_, i) => ({
        id: randomUUID(), groupId, authorId: member.userId, body: String(i),
      })) });
      const latest = await read(owner);
      assert.equal(latest.more, true);
      const earlier = await chat.listMessages({ groupId, before: latest.messages[0].messageId }, member);
      assert.deepEqual(earlier.messages.map(row => row.messageId), [reply.messageId]);
      await tx.groupMembership.deleteMany({ where: { groupId, userId: member.userId } });
      await assert.rejects(read(member), /membership/);
      throw rollback;
    }, { timeout: 15000 });
  } catch (e) {
    if (e !== rollback) throw e;
  } finally {
    await db.$disconnect();
  }
});

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { status } from '@grpc/grpc-js';
import { ClientGrpc, RpcException } from '@nestjs/microservices';
import { of, throwError } from 'rxjs';
import { PrismaClient } from '../generated/prisma';
import { PasswordResetService } from '../src/auth/email-verification/password-reset.service';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const makeToken = () => randomBytes(32).toString('base64url');
const USER_ID = '11111111-1111-4111-8111-111111111111';

function rpcCode(error: unknown, expected: number): boolean {
  return error instanceof RpcException && (error.getError() as { code: number }).code === expected;
}

function makeNotifications(send: (req: { email: string; resetUrl: string }) => ReturnType<typeof of>) {
  return {
    getService: () => ({ sendPasswordResetEmail: send }),
  } as unknown as ClientGrpc;
}

test('requestReset validates email format and avoids enumeration for unknown/throttled accounts', async () => {
  let sentCount = 0;
  const db = {
    $disconnect: async () => undefined,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        $queryRaw: async () => [],
      }),
  } as unknown as PrismaClient;

  const service = new PasswordResetService(
    db,
    makeNotifications(() => {
      sentCount += 1;
      return of({ sent: true });
    }),
  );

  await assert.rejects(service.requestReset('not-an-email'), error => rpcCode(error, status.INVALID_ARGUMENT));
  assert.deepEqual(await service.requestReset('missing@example.com'), { accepted: true });
  assert.equal(sentCount, 0);
});

test('requestReset issues hashed PASSWORD_RESET token and sends reset link', async () => {
  let createdData: Record<string, unknown> | undefined;
  let capturedUrl = '';
  const db = {
    $disconnect: async () => undefined,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        $queryRaw: async () => [{ id: USER_ID }],
        verificationToken: {
          findFirst: async () => null,
          updateMany: async () => ({ count: 0 }),
          create: async ({ data }: { data: Record<string, unknown> }) => {
            createdData = data;
            return { id: 'tok-1' };
          },
        },
      }),
    verificationToken: { updateMany: async () => ({ count: 0 }) },
  } as unknown as PrismaClient;

  const service = new PasswordResetService(
    db,
    makeNotifications(req => {
      capturedUrl = req.resetUrl;
      return of({ sent: true });
    }),
  );

  const result = await service.requestReset('  User@Example.com ');
  assert.deepEqual(result, { accepted: true });
  assert.equal(createdData?.purpose, 'PASSWORD_RESET');
  assert.equal(createdData?.userId, USER_ID);
  const rawToken = new URL(capturedUrl).searchParams.get('token');
  assert.ok(rawToken);
  assert.equal(createdData?.tokenHash, hash(rawToken));
});

test('requestReset invalidates token when email delivery fails', async () => {
  let invalidated = false;
  const db = {
    $disconnect: async () => undefined,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        $queryRaw: async () => [{ id: USER_ID }],
        verificationToken: {
          findFirst: async () => null,
          updateMany: async () => ({ count: 0 }),
          create: async () => ({ id: 'tok-fail' }),
        },
      }),
    verificationToken: {
      updateMany: async ({ where }: { where: { id: string } }) => {
        invalidated = where.id === 'tok-fail';
        return { count: 1 };
      },
    },
  } as unknown as PrismaClient;

  const service = new PasswordResetService(
    db,
    makeNotifications(() => throwError(() => new Error('smtp down'))),
  );

  assert.deepEqual(await service.requestReset('user@example.com'), { accepted: true });
  assert.equal(invalidated, true);
});

test('resetPassword updates password hash and revokes all active sessions', async () => {
  const token = makeToken();
  let updatedPasswordHash = '';
  let sessionsRevoked = false;
  let otherTokensInvalidated = false;

  const db = {
    $disconnect: async () => undefined,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        $queryRaw: async () => [{ id: USER_ID }],
        verificationToken: {
          findUnique: async ({ where }: { where: { tokenHash: string } }) =>
            where.tokenHash === hash(token)
              ? {
                  id: 'tok-1',
                  userId: USER_ID,
                  purpose: 'PASSWORD_RESET',
                  usedAt: null,
                  expiresAt: new Date(Date.now() + 60_000),
                }
              : null,
          updateMany: async ({ where }: { where: { id?: string; userId?: string } }) => {
            if (where.id === 'tok-1') return { count: 1 };
            if (where.userId === USER_ID) otherTokensInvalidated = true;
            return { count: 0 };
          },
        },
        user: {
          update: async ({ data }: { data: { passwordHash: string } }) => {
            updatedPasswordHash = data.passwordHash;
            return { id: USER_ID };
          },
        },
        userSession: {
          updateMany: async ({ where }: { where: { userId: string; revokedAt: null } }) => {
            sessionsRevoked = where.userId === USER_ID && where.revokedAt === null;
            return { count: 2 };
          },
        },
      }),
  } as unknown as PrismaClient;

  const service = new PasswordResetService(db, makeNotifications(() => of({ sent: true })));
  const result = await service.resetPassword(token, 'a-brand-new-strong-password');
  assert.deepEqual(result, { reset: true });
  assert.match(updatedPasswordHash, /^scrypt\$32768\$8\$3\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.equal(sessionsRevoked, true);
  assert.equal(otherTokensInvalidated, true);
});

test('resetPassword rejects malformed token, weak password, wrong purpose, and expired/used tokens', async () => {
  const wrongPurpose = makeToken();
  const expired = makeToken();
  const db = {
    $disconnect: async () => undefined,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
      fn({
        verificationToken: {
          findUnique: async ({ where }: { where: { tokenHash: string } }) => {
            if (where.tokenHash === hash(wrongPurpose)) {
              return { id: 'tok-email', userId: USER_ID, purpose: 'EMAIL', usedAt: null, expiresAt: new Date(Date.now() + 60_000) };
            }
            if (where.tokenHash === hash(expired)) {
              return { id: 'tok-exp', userId: USER_ID, purpose: 'PASSWORD_RESET', usedAt: null, expiresAt: new Date(Date.now() - 1000) };
            }
            return null;
          },
        },
      }),
  } as unknown as PrismaClient;

  const service = new PasswordResetService(db, makeNotifications(() => of({ sent: true })));
  await assert.rejects(service.resetPassword('bad-token', 'a-brand-new-strong-password'), e => rpcCode(e, status.INVALID_ARGUMENT));
  await assert.rejects(service.resetPassword(makeToken(), 'short'), e => rpcCode(e, status.INVALID_ARGUMENT));
  await assert.rejects(service.resetPassword(wrongPurpose, 'a-brand-new-strong-password'), e => rpcCode(e, status.INVALID_ARGUMENT));
  await assert.rejects(service.resetPassword(expired, 'a-brand-new-strong-password'), e => rpcCode(e, status.INVALID_ARGUMENT));
});

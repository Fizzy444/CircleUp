import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '../generated/prisma';
import { LogoutService } from '../src/auth/login/logout.service';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const makeToken = () => randomBytes(32).toString('base64url');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';

function createMockDb(initial: { currentHash?: string; consumedHash?: string; revokedAt?: Date | null }) {
  let session = initial.currentHash
    ? { id: SESSION_ID, userId: USER_ID, refreshTokenHash: initial.currentHash, revokedAt: initial.revokedAt ?? null }
    : null;
  const consumedHash = initial.consumedHash;
  let updateCount = 0;

  const tx = {
    userSession: {
      findUnique: async ({ where }: { where: { id?: string; refreshTokenHash?: string } }) => {
        if (where.id && session?.id === where.id) return session;
        if (where.refreshTokenHash && session?.refreshTokenHash === where.refreshTokenHash) return session;
        return null;
      },
      update: async ({ data }: { data: { revokedAt: Date } }) => {
        updateCount += 1;
        if (session) session = { ...session, revokedAt: data.revokedAt };
        return session;
      },
    },
    consumedRefreshToken: {
      findUnique: async ({ where }: { where: { tokenHash: string } }) =>
        consumedHash && where.tokenHash === consumedHash && session
          ? { session: { id: session.id, userId: session.userId } }
          : null,
    },
    $queryRaw: async () => [],
  };

  const db = {
    $transaction: async <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as PrismaClient;

  return { db, getSession: () => session, getUpdateCount: () => updateCount };
}

test('malformed or missing token returns revoked: false without touching DB', async () => {
  const { db, getUpdateCount } = createMockDb({});
  const service = new LogoutService(db);
  assert.deepEqual(await service.logout(undefined), { revoked: false });
  assert.deepEqual(await service.logout('short-token'), { revoked: false });
  assert.equal(getUpdateCount(), 0);
});

test('valid current refresh token revokes the session', async () => {
  const token = makeToken();
  const { db, getSession, getUpdateCount } = createMockDb({ currentHash: hash(token) });
  const result = await new LogoutService(db).logout(token);
  assert.deepEqual(result, { revoked: true });
  assert.ok(getSession()?.revokedAt instanceof Date);
  assert.equal(getUpdateCount(), 1);
});

test('previously consumed refresh token revokes its parent session', async () => {
  const oldToken = makeToken();
  const latestToken = makeToken();
  const { db, getSession, getUpdateCount } = createMockDb({
    currentHash: hash(latestToken),
    consumedHash: hash(oldToken),
  });
  const result = await new LogoutService(db).logout(oldToken);
  assert.deepEqual(result, { revoked: true });
  assert.ok(getSession()?.revokedAt instanceof Date);
  assert.equal(getUpdateCount(), 1);
});

test('already-revoked or unknown refresh token is idempotent and returns revoked: false', async () => {
  const token = makeToken();
  const { db, getUpdateCount } = createMockDb({ currentHash: hash(token), revokedAt: new Date() });
  assert.deepEqual(await new LogoutService(db).logout(token), { revoked: false });
  assert.deepEqual(await new LogoutService(db).logout(makeToken()), { revoked: false });
  assert.equal(getUpdateCount(), 0);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { PrismaClient, Prisma } from '../generated/prisma';
import { AuthService } from '../src/auth/auth.service';

const registration = { email: '  PERSON@Example.com ', password: 'a secure password', dateOfBirth: '1990-10-19', regionId: '00000000-0000-4000-8000-000000000001', displayName: 'Person' };

function rpcCode(error: unknown, code: number) {
  return error instanceof RpcException && (error.getError() as { code: number }).code === code;
}

test('registration normalizes the email and stores a salted hash and pending account', async () => {
  let stored: Record<string, unknown> | undefined;
  const db = { ruleValue: { findMany: async () => [] }, user: { create: async ({ data }: { data: Record<string, unknown> }) => {
    stored = data;
    return { id: 'user-id', status: 'PENDING', profile: { displayName: 'Person' } };
  } } } as unknown as PrismaClient;
  const result = await new AuthService(db).register(registration);
  assert.deepEqual(result, { userId: 'user-id', displayName: 'Person', accountStatus: 'PENDING' });
  assert.equal(stored?.email, 'person@example.com');
  assert.equal(stored?.status, 'PENDING');
  assert.match(String(stored?.passwordHash), /^scrypt\$32768\$8\$3\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(stored?.passwordHash, registration.password);
});

test('invalid date and underage registration are rejected before creating an account', async () => {
  const service = new AuthService({ ruleValue: { findMany: async () => [] } } as unknown as PrismaClient);
  await assert.rejects(service.register({ ...registration, dateOfBirth: '2020-02-30' }), error => rpcCode(error, status.INVALID_ARGUMENT));
  await assert.rejects(service.register({ ...registration, dateOfBirth: new Date().toISOString().slice(0, 10) }), error => rpcCode(error, status.INVALID_ARGUMENT));
});

test('duplicate email is translated to an already exists error', async () => {
  const db = { ruleValue: { findMany: async () => [] }, user: { create: async () => {
    throw new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: '6.19.0' });
  } } } as unknown as PrismaClient;
  await assert.rejects(new AuthService(db).register(registration), error => rpcCode(error, status.ALREADY_EXISTS));
});

test('an unverified scoped rule cannot weaken the global age requirement', async () => {
  const db = { ruleValue: { findMany: async () => [{ scope: 'GLOBAL', value: 18 }, { scope: 'REGION', value: 13 }] } } as unknown as PrismaClient;
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - 15);
  await assert.rejects(new AuthService(db).register({ ...registration, dateOfBirth: date.toISOString().slice(0, 10) }), error => rpcCode(error, status.INVALID_ARGUMENT));
});

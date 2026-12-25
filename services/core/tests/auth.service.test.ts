import assert from 'node:assert/strict';
import { test } from 'node:test';
import { status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { PrismaClient, Prisma } from '../generated/prisma';
import type { DomainEvent, EventPublisher } from '@circleup/common';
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

test('registration publishes user.created domain event and stays resilient if publisher fails', async () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const requestId = '22222222-2222-4222-8222-222222222222';
  const db = {
    ruleValue: { findMany: async () => [] },
    user: {
      create: async () => ({ id: userId, status: 'PENDING', profile: { displayName: 'Person' } }),
    },
  } as unknown as PrismaClient;

  const published: DomainEvent[] = [];
  const okPublisher: EventPublisher = {
    publish: async event => {
      published.push(event as DomainEvent);
      return { eventId: event.eventId, eventName: event.name, queues: ['circleup-events.notifications'] };
    },
    publishBatch: async () => [],
    close: async () => undefined,
  };

  const result = await new AuthService(db, okPublisher).register(registration, requestId);
  assert.equal(result.userId, userId);
  assert.equal(published.length, 1);
  assert.equal(published[0].name, 'user.created');
  assert.equal(published[0].requestId, requestId);
  if (published[0].name === 'user.created') {
    assert.equal(published[0].payload.userId, userId);
  }

  const failingPublisher: EventPublisher = {
    publish: async () => {
      throw new Error('redis unavailable');
    },
    publishBatch: async () => [],
    close: async () => undefined,
  };
  const resilient = await new AuthService(db, failingPublisher).register(registration, requestId);
  assert.equal(resilient.userId, userId);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GrpcAppError, GrpcStatusCode } from '@circleup/common';
import { MockEmailAdapter, SmtpEmailAdapter, type EmailTransportLike } from '../src/adapters/email.adapter';
import { MockSmsAdapter } from '../src/adapters/sms.adapter';
import { extractSafeErrorCode, maskPhoneNumber, normalizeE164Phone } from '../src/adapters/notification-adapter.types';

test('MockSmsAdapter validates E.164 phone numbers, masks logs, bounds buffer, and supports failure injection', async () => {
  assert.equal(normalizeE164Phone('+1 (415) 555-0199'), '+14155550199');
  assert.equal(normalizeE164Phone('4155550199'), null);
  assert.equal(maskPhoneNumber('+14155550199'), '***0199');

  const sms = new MockSmsAdapter({ maxRecorded: 2 });
  const r1 = await sms.send({ to: '+1 (415) 555-0101', body: 'Hello 1' });
  const r2 = await sms.send({ to: '+14155550102', body: 'Hello 2' });
  await sms.send({ to: '+14155550103', body: 'Hello 3' });

  assert.equal(r1.provider, 'mock-sms');
  assert.ok(r2.messageId.startsWith('mock-sms-'));
  assert.equal(sms.getSentMessages().length, 2);
  assert.equal(sms.getSentMessages()[0].maskedTo, '***0102');
  assert.equal(sms.getSentMessages()[1].maskedTo, '***0103');

  await assert.rejects(
    () => sms.send({ to: 'bad-phone', body: 'hi' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    () => sms.send({ to: '+14155550101', body: '   ' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    () => sms.send({ to: '+14155550101', body: 'x'.repeat(1601) }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );

  const failingSms = new MockSmsAdapter({ failWith: new Error('carrier down') });
  await assert.rejects(
    () => failingSms.send({ to: '+14155550101', body: 'hi' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.UNAVAILABLE,
  );
});

test('MockEmailAdapter validates email headers/body and records accepted messages', async () => {
  const email = new MockEmailAdapter();
  const result = await email.send({
    to: '  User@Example.COM  ',
    subject: 'CircleUp update',
    text: 'Hello from CircleUp',
  });
  assert.equal(result.provider, 'mock-email');
  assert.equal(email.getSentMessages()[0].message.to, 'user@example.com');

  await assert.rejects(
    () => email.send({ to: 'not-an-email', subject: 'Hi', text: 'Body' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
  await assert.rejects(
    () => email.send({ to: 'user@example.com', subject: 'Injected\r\nBcc: evil@x.com', text: 'Body' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.INVALID_ARGUMENT,
  );
});

test('SmtpEmailAdapter enforces config, closes transport, and sanitizes delivery errors', async () => {
  const unconfigured = new SmtpEmailAdapter(() => null);
  await assert.rejects(
    () => unconfigured.send({ to: 'user@example.com', subject: 'Hi', text: 'Hello' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.FAILED_PRECONDITION,
  );

  let closed = 0;
  const okTransport: EmailTransportLike = {
    sendMail: async () => ({ accepted: ['user@example.com'], messageId: '<msg-1@circleup>' }),
    close: () => {
      closed++;
    },
  };
  const smtp = new SmtpEmailAdapter(
    () => ({ host: 'localhost', port: 1025, from: 'no-reply@circleup.local', secure: false, requireTLS: false }),
    () => okTransport,
  );
  const res = await smtp.send({ to: 'user@example.com', subject: 'Hi', text: 'Hello' });
  assert.equal(res.provider, 'smtp');
  assert.equal(res.messageId, '<msg-1@circleup>');
  assert.equal(closed, 1);

  let failedClosed = 0;
  const failTransport: EmailTransportLike = {
    sendMail: async () => {
      const err = new Error('auth failed') as Error & { code?: string };
      err.code = 'EAUTH';
      throw err;
    },
    close: () => {
      failedClosed++;
    },
  };
  const failingSmtp = new SmtpEmailAdapter(
    () => ({ host: 'localhost', port: 1025, from: 'no-reply@circleup.local', secure: false, requireTLS: false }),
    () => failTransport,
  );
  await assert.rejects(
    () => failingSmtp.send({ to: 'user@example.com', subject: 'Hi', text: 'Hello' }),
    error => error instanceof GrpcAppError && error.code === GrpcStatusCode.UNAVAILABLE,
  );
  assert.equal(failedClosed, 1);
  assert.equal(extractSafeErrorCode({ code: 'EAUTH' }), 'EAUTH');
  assert.equal(extractSafeErrorCode({ code: 'secret password' }), 'UNKNOWN');
});

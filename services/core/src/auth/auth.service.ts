import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';
import { status } from '@grpc/grpc-js';
import { randomBytes, scrypt } from 'node:crypto';
import { Prisma, PrismaClient } from '../../generated/prisma';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const defaultMinimumAge = 18;

function invalid(message: string): never {
  throw new RpcException({ code: status.INVALID_ARGUMENT, message });
}

function parseRegistration(input: Record<string, unknown>) {
  const { email, password, dateOfBirth, regionId, organizationId, displayName } = input;
  if (typeof email !== 'string' || email.length > 254 || !emailPattern.test(email.trim())) invalid('Enter a valid email address.');
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 256) invalid('Password must contain at least 12 characters and at most 256 bytes.');
  if (typeof dateOfBirth !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth)) invalid('Enter a valid birth date.');
  const birthDate = new Date(`${dateOfBirth}T00:00:00.000Z`);
  if (!Number.isFinite(birthDate.getTime()) || birthDate.toISOString().slice(0, 10) !== dateOfBirth || birthDate >= new Date()) invalid('Enter a valid birth date.');
  if (typeof regionId !== 'string' || !uuid.test(regionId)) invalid('A valid registration region is required.');
  if (organizationId !== undefined && (typeof organizationId !== 'string' || !uuid.test(organizationId))) invalid('Invalid organization ID.');
  if (displayName !== undefined && (typeof displayName !== 'string' || !displayName.trim() || displayName.trim().length > 80)) invalid('Display name must contain 1–80 characters.');
  return { email: email.trim().toLowerCase(), password, birthDate, regionId: regionId.toLowerCase(), organizationId: organizationId?.toLowerCase(), displayName: displayName?.trim() ?? 'CircleUp user' };
}

function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(`scrypt$32768$8$3$${salt.toString('hex')}$${key.toString('hex')}`);
    });
  });
}

@Injectable()
export class AuthService implements OnModuleDestroy {
  constructor(@Inject(PrismaClient) private readonly db: PrismaClient) {}

  async onModuleDestroy() { await this.db.$disconnect(); }

  async register(input: Record<string, unknown>) {
    const registration = parseRegistration(input);
    const candidates = await this.db.ruleValue.findMany({ where: { definition: { key: 'registration.minAge' }, OR: [
      { scope: 'GLOBAL', scopeKey: 'global' },
      { scope: 'REGION', scopeKey: registration.regionId },
      ...(registration.organizationId ? [{ scope: 'ORGANIZATION' as const, scopeKey: registration.organizationId }] : []),
    ] } });
    let minimumAge = defaultMinimumAge;
    const globalRule = candidates.find(row => row.scope === 'GLOBAL');
    if (globalRule) minimumAge = validateAgeRule(globalRule.value);
    // Registration scope is caller supplied until a trusted directory exists.
    // Scoped rules can tighten the global requirement but cannot lower it.
    for (const rule of candidates) minimumAge = Math.max(minimumAge, validateAgeRule(rule.value));
    const today = new Date();
    const dob = registration.birthDate;
    let age = today.getUTCFullYear() - dob.getUTCFullYear();
    if (today.getUTCMonth() < dob.getUTCMonth() || (today.getUTCMonth() === dob.getUTCMonth() && today.getUTCDate() < dob.getUTCDate())) age--;
    if (age < minimumAge) invalid(`You must be at least ${minimumAge} years old to register.`);

    const passwordHash = await hashPassword(registration.password);
    try {
      const user = await this.db.user.create({ data: {
        email: registration.email, passwordHash, dateOfBirth: dob, regionId: registration.regionId,
        organizationId: registration.organizationId, status: 'PENDING', role: 'USER',
        profile: { create: { displayName: registration.displayName } },
      }, select: { id: true, status: true, profile: { select: { displayName: true } } } });
      return { userId: user.id, displayName: user.profile!.displayName, accountStatus: user.status };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new RpcException({ code: status.ALREADY_EXISTS, message: 'An account with this email already exists.' });
      }
      throw error;
    }
  }
}

function validateAgeRule(value: Prisma.JsonValue): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 120) {
    throw new RpcException({ code: status.FAILED_PRECONDITION, message: 'Registration policy is unavailable.' });
  }
  return value;
}

import { status } from '@grpc/grpc-js';
import { RpcException } from '@nestjs/microservices';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';

export const accessLifetimeSeconds = 15 * 60;
export const refreshLifetimeMs = 30 * 24 * 60 * 60 * 1000;

export function signingSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new RpcException({ code: status.FAILED_PRECONDITION, message: 'Authentication is temporarily unavailable.' });
  }
  return secret;
}

export function signAccessToken(userId: string, role: string, secret: string, expiresIn: number) {
  return jwt.sign({ roles: [role] }, secret, {
    algorithm: 'HS256', issuer: process.env.JWT_ISSUER ?? 'circleup-core', audience: process.env.JWT_AUDIENCE ?? 'circleup-api',
    subject: userId, jwtid: randomUUID(), expiresIn,
  });
}

export function hashRefreshToken(token: string) { return createHash('sha256').update(token).digest('hex'); }

export function createRefreshToken() {
  const refreshToken = randomBytes(32).toString('base64url');
  return { refreshToken, refreshTokenHash: hashRefreshToken(refreshToken) };
}

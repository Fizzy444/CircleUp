import * as SecureStore from 'expo-secure-store';
import { Code, ConnectError } from '@connectrpc/connect';
import { loginClient } from './grpc';

const sessionKey = 'circleup.session';
interface Session { accessToken: string; refreshToken: string; expiresAt: number }
interface TokenResponse { accessToken: string; refreshToken: string; expiresIn: number }

export async function saveSession(response: TokenResponse) {
  if (typeof response.accessToken !== 'string' || typeof response.refreshToken !== 'string' || !Number.isInteger(response.expiresIn) || response.expiresIn <= 0) throw new Error('Invalid login response. Try again.');
  const session = { accessToken: response.accessToken, refreshToken: response.refreshToken, expiresAt: Date.now() + response.expiresIn * 1000 };
  await SecureStore.setItemAsync(sessionKey, JSON.stringify(session));
  return session;
}

let restoring: Promise<Session | null> | undefined;
export async function revokeSession() {
  const session = await restoreSession();
  if (session) await loginClient.logout({ refreshToken: session.refreshToken });
  await SecureStore.deleteItemAsync(sessionKey);
}
export function restoreSession() {
  if (!restoring) restoring = restore().finally(() => { restoring = undefined; });
  return restoring;
}

async function restore(): Promise<Session | null> {
  const stored = await SecureStore.getItemAsync(sessionKey);
  if (!stored) return null;
  let session: Session;
  try { session = JSON.parse(stored); }
  catch { await SecureStore.deleteItemAsync(sessionKey); return null; }
  if (!session || typeof session.accessToken !== 'string' || typeof session.refreshToken !== 'string' || !Number.isFinite(session.expiresAt)) {
    await SecureStore.deleteItemAsync(sessionKey);
    return null;
  }
  if (session.expiresAt > Date.now()) return session;
  try { return saveSession(await loginClient.refreshSession({ refreshToken: session.refreshToken })); }
  catch (error) {
    if (ConnectError.from(error).code === Code.Unauthenticated) { await SecureStore.deleteItemAsync(sessionKey); return null; }
    throw new Error('Unable to renew your session. Sign in again.');
  }
}

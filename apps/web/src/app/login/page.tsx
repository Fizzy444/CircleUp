import type { Metadata } from 'next';
import { LoginForm } from '../../features/auth/login-form';
import { cookies } from 'next/headers';
import { refreshCookie } from '../../features/auth/session-cookies';
export const metadata: Metadata = { title: 'Sign in | CircleUp' };
export default async function LoginPage() {
  const sessionCookies = await cookies();
  return <LoginForm restoreSession={sessionCookies.has(refreshCookie)} />;
}

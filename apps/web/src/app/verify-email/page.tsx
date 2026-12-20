import type { Metadata } from 'next';
import { VerificationForm } from '../../features/auth/verification-form';

export const metadata: Metadata = { title: 'Verify email | CircleUp', referrer: 'no-referrer' };

export default async function VerifyEmailPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <VerificationForm token={typeof token === 'string' ? token : undefined} />;
}

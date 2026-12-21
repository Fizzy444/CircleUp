import type { Metadata } from 'next';
import { SignupForm } from '../../features/auth/signup-form';

export const metadata: Metadata = { title: 'Create your account | CircleUp' };

export default function SignupPage() {
  return <SignupForm regionId={process.env.REGISTRATION_REGION_ID ?? ''} />;
}

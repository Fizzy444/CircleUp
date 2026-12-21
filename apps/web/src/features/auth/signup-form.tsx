'use client';

import { useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import styles from './signup-form.module.css';
import { identityClient } from './grpc';
import { AuthLayout } from './auth-layout';

export function SignupForm({ regionId }: { regionId: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    if (!regionId) { setError('Registration is unavailable. Contact the administrator.'); return; }
    setPending(true);
    setError('');
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      await identityClient.registerUser({ displayName: String(data.get('displayName') ?? ''), email: String(data.get('email') ?? ''), password: String(data.get('password') ?? ''), dateOfBirth: String(data.get('dateOfBirth') ?? ''), regionId });
      form.reset();
      setCreated(true);
    } catch (err) {
      setError(err instanceof ConnectError ? err.rawMessage : err instanceof Error ? err.message : 'Unable to create your account. Try again.');
    } finally { setPending(false); }
  }

  return <AuthLayout title={created ? 'Verify your email' : 'Create your account'}>
      {created ? <>
        <p role="status" className={styles.success}>Check your inbox and open the verification link to activate your account.</p>
        <a href="/verify-email" className={styles.button}>Request another link</a>
        <p className={styles.footer}><a href="/login">Back to sign in</a></p>
      </> : <>
        <form onSubmit={submit} className={styles.form}>
          <label>Your name<input name="displayName" autoComplete="name" required maxLength={80} /></label>
          <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
          <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={256} aria-describedby="password-help" /><small id="password-help">Use at least 12 characters.</small></label>
          <label>Date of birth<input name="dateOfBirth" type="date" autoComplete="bday" required max={new Date().toISOString().slice(0, 10)} /></label>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <button className={styles.button} type="submit" disabled={pending}>{pending ? 'Creating account…' : 'Create account'}</button>
        </form>
        <p className={styles.footer}><a href="/login">Already registered? Sign in</a></p>
      </>}
  </AuthLayout>;
}

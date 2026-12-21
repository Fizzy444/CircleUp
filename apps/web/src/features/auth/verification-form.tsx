'use client';

import { useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import Link from 'next/link';
import { verificationClient } from './grpc';
import { AuthLayout } from './auth-layout';
import styles from './signup-form.module.css';

export function VerificationForm({ token }: { token?: string }) {
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    try {
      if (token) await verificationClient.verifyEmail({ token });
      else await verificationClient.requestVerification({ email: String(new FormData(event.currentTarget).get('email') ?? '') });
      setComplete(true);
    } catch (err) { setError(err instanceof ConnectError ? err.rawMessage : err instanceof Error ? err.message : 'Verification is unavailable. Try again.'); }
    finally { setPending(false); }
  }
  const title = complete ? (token ? 'Email verified' : 'Check your inbox') : 'Verify your email';
  const description = token
    ? (complete ? 'You can now sign in to CircleUp.' : 'Confirm your email address to activate your account.')
    : (complete ? 'Open the verification link when it arrives.' : 'Enter the email address you used to create your account.');

  return <AuthLayout title={title} description={description}>
    {complete ? <>
      <p role="status" className={styles.success}>{token ? 'Your account is active.' : 'If your account needs verification, check your inbox for a link.'}</p>
      {token ? <Link href="/login" replace className={styles.button}>Sign in</Link> : <a href="/login" className={styles.textLink}>Return to sign in</a>}
    </> : <>
      <form onSubmit={submit} className={styles.form}>
        {!token && <label>Email<input type="email" name="email" autoComplete="email" required maxLength={254} /></label>}
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <button className={styles.button} disabled={pending} type="submit">{pending ? 'Please wait…' : token ? 'Verify email' : 'Send verification link'}</button>
      </form>
      <p className={styles.footer}>{token ? <a href="/verify-email">Request a new link</a> : <a href="/login">Back to sign in</a>}</p>
    </>}
  </AuthLayout>;
}

'use client';

import { useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { AuthLayout } from './auth-layout';
import { verificationClient } from './grpc';
import styles from './signup-form.module.css';

export function ResetPasswordForm({ token }: { token?: string }) {
  const [pending, setPending] = useState(false);
  const [complete, setComplete] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get('password') ?? '');
    if (token && password !== data.get('confirmPassword')) { setError('Passwords do not match.'); return; }
    setPending(true); setError('');
    try {
      if (token) await verificationClient.resetPassword({ token, newPassword: password });
      else await verificationClient.requestPasswordReset({ email: String(data.get('email') ?? '') });
      setComplete(true);
    } catch (reason) { setError(ConnectError.from(reason).rawMessage); }
    finally { setPending(false); }
  }
  return <AuthLayout title={token ? 'Choose a new password' : 'Reset your password'}>
    {complete ? <p role="status" className={styles.success}>{token ? 'Password updated. You can now sign in.' : 'If an account exists for that email, you will receive a reset link.'}</p> : <form className={styles.form} onSubmit={submit}>
      {token ? <><label>New password<input name="password" type="password" autoComplete="new-password" required minLength={6} maxLength={256} /><small>Use at least 6 characters.</small></label><label>Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" required /></label></> : <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>}
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <button className={styles.button} disabled={pending}>{pending ? 'Please wait…' : token ? 'Reset password' : 'Send reset link'}</button>
    </form>}
    <p className={styles.footer}><a href="/login">Back to sign in</a></p>
    {token && !complete && <p className={styles.footer}><a href="/reset-password">Request a new link</a></p>}
  </AuthLayout>;
}

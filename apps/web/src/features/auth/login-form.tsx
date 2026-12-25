'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { Code, ConnectError } from '@connectrpc/connect';
import { browserSessionClient } from './grpc';
import { AuthLayout } from './auth-layout';
import styles from './signup-form.module.css';
import { MemberWorkspace } from '../../components/member-workspace';

let renewal: Promise<boolean> | undefined;
function renewSession(): Promise<boolean> {
  if (!renewal) {
    const refresh = async () => {
      try { return (await browserSessionClient.renew({})).signedIn; }
      catch (error) { if (ConnectError.from(error).code === Code.Unauthenticated) return false; throw new Error('Unable to restore your session. Sign in again.'); }
    };
    const run = async () => navigator.locks ? await navigator.locks.request('circleup-session-renewal', refresh) : await refresh();
    renewal = run().finally(() => { renewal = undefined; });
  }
  return renewal;
}

export function LoginForm() {
  const [pending, setPending] = useState(true);
  const [restoring, setRestoring] = useState(true);
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  const [email, setEmail] = useState('');
  useEffect(() => {
    let mounted = true;
    renewSession().then(active => { if (mounted) setSignedIn(active); }).catch(error => { if (mounted) setError(error instanceof Error ? error.message : 'Unable to restore your session.'); }).finally(() => { if (mounted) { setPending(false); setRestoring(false); } });
    return () => { mounted = false; };
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setError('');
    const form = event.currentTarget;
    try {
      const data = new FormData(form);
      const address = String(data.get('email') ?? '');
      await browserSessionClient.signIn({ email: address, password: String(data.get('password') ?? '') });
      setEmail(address);
      form.reset(); setSignedIn(true);
    } catch (err) { setError(err instanceof ConnectError ? err.rawMessage : err instanceof Error ? err.message : 'Unable to sign in. Try again.'); }
    finally { setPending(false); }
  }
  if (signedIn) return <MemberWorkspace email={email} onSignOut={() => { setSignedIn(false); setEmail(''); }} />;

  return <AuthLayout title="Sign in to CircleUp">
      <form onSubmit={submit} className={styles.form}>
        <label>Email address<input type="email" name="email" autoComplete="email" required maxLength={254} /></label>
        <label>Password<input type="password" name="password" autoComplete="current-password" required maxLength={256} /></label>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <button className={styles.button} type="submit" disabled={pending}>{restoring ? 'Checking session…' : pending ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className={styles.footer}><a href="/sign-up">Create an account</a></p>
      <p className={styles.footer}><a href="/verify-email">Verify your email</a></p>
      <p className={styles.footer}><a href="/reset-password">Forgot your password?</a></p>
  </AuthLayout>;
}

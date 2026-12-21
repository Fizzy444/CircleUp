'use client';
import { useEffect, useState, type FormEvent } from 'react';

let renewal: Promise<boolean> | undefined;
function renewSession(): Promise<boolean> {
  if (!renewal) {
    const refresh = async () => {
      const response = await fetch('/api/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      if (response.status === 401) return false;
      if (!response.ok) throw new Error('Unable to restore your session. Sign in again.');
      return true;
    };
    const run = async () => navigator.locks ? await navigator.locks.request('circleup-session-renewal', refresh) : await refresh();
    renewal = run().finally(() => { renewal = undefined; });
  }
  return renewal;
}

export function LoginForm({ restoreSession = false }: { restoreSession?: boolean }) {
  const [pending, setPending] = useState(restoreSession);
  const [error, setError] = useState('');
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => {
    if (!restoreSession) return;
    let mounted = true;
    renewSession().then(active => { if (mounted) setSignedIn(active); }).catch(error => { if (mounted) setError(error instanceof Error ? error.message : 'Unable to restore your session.'); }).finally(() => { if (mounted) setPending(false); });
    return () => { mounted = false; };
  }, [restoreSession]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setError('');
    const form = event.currentTarget;
    try {
      const response = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.fromEntries(new FormData(form))) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Unable to sign in. Try again.');
      form.reset(); setSignedIn(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to sign in. Try again.'); }
    finally { setPending(false); }
  }
  const field = { boxSizing: 'border-box' as const, minWidth: 0, width: '100%', minHeight: 48, padding: 12, border: '1px solid #9caea3', borderRadius: 8, fontSize: 16 };
  return <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '24px 16px', boxSizing: 'border-box', background: '#f4f7f5', color: '#172b22', fontFamily: 'Arial, sans-serif' }}>
    <section style={{ width: 'min(100%, 460px)', boxSizing: 'border-box', padding: 32, borderRadius: 20, background: '#fff', border: '1px solid #d7e1da' }}>
      <a href="/" style={{ color: '#17603e', fontWeight: 700, fontSize: 20 }}>CircleUp</a>
      <h1 style={{ margin: '24px 0 12px', fontSize: 28 }}>{signedIn ? 'Signed in' : 'Sign in to CircleUp'}</h1>
      {signedIn ? <p role="status" style={{ lineHeight: 1.5 }}>Your session is active.</p> : <form onSubmit={submit} style={{ display: 'grid', gap: 16 }}>
        <label style={{ display: 'grid', gap: 8, fontWeight: 600 }}>Email address<input type="email" name="email" autoComplete="email" required maxLength={254} style={field} /></label>
        <label style={{ display: 'grid', gap: 8, fontWeight: 600 }}>Password<input type="password" name="password" autoComplete="current-password" required maxLength={256} style={field} /></label>
        {error && <p role="alert" style={{ color: '#a01e28' }}>{error}</p>}
        <button type="submit" disabled={pending} style={{ minHeight: 48, border: 0, borderRadius: 8, background: '#17603e', color: '#fff', font: 'inherit', fontWeight: 700 }}>{pending ? 'Signing in…' : 'Sign in'}</button>
      </form>}
    </section>
  </main>;
}

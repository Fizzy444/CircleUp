'use client';

import { useState, type FormEvent } from 'react';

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
      const body = token ? { token } : { email: new FormData(event.currentTarget).get('email') };
      const response = await fetch('/api/email-verification', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Unable to verify your email. Try again.');
      setComplete(true);
      if (token) window.history.replaceState(null, '', '/verify-email');
    } catch (err) { setError(err instanceof Error ? err.message : 'Verification is unavailable. Try again.'); }
    finally { setPending(false); }
  }
  return <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: '24px 16px', boxSizing: 'border-box', background: '#f4f7f5', color: '#172b22', fontFamily: 'Arial, sans-serif' }}>
    <section style={{ width: 'min(100%, 460px)', boxSizing: 'border-box', padding: 32, borderRadius: 20, background: '#fff', border: '1px solid #d7e1da' }}>
      <a href="/" style={{ color: '#17603e', fontWeight: 700, fontSize: 20 }}>CircleUp</a>
      <h1 style={{ margin: '24px 0 12px', fontSize: 28 }}>{complete ? (token ? 'Email verified' : 'Check your inbox') : 'Verify your email'}</h1>
      {complete ? <p role="status" style={{ lineHeight: 1.5 }}>{token ? 'Your account is active.' : 'If your account needs verification, look for a link in your inbox.'}</p> : <form onSubmit={submit} style={{ display: 'grid', gap: 16 }}>
        {token ? <p style={{ lineHeight: 1.5 }}>Confirm your email address to activate your CircleUp account.</p> : <label style={{ display: 'grid', gap: 8, fontWeight: 600 }}>Email address<input type="email" name="email" autoComplete="email" required maxLength={254} style={{ font: 'inherit', fontSize: 16, padding: 12, border: '1px solid #9caea3', borderRadius: 8, minWidth: 0 }} /></label>}
        {error && <p role="alert" style={{ color: '#a01e28', lineHeight: 1.5 }}>{error}</p>}
        <button disabled={pending} type="submit" style={{ minHeight: 48, border: 0, borderRadius: 8, font: 'inherit', fontWeight: 700, color: '#fff', background: '#17603e' }}>{pending ? 'Please wait…' : token ? 'Verify email' : 'Send verification link'}</button>
        {token && <a href="/verify-email" style={{ color: '#17603e' }}>Request a new link</a>}
      </form>}
    </section>
  </main>;
}

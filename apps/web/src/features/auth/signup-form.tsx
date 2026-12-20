'use client';

import { useState, type FormEvent } from 'react';
import styles from './signup-form.module.css';

export function SignupForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    try {
      const response = await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || 'Unable to create your account. Try again.');
      form.reset();
      setCreated(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create your account. Try again.');
    } finally { setPending(false); }
  }

  return <main className={styles.page}>
    <section className={styles.panel} aria-labelledby="signup-title">
      <a href="/" className={styles.brand}>CircleUp</a>
      <h1 id="signup-title">{created ? 'Account created' : 'Create your account'}</h1>
      {created ? <p role="status">Your account is pending email verification.</p> : <>
        <p>Join your circles and stay connected.</p>
        <form onSubmit={submit} className={styles.form}>
          <label>Display name<input name="displayName" autoComplete="nickname" required maxLength={80} /></label>
          <label>Email address<input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
          <label>Date of birth<input name="dateOfBirth" type="date" autoComplete="bday" required max={new Date().toISOString().slice(0, 10)} /></label>
          <label>Password<input name="password" type="password" autoComplete="new-password" required minLength={12} maxLength={256} aria-describedby="password-help" /><small id="password-help">Use at least 12 characters.</small></label>
          {error && <p role="alert" className={styles.error}>{error}</p>}
          <button type="submit" disabled={pending}>{pending ? 'Creating account…' : 'Create account'}</button>
        </form>
      </>}
    </section>
  </main>;
}

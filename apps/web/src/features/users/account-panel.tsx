'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { identityClient, browserSessionClient } from '../auth/grpc';
import { NotificationPreferences } from './notification-preferences';
import formStyles from '../auth/signup-form.module.css';
import styles from './account-panel.module.css';

type Account = Awaited<ReturnType<typeof identityClient.getMe>>;

export function AccountPanel({ onSignOut, onProfileChange }: { onSignOut: () => void; onProfileChange?: (name: string) => void }) {
  const [account, setAccount] = useState<Account>();
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    identityClient.getMe({}, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setAccount(result); setName(result.displayName); }
    }).catch(reason => {
      if (!controller.signal.aborted) setError(ConnectError.from(reason).rawMessage);
    });
    return () => controller.abort();
  }, [attempt]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true); setError(''); setMessage('');
    try {
      const result = await identityClient.updateProfile({ displayName: name.trim() });
      setAccount(previous => previous && { ...previous, displayName: result.displayName });
      onProfileChange?.(result.displayName);
      setName(result.displayName); setMessage('Profile updated.');
    } catch (reason) { setError(ConnectError.from(reason).rawMessage); }
    finally { setPending(false); }
  }

  async function signOut() {
    setPending(true); setError('');
    try { await browserSessionClient.signOut({}); onSignOut(); }
    catch (reason) { setError(ConnectError.from(reason).rawMessage); }
    finally { setPending(false); }
  }

  async function clearAvatar() {
    if (!window.confirm('Remove your profile avatar?')) return;
    setPending(true); setError(''); setMessage('');
    try {
      const result = await identityClient.updateProfile({ clearAvatar: true });
      setAccount(previous => previous && { ...previous, avatarKey: result.avatarKey });
      setMessage('Profile avatar removed.');
    } catch (reason) { setError(ConnectError.from(reason).rawMessage); }
    finally { setPending(false); }
  }

  return <section className={styles.page} aria-labelledby="account-title">
    <header className={styles.heading}><h1 id="account-title">My account</h1></header>
    <div className={styles.card}>
      {error && <p role="alert" className={formStyles.error}>{error}</p>}
      {!account ? (error ? <button className={formStyles.button} onClick={() => setAttempt(value => value + 1)}>Try again</button> : <p role="status">Loading your account…</p>) : <>
        <div className={styles.profile}><span className={styles.avatar} aria-hidden="true">{(account.displayName || 'C').charAt(0).toUpperCase()}</span><div><h2>{account.displayName || 'Your account'}</h2><p>{account.email}</p></div></div>
        <form className={`${formStyles.form} ${styles.profileForm}`} onSubmit={save}>
          <label>Display name<input value={name} onChange={event => setName(event.target.value)} required maxLength={80} /></label>
          <button className={formStyles.button} disabled={pending || !name.trim() || name.trim() === account.displayName}>Save changes</button>
          {message && <p role="status">{message}</p>}
        </form>
        {account.avatarKey && <button className={styles.unblock} disabled={pending} onClick={clearAvatar}>Remove profile avatar</button>}
        <dl className={styles.details}><div><dt>Account status</dt><dd>{account.accountStatus}</dd></div><div><dt>Account ID</dt><dd>{account.userId}</dd></div></dl>
      </>}
      <button className={styles.signOut} disabled={pending} onClick={signOut}>Sign out</button>
    </div>
    {account && <NotificationPreferences />}
  </section>;
}

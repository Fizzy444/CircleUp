'use client';

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { identityClient, browserSessionClient } from '../auth/grpc';
import { NotificationPreferences } from './notification-preferences';
import {
  CUSTOM_SWATCHES,
  fileToDataUrl,
  loadProfileCustomization,
  saveProfileCustomization,
  type ProfileCustomization,
} from '../../lib/customization-store';
import formStyles from '../auth/signup-form.module.css';
import socialStyles from '../social/social.module.css';
import styles from './account-panel.module.css';

type Account = Awaited<ReturnType<typeof identityClient.getMe>>;

export function AccountPanel({
  onSignOut,
  onProfileChange,
}: {
  onSignOut: () => void;
  onProfileChange?: (name: string, custom?: ProfileCustomization) => void;
}) {
  const [account, setAccount] = useState<Account>();
  const [name, setName] = useState('');
  const [custom, setCustom] = useState<ProfileCustomization>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    identityClient
      .getMe({}, { signal: controller.signal })
      .then(result => {
        if (!controller.signal.aborted) {
          setAccount(result);
          setName(result.displayName);
          setCustom(loadProfileCustomization(result.userId));
        }
      })
      .catch(reason => {
        if (!controller.signal.aborted) setError(ConnectError.from(reason).rawMessage);
      });
    return () => controller.abort();
  }, [attempt]);

  async function handleAvatarUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !account) return;
    try {
      const dataUrl = await fileToDataUrl(file);
      const next = { ...custom, avatarDataUrl: dataUrl };
      setCustom(next);
      saveProfileCustomization(account.userId, next);
      onProfileChange?.(name.trim() || account.displayName, next);
      setMessage('Profile icon updated.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to read image.');
    }
  }

  function removeAvatarPhoto() {
    if (!account) return;
    const next = { ...custom, avatarDataUrl: undefined };
    setCustom(next);
    saveProfileCustomization(account.userId, next);
    onProfileChange?.(name.trim() || account.displayName, next);
    setMessage('Profile icon removed.');
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account) return;
    setPending(true);
    setError('');
    setMessage('');
    try {
      let nextName = account.displayName;
      if (name.trim() && name.trim() !== account.displayName) {
        const result = await identityClient.updateProfile({ displayName: name.trim() });
        nextName = result.displayName;
        setAccount(previous => previous && { ...previous, displayName: result.displayName });
        setName(result.displayName);
      }
      saveProfileCustomization(account.userId, custom);
      onProfileChange?.(nextName, custom);
      setMessage('Profile saved!');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    setPending(true);
    setError('');
    try {
      await browserSessionClient.signOut({});
      onSignOut();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className={styles.page} aria-labelledby="account-title">
      <header className={styles.heading}>
        <h1 id="account-title">Profile &amp; customization</h1>
      </header>
      <div className={styles.card}>
        {error && (
          <p role="alert" className={formStyles.error}>
            {error}
          </p>
        )}
        {!account ? (
          error ? (
            <button type="button" className={formStyles.button} onClick={() => setAttempt(v => v + 1)}>
              Try again
            </button>
          ) : (
            <p role="status">Loading your account…</p>
          )
        ) : (
          <>
            {/* Live Preview Hero Card */}
            <div style={{ borderRadius: 14, overflow: 'hidden', border: '1px solid var(--divider)', background: 'var(--bg-user)' }}>
              <div style={{ height: 74, background: custom.bannerColor || 'var(--accent)' }} />
              <div style={{ padding: '0 16px 16px', display: 'grid', gap: 6 }}>
                <div style={{ marginTop: -38, width: 72, height: 72, borderRadius: '50%', padding: 4, background: 'var(--bg-user)' }}>
                  <div
                    style={{
                      width: '100%',
                      height: '100%',
                      borderRadius: '50%',
                      background: custom.avatarColor || 'var(--accent)',
                      overflow: 'hidden',
                      display: 'grid',
                      placeItems: 'center',
                      fontSize: 22,
                      fontWeight: 700,
                      color: '#fff',
                    }}
                  >
                    {custom.avatarDataUrl ? (
                      <img src={custom.avatarDataUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      (name || account.displayName || 'C').charAt(0).toUpperCase()
                    )}
                  </div>
                </div>
                <h2 style={{ fontSize: 20, margin: 0 }}>{name || account.displayName || 'Your account'}</h2>
                {custom.statusText?.trim() && <p style={{ fontSize: 13 }}>{custom.statusText.trim()}</p>}
                <small>{account.email}</small>
                {custom.bio?.trim() && (
                  <div style={{ marginTop: 6, padding: 10, borderRadius: 8, background: 'var(--bg-dock)' }}>
                    <span className={socialStyles.sectionLabel}>About me</span>
                    <p style={{ fontSize: 13, marginTop: 4 }}>{custom.bio.trim()}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Icon Upload & Color Swatches */}
            <div style={{ display: 'grid', gap: 10, paddingTop: 6 }}>
              <span className={socialStyles.sectionLabel}>Profile icon &amp; colors</span>
              <div className={socialStyles.actionsRow}>
                <label className={socialStyles.primaryBtn} style={{ cursor: 'pointer' }}>
                  {custom.avatarDataUrl ? 'Change icon' : 'Upload icon'}
                  <input type="file" accept="image/*" hidden onChange={e => void handleAvatarUpload(e)} />
                </label>
                {custom.avatarDataUrl && (
                  <button type="button" className={socialStyles.dangerBtn} onClick={removeAvatarPhoto}>
                    Remove
                  </button>
                )}
              </div>
              <small>Avatar color</small>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {CUSTOM_SWATCHES.map(hex => {
                  const selected = (custom.avatarColor || '').toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={`av-${hex}`}
                      type="button"
                      aria-label={`Avatar color ${hex}`}
                      onClick={() => setCustom(prev => ({ ...prev, avatarColor: hex }))}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        background: hex,
                        border: selected ? '2px solid #fff' : '2px solid transparent',
                        cursor: 'pointer',
                      }}
                    />
                  );
                })}
              </div>
              <small>Banner color</small>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {CUSTOM_SWATCHES.map(hex => {
                  const selected = (custom.bannerColor || '#5865F2').toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={`bn-${hex}`}
                      type="button"
                      aria-label={`Banner color ${hex}`}
                      onClick={() => setCustom(prev => ({ ...prev, bannerColor: hex }))}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: '50%',
                        background: hex,
                        border: selected ? '2px solid #fff' : '2px solid transparent',
                        cursor: 'pointer',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            <form className={`${formStyles.form} ${styles.profileForm}`} onSubmit={save}>
              <label>
                Display name
                <input value={name} onChange={event => setName(event.target.value)} required maxLength={80} />
              </label>
              <label>
                Custom status
                <input
                  value={custom.statusText ?? ''}
                  onChange={e => setCustom(prev => ({ ...prev, statusText: e.target.value }))}
                  placeholder="Online, in class, gaming…"
                  maxLength={60}
                />
              </label>
              <label>
                About me (Bio)
                <textarea
                  rows={3}
                  className={socialStyles.input}
                  value={custom.bio ?? ''}
                  onChange={e => setCustom(prev => ({ ...prev, bio: e.target.value }))}
                  placeholder="Tell your circles about yourself"
                  maxLength={240}
                />
              </label>
              <button type="submit" className={formStyles.button} disabled={pending}>
                {pending ? 'Saving…' : 'Save profile'}
              </button>
              {message && <p role="status">{message}</p>}
            </form>

            <dl className={styles.details}>
              <div>
                <dt>Account status</dt>
                <dd>{account.accountStatus}</dd>
              </div>
              <div>
                <dt>Account ID</dt>
                <dd>{account.userId}</dd>
              </div>
            </dl>
          </>
        )}
        <button type="button" className={styles.signOut} disabled={pending} onClick={signOut}>
          Sign out
        </button>
      </div>
      {account && <NotificationPreferences />}
    </section>
  );
}

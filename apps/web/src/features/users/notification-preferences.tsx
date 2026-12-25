'use client';

import { useEffect, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { Channel, type NotificationPreference } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { notificationsClient } from '../auth/grpc';
import styles from './account-panel.module.css';
import formStyles from '../auth/signup-form.module.css';

const categories = ['safety', 'location', 'calls', 'events', 'expenses', 'media', 'groups', 'system'];
const channels = [[Channel.PUSH, 'Push'], [Channel.EMAIL, 'Email'], [Channel.SMS, 'SMS']] as const;

export function NotificationPreferences() {
  const [preferences, setPreferences] = useState<NotificationPreference[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError('');
    notificationsClient.getPreferences({}, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setPreferences(result.preferences);
    }).catch(reason => { if (!controller.signal.aborted) setError(ConnectError.from(reason).rawMessage); });
    return () => controller.abort();
  }, [attempt]);

  async function change(channel: Channel, category: string, enabled: boolean) {
    setPending(true); setError('');
    try {
      const { preference } = await notificationsClient.updatePreference({ channel, category, enabled });
      if (preference) setPreferences(previous => [...(previous ?? []).filter(item => item.channel !== channel || item.category !== category), preference]);
    } catch (reason) { setError(ConnectError.from(reason).rawMessage); }
    finally { setPending(false); }
  }

  return <section className={`${styles.card} ${styles.preferences}`} aria-labelledby="notification-heading">
    <h2 id="notification-heading" className={styles.sectionHeading}>Notifications</h2>
    <p>Choose how you receive updates.</p>
    {error && <p role="alert" className={formStyles.error}>{error}</p>}
    {!preferences ? (error ? <button className={formStyles.button} onClick={() => setAttempt(value => value + 1)}>Try again</button> : <p role="status">Loading preferences…</p>) : <table className={styles.preferenceTable}>
      <thead><tr><th scope="col">Category</th>{channels.map(([channel, label]) => <th key={channel} scope="col">{label}</th>)}</tr></thead>
      <tbody>{categories.map(category => <tr key={category}><th scope="row">{category}</th>{channels.map(([channel, label]) => {
        const preference = preferences.find(item => item.channel === channel && item.category === category);
        return <td key={channel}><input type="checkbox" aria-label={`${category} ${label} notifications`} checked={preference?.enabled ?? true} disabled={pending || preference?.guardianLocked} onChange={event => void change(channel, category, event.target.checked)} />{preference?.guardianLocked && <span className={styles.locked}>Locked</span>}</td>;
      })}</tr>)}</tbody>
    </table>}
  </section>;
}

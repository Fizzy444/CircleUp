'use client';

import { useCallback, useState, type FormEvent } from 'react';
import { Channel } from '@circleup/generated/web/notifications/v1/notifications_pb';
import { notifications } from './grpc';
import { errorMessage, RemoteState, Status, Table, useRemote } from './ui';

const categories = ['safety', 'location', 'calls', 'events', 'expenses', 'media', 'groups', 'system'];
const channels = [[Channel.PUSH, 'Push'], [Channel.EMAIL, 'Email'], [Channel.SMS, 'SMS']] as const;

export function GuardianPreferences({ userId }: { userId: string }) {
  const load = useCallback((signal: AbortSignal) => notifications.getPreferences({ userId }, { signal }), [userId]);
  const { data, error, reload } = useRemote(load);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const channel = Number(values.get('channel')) as Channel;
    const category = String(values.get('category'));
    const locked = values.get('lock') === 'true';
    const preference = values.get('enabled');
    if (!window.confirm(`${locked ? 'Lock' : 'Unlock'} this notification preference?`)) return;
    setBusy(true); setProblem(''); setMessage('');
    try {
      await notifications.setGuardianLock({ userId, channel, category, locked, enabled: preference === 'keep' ? undefined : preference === 'true' });
      setMessage('Notification preference updated.'); reload();
    } catch (reason) { setProblem(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  return <section className="section"><h3>Notification controls</h3><p className="muted">Review preferences and manage guardian locks for this account.</p>
    {message && <p className="notice success" role="status">{message}</p>}
    {data ? <><Table headings={['Category', 'Channel', 'Delivery', 'Guardian lock']} rows={data.preferences.map(pref => ({ key: pref.id, cells: [pref.category, channels.find(([value]) => value === pref.channel)?.[1] ?? 'Unknown', <Status value={pref.enabled ? 'ACTIVE' : 'INACTIVE'} />, pref.guardianLocked ? 'Locked' : 'Unlocked'] }))} empty="No explicit notification preferences; default delivery is enabled." />
      <form className="form-grid" onSubmit={save}>
        <label>Category<select name="category">{categories.map(category => <option key={category}>{category}</option>)}</select></label><label>Channel<select name="channel">{channels.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Guardian lock<select name="lock"><option value="true">Lock</option><option value="false">Unlock</option></select></label><label>Delivery<select name="enabled"><option value="keep">Keep existing value</option><option value="true">Enabled</option><option value="false">Disabled</option></select></label>
        {problem && <p className="notice error full" role="alert">{problem}</p>}<button className="full" disabled={busy}>{busy ? 'Saving…' : 'Apply notification control'}</button>
      </form></> : <RemoteState error={error} retry={reload} />}
  </section>;
}

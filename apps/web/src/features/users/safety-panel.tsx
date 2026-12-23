'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import type { UserBlock } from '@circleup/generated/web/admin/v1/moderation_pb';
import { blockClient, reportClient } from '../auth/grpc';
import formStyles from '../auth/signup-form.module.css';
import styles from './account-panel.module.css';

const targetTypes = ['user', 'group', 'message', 'media', 'event', 'call', 'expense'];

export function SafetyPanel() {
  const [blocks, setBlocks] = useState<UserBlock[]>();
  const [cursors, setCursors] = useState(['']);
  const [next, setNext] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [listError, setListError] = useState('');
  const [message, setMessage] = useState('');
  const cursor = cursors[cursors.length - 1];

  useEffect(() => {
    const controller = new AbortController();
    setBlocks(undefined); setListError('');
    blockClient.listBlocks({ page: { limit: 20, cursor } }, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) { setBlocks(result.blocks); setNext(result.page?.nextCursor || ''); }
    }).catch(reason => { if (!controller.signal.aborted) setListError(ConnectError.from(reason).rawMessage); });
    return () => controller.abort();
  }, [cursor, attempt]);

  async function submit(event: FormEvent<HTMLFormElement>, kind: 'report' | 'block') {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const targetId = String(values.get('targetId')).trim();
    const reason = String(values.get('reason')).trim();
    setPending(true); setError(''); setMessage('');
    try {
      if (kind === 'report') {
        const result = await reportClient.submitReport({ targetType: String(values.get('targetType')), targetId, reason });
        setMessage(`Report submitted. Reference ID: ${result.reportId}`);
      } else {
        await blockClient.createBlock({ blockedUserId: targetId, reason: reason || undefined });
        setMessage('User blocked.'); setCursors(['']); setAttempt(value => value + 1);
      }
      form.reset();
    } catch (reason) { setError(ConnectError.from(reason).rawMessage); }
    finally { setPending(false); }
  }

  async function unblock(userId: string) {
    if (!window.confirm('Unblock this user?')) return;
    setPending(true); setError(''); setMessage('');
    try { await blockClient.removeBlock({ blockedUserId: userId }); setMessage('User unblocked.'); setCursors(['']); setAttempt(value => value + 1); }
    catch (reason) { setError(ConnectError.from(reason).rawMessage); }
    finally { setPending(false); }
  }

  return <div className={styles.page}><section className={styles.card} aria-labelledby="safety-heading">
    <h2 id="safety-heading" className={styles.sectionHeading}>Safety and privacy</h2><p>Report inappropriate activity or manage blocked users.</p>
    {error && <p className={formStyles.error} role="alert">{error}</p>}{message && <p className={styles.feedback} role="status">{message}</p>}
    <div className={styles.safetySection}><h3>Submit a report</h3><form className={formStyles.form} onSubmit={event => void submit(event, 'report')}>
      <label>Report type<select name="targetType" className={styles.input}>{targetTypes.map(type => <option value={type} key={type}>{type}</option>)}</select></label>
      <label>Reported item ID<input name="targetId" required maxLength={36} placeholder="Enter the item or account ID" /></label>
      <label>Reason<textarea name="reason" className={styles.input} required minLength={5} maxLength={1000} rows={3} /></label>
      <button className={formStyles.button} disabled={pending}>Submit report</button>
    </form></div>
    <div className={styles.safetySection}><h3>Block a user</h3><form className={formStyles.form} onSubmit={event => void submit(event, 'block')}>
      <label>User account ID<input name="targetId" required maxLength={36} placeholder="Enter the account ID" /></label>
      <label>Reason (optional)<textarea name="reason" className={styles.input} maxLength={500} rows={2} /></label>
      <button className={formStyles.button} disabled={pending}>Block user</button>
    </form></div>
    <div className={styles.safetySection}><h3>Blocked users</h3>
      {listError ? <><p className={formStyles.error} role="alert">{listError}</p><button className={formStyles.button} onClick={() => setAttempt(value => value + 1)}>Try again</button></> : !blocks ? <p role="status">Loading blocked users…</p> : blocks.length ? <ul className={styles.blockList}>{blocks.map(block => <li key={block.blockId}><span>{block.blockedUserId}{block.reason && <small>{block.reason}</small>}</span><button className={styles.unblock} disabled={pending} onClick={() => void unblock(block.blockedUserId)}>Unblock</button></li>)}</ul> : <p>No blocked users.</p>}
      {blocks && (cursors.length > 1 || next) && <div className={styles.pagination}><button className={styles.unblock} disabled={cursors.length === 1} onClick={() => setCursors(previous => previous.slice(0, -1))}>Previous</button><button className={styles.unblock} disabled={!next} onClick={() => setCursors(previous => [...previous, next])}>Next</button></div>}
    </div>
  </section></div>;
}

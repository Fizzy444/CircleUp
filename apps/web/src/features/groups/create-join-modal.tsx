'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { groupsClient } from '../auth/grpc';
import styles from '../social/social.module.css';

type Mode = 'choose' | 'create' | 'join';

export function CreateJoinGroupModal({
  visible,
  onClose,
  onSuccess,
}: {
  visible: boolean;
  onClose: () => void;
  onSuccess: (groupId: string, groupName: string) => void | Promise<void>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<Mode>('choose');
  const [groupName, setGroupName] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (visible && !dialog.open) {
      setMode('choose');
      setError('');
      dialog.showModal();
    } else if (!visible && dialog.open) {
      dialog.close();
    }
  }, [visible]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    const name = groupName.trim();
    if (!name || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await groupsClient.createGroup({ name });
      setGroupName('');
      await onSuccess(res.groupId, name);
      onClose();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Unable to create group.');
    } finally {
      setBusy(false);
    }
  }

  async function handleJoin(e: FormEvent) {
    e.preventDefault();
    const token = inviteToken.trim();
    if (!token || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await groupsClient.acceptInvitation({ token });
      setInviteToken('');
      await onSuccess(res.groupId, '');
      onClose();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Invalid or expired invite token.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      onClose={onClose}
      onClick={e => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className={styles.modalHeader}>
        {mode !== 'choose' && (
          <button
            type="button"
            className={styles.closeBtn}
            aria-label="Back"
            onClick={() => {
              setMode('choose');
              setError('');
            }}
          >
            ←
          </button>
        )}
        <h2>
          {mode === 'choose' ? 'Add a Group' : mode === 'create' ? 'Create a Group' : 'Join a Group'}
        </h2>
        <button type="button" className={styles.closeBtn} aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className={styles.modalBody}>
        {error && <div className={styles.errorBox} role="alert">{error}</div>}

        {mode === 'choose' ? (
          <>
            <button type="button" className={styles.optionCard} onClick={() => setMode('create')}>
              <span className={styles.optionIcon} style={{ background: 'var(--accent)' }}>+</span>
              <span className={styles.optionText}>
                <strong>Create a Group</strong>
                <small>Start a new circle for your friends or family</small>
              </span>
              <span style={{ color: 'var(--muted)' }}>›</span>
            </button>
            <button type="button" className={styles.optionCard} onClick={() => setMode('join')}>
              <span className={styles.optionIcon} style={{ background: 'var(--green)' }}>→</span>
              <span className={styles.optionText}>
                <strong>Join a Group</strong>
                <small>Enter an invite token from a friend</small>
              </span>
              <span style={{ color: 'var(--muted)' }}>›</span>
            </button>
          </>
        ) : mode === 'create' ? (
          <form onSubmit={e => void handleCreate(e)} style={{ display: 'grid', gap: 10 }}>
            <label className={styles.sectionLabel}>Group Name</label>
            <input
              className={styles.input}
              placeholder="Weekend trip"
              maxLength={80}
              value={groupName}
              onChange={e => setGroupName(e.target.value)}
              autoFocus
            />
            <button type="submit" className={styles.primaryBtn} disabled={busy || !groupName.trim()}>
              {busy ? 'Creating…' : 'Create Group'}
            </button>
          </form>
        ) : (
          <form onSubmit={e => void handleJoin(e)} style={{ display: 'grid', gap: 10 }}>
            <label className={styles.sectionLabel}>Invite Token</label>
            <input
              className={styles.input}
              placeholder="Paste invite token"
              value={inviteToken}
              onChange={e => setInviteToken(e.target.value)}
              autoFocus
            />
            <button type="submit" className={styles.greenBtn} disabled={busy || !inviteToken.trim()}>
              {busy ? 'Joining…' : 'Join Group'}
            </button>
          </form>
        )}
      </div>
    </dialog>
  );
}

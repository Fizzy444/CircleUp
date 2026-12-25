'use client';

import { useEffect, useRef, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import type { FriendEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import styles from '../social/social.module.css';

function getInitials(name: string): string {
  return (
    name
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 2)
      .map(w => w[0])
      .join('')
      .toUpperCase() || 'C'
  );
}

export function InviteModal({
  visible,
  groupId,
  groupName,
  friends,
  onClose,
  onDmSent,
}: {
  visible: boolean;
  groupId: string;
  groupName: string;
  friends: FriendEntry[];
  onClose: () => void;
  onDmSent?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});
  const [sendingId, setSendingId] = useState<string>();

  const generate = async () => {
    if (!groupId) return;
    setLoading(true);
    setError('');
    setCopied(false);
    setSentIds({});
    try {
      const res = await groupsClient.inviteMember({ groupId, usageLimit: 10 });
      setToken(res.inviteToken);
    } catch (reason) {
      setError(
        ConnectError.from(reason).rawMessage ||
          'Only group owners and admins can create invite links.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (visible && !dialog.open) {
      setToken('');
      dialog.showModal();
      void generate();
    } else if (!visible && dialog.open) {
      dialog.close();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, groupId]);

  const inviteText = token ? `Join "${groupName}" on CircleUp!\nInvite token: ${token}` : '';

  async function copyLink() {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(inviteText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Unable to copy automatically — select the token manually.');
    }
  }

  async function sendToFriend(friend: FriendEntry) {
    if (!token || sendingId || sentIds[friend.userId]) return;
    setSendingId(friend.userId);
    setError('');
    try {
      await groupsClient.sendDirectMessage({
        peerId: friend.userId,
        messageId: crypto.randomUUID(),
        body: inviteText,
      });
      setSentIds(prev => ({ ...prev, [friend.userId]: true }));
      onDmSent?.();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Could not send invite.');
    } finally {
      setSendingId(undefined);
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
        <h2>Invite to {groupName}</h2>
        <button type="button" className={styles.closeBtn} aria-label="Close invite modal" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className={styles.modalBody}>
        {error && <div className={styles.errorBox} role="alert">{error}</div>}

        <div className={styles.infoCard}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span className={styles.sectionLabel}>Invite Token</span>
            <button type="button" className={styles.secondaryBtn} style={{ minHeight: 28, padding: '0 10px', fontSize: 12 }} disabled={loading} onClick={() => void generate()}>
              New token
            </button>
          </div>
          {loading ? (
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>Generating invite link…</p>
          ) : token ? (
            <>
              <div style={{ background: 'var(--bg-dock)', padding: 10, borderRadius: 8 }}>
                <span className={styles.mono}>{token}</span>
              </div>
              <button type="button" className={styles.primaryBtn} onClick={() => void copyLink()}>
                {copied ? 'Copied!' : 'Copy Invite Link'}
              </button>
            </>
          ) : (
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>No invite token available.</p>
          )}
        </div>

        <span className={styles.sectionLabel}>Send to a Friend in DMs</span>
        <div className={styles.inviteList}>
          {!friends.length ? (
            <p style={{ fontSize: 13, color: 'var(--muted)' }}>
              No friends added yet. Use Copy Invite Link above to share!
            </p>
          ) : (
            friends.map(friend => {
              const isSent = Boolean(sentIds[friend.userId]);
              const isSending = sendingId === friend.userId;
              return (
                <div key={friend.friendshipId} className={styles.inviteRow}>
                  <span className={styles.smallAvatar}>{getInitials(friend.displayName)}</span>
                  <strong style={{ flex: 1, fontSize: 14 }}>{friend.displayName}</strong>
                  <button
                    type="button"
                    className={isSent ? styles.secondaryBtn : styles.greenBtn}
                    style={{ minHeight: 32, padding: '0 12px', fontSize: 13 }}
                    disabled={!token || isSent || Boolean(sendingId)}
                    onClick={() => void sendToFriend(friend)}
                  >
                    {isSent ? 'Sent' : isSending ? 'Sending…' : 'Invite'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </dialog>
  );
}

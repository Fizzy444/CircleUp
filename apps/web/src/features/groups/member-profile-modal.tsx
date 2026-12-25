'use client';

import { useEffect, useRef, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { GroupRole, type FriendEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import styles from '../social/social.module.css';

export interface WebProfileTarget {
  userId: string;
  displayName: string;
  role?: GroupRole;
  isMe?: boolean;
}

export interface WebSocialSnapshot {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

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

function roleLabel(role?: GroupRole): string {
  if (role === GroupRole.OWNER) return 'Owner';
  if (role === GroupRole.ADMIN) return 'Admin';
  if (role === GroupRole.MEMBER) return 'Member';
  return '';
}

export function MemberProfileModal({
  member,
  social,
  onClose,
  onSocialChanged,
  onOpenDm,
}: {
  member?: WebProfileTarget;
  social: WebSocialSnapshot;
  onClose: () => void;
  onSocialChanged: () => void | Promise<void>;
  onOpenDm: (peerId: string, displayName: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (member && !dialog.open) {
      setError('');
      setNotice('');
      dialog.showModal();
    } else if (!member && dialog.open) {
      dialog.close();
    }
  }, [member]);

  if (!member) return <dialog ref={ref} className={styles.dialog} />;

  const friend = social.friends.find(f => f.userId === member.userId);
  const incomingReq = social.incoming.find(r => r.userId === member.userId);
  const outgoingReq = social.outgoing.find(r => r.userId === member.userId);
  const role = roleLabel(member.role);

  async function run(fn: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const msg = await fn();
      setNotice(msg);
      await onSocialChanged();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Action failed.');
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
      <div className={styles.banner}>
        <button type="button" className={styles.closeBtn} aria-label="Close profile" onClick={onClose}>
          ✕
        </button>
      </div>
      <div className={styles.profileBody}>
        <div className={styles.avatarWrap}>
          <div className={styles.avatarCircle}>
            {getInitials(member.displayName)}
            <i className={styles.onlineDot} aria-hidden="true" />
          </div>
        </div>
        <div className={styles.nameRow}>
          <h2>{member.displayName}</h2>
          {member.isMe && <span className={`${styles.chip} ${styles.chipAccent}`}>You</span>}
          {role && (
            <span className={`${styles.chip} ${member.role === GroupRole.OWNER ? styles.chipOwner : ''}`}>
              {role}
            </span>
          )}
        </div>

        <div className={styles.infoCard}>
          <span className={styles.sectionLabel}>User ID</span>
          <span className={styles.mono}>{member.userId}</span>
        </div>

        {error && <div className={styles.errorBox} role="alert">{error}</div>}
        {notice && <div className={styles.successBox} role="status">{notice}</div>}

        {member.isMe ? (
          <p style={{ fontSize: 13, color: 'var(--muted)' }}>This is your profile.</p>
        ) : friend ? (
          <div className={styles.actionsRow}>
            <button
              type="button"
              className={`${styles.primaryBtn} ${styles.grow}`}
              onClick={() => {
                onClose();
                onOpenDm(member.userId, member.displayName);
              }}
            >
              Send Message
            </button>
            <button
              type="button"
              className={styles.dangerBtn}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await groupsClient.cancelFriendRequest({ requestId: friend.friendshipId });
                  return 'Removed from friends.';
                })
              }
            >
              Remove
            </button>
          </div>
        ) : incomingReq ? (
          <div className={styles.actionsRow}>
            <button
              type="button"
              className={`${styles.greenBtn} ${styles.grow}`}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await groupsClient.respondFriendRequest({
                    requestId: incomingReq.friendshipId,
                    accept: true,
                  });
                  return 'Friend request accepted!';
                })
              }
            >
              Accept Request
            </button>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await groupsClient.respondFriendRequest({
                    requestId: incomingReq.friendshipId,
                    accept: false,
                  });
                  return 'Friend request declined.';
                })
              }
            >
              Decline
            </button>
          </div>
        ) : outgoingReq ? (
          <div className={styles.actionsRow}>
            <span className={`${styles.chip} ${styles.grow}`} style={{ padding: '10px 12px', textAlign: 'center' }}>
              Friend request sent
            </span>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await groupsClient.cancelFriendRequest({ requestId: outgoingReq.friendshipId });
                  return 'Friend request cancelled.';
                })
              }
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            className={styles.primaryBtn}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const res = await groupsClient.sendFriendRequest({ userId: member.userId });
                return res.status === 'accepted'
                  ? 'You are now friends! Open DMs from Discover.'
                  : 'Friend request sent!';
              })
            }
          >
            {busy ? 'Sending…' : 'Send Friend Request'}
          </button>
        )}
      </div>
    </dialog>
  );
}

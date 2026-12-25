'use client';

import { useCallback, useEffect, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import { GroupRole, type GroupMember } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import type { WebProfileTarget } from './member-profile-modal';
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

export function MembersPanel({
  groupId,
  currentUserId,
  onSelectMember,
}: {
  groupId: string;
  currentUserId?: string;
  onSelectMember: (target: WebProfileTarget) => void;
}) {
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!groupId) {
      setMembers([]);
      setLoading(false);
      return;
    }
    try {
      const res = await groupsClient.listMembers({ groupId, page: { limit: 100 } });
      setMembers(res.members);
      setError('');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Unable to load members.');
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    setLoading(true);
    void load();
    const timer = setInterval(() => void load(), 15_000);
    return () => clearInterval(timer);
  }, [load]);

  const q = query.trim().toLowerCase();
  const filtered = members.filter(
    m => !q || (m.displayName || '').toLowerCase().includes(q) || m.userId.toLowerCase().includes(q),
  );
  const owners = filtered.filter(m => m.role === GroupRole.OWNER);
  const admins = filtered.filter(m => m.role === GroupRole.ADMIN);
  const regulars = filtered.filter(m => m.role === GroupRole.MEMBER || m.role === GroupRole.UNSPECIFIED);

  function renderSection(title: string, list: GroupMember[]) {
    if (!list.length) return null;
    return (
      <div style={{ display: 'grid', gap: 6 }}>
        <span className={styles.sectionLabel}>
          {title} — {list.length}
        </span>
        <div className={styles.membersCard}>
          {list.map(m => {
            const isMe = Boolean(currentUserId && m.userId === currentUserId);
            return (
              <button
                key={m.membershipId}
                type="button"
                className={styles.memberBtn}
                onClick={() =>
                  onSelectMember({
                    userId: m.userId,
                    displayName: m.displayName || 'CircleUp user',
                    role: m.role,
                    isMe,
                  })
                }
              >
                <span className={styles.smallAvatar}>{getInitials(m.displayName || 'C')}</span>
                <div className={styles.memberMeta}>
                  <div className={styles.nameRow}>
                    <strong>{m.displayName || 'CircleUp user'}</strong>
                    {isMe && <span className={`${styles.chip} ${styles.chipAccent}`}>You</span>}
                  </div>
                  <small>Click to view profile</small>
                </div>
                <span style={{ color: 'var(--muted)' }}>›</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div style={{ flex: 1, overflowY: 'auto' }}>
      <div className={styles.membersWrap}>
        <div className={styles.searchInputWrap}>
          <span style={{ color: 'var(--muted)' }}>⌕</span>
          <input
            aria-label="Search members"
            placeholder="Search members…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>

        {error && <div className={styles.errorBox} role="alert">{error}</div>}

        {loading ? (
          <p style={{ color: 'var(--muted)', fontSize: 14 }}>Loading members…</p>
        ) : !filtered.length ? (
          <p style={{ color: 'var(--muted)', fontSize: 14 }}>
            {query ? 'No members match your search.' : 'No members in this group yet.'}
          </p>
        ) : (
          <>
            {renderSection('Owner', owners)}
            {renderSection('Admins', admins)}
            {renderSection('Members', regulars)}
          </>
        )}
      </div>
    </div>
  );
}

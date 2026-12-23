'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import {
  GroupRole,
  GroupStatus,
  InviteChannel,
  type GroupMember,
  type GroupSummary,
} from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import styles from '../features.module.css';
import layout from './groups-panel.module.css';
import type { ActivitySection } from '@circleup/circles';

function roleLabel(role: GroupRole): string {
  if (role === GroupRole.OWNER) return 'Owner';
  if (role === GroupRole.ADMIN) return 'Admin';
  if (role === GroupRole.MEMBER) return 'Member';
  return 'Unknown';
}

function statusLabel(status: GroupStatus): string {
  if (status === GroupStatus.ACTIVE) return 'Active';
  if (status === GroupStatus.ARCHIVED) return 'Archived';
  if (status === GroupStatus.DELETED) return 'Deleted';
  return 'Unknown';
}

function initials(name?: string): string {
  return (
    name
      ?.match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 2)
      .map(word => word[0])
      .join('')
      .toUpperCase() || '?'
  );
}

export function GroupsPanel({
  selectedGroupId,
  onSelectGroup,
  onGroupsChange,
  dialog,
  onDialogClose,
  onOpenDialog,
  onOpenActivity,
  onOpenChat,
  onOpenMap,
  onOpenCalls,
}: {
  selectedGroupId: string;
  onSelectGroup: (groupId: string, groupName: string) => void;
  onGroupsChange: (groups: GroupSummary[]) => void;
  dialog?: 'create' | 'join';
  onDialogClose: () => void;
  onOpenDialog: (action: 'create' | 'join') => void;
  onOpenActivity: (section: ActivitySection) => void;
  onOpenChat?: () => void;
  onOpenMap?: () => void;
  onOpenCalls?: () => void;
}) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [groupName, setGroupName] = useState('');
  const [inviteTokenInput, setInviteTokenInput] = useState('');
  const [generatedToken, setGeneratedToken] = useState('');
  const [contactChannel, setContactChannel] = useState<InviteChannel>(InviteChannel.EMAIL);
  const [contactDestination, setContactDestination] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const dialogRef = useRef<HTMLDialogElement>(null);
  const memberRequest = useRef(0);
  const selectedId = useRef(selectedGroupId);
  selectedId.current = selectedGroupId;

  const selectedGroup = groups.find(g => g.groupId === selectedGroupId) ?? groups[0];

  const loadGroups = useCallback(
    async (preferredId?: string) => {
      setLoading(true);
      setError('');
      try {
        const res = await groupsClient.listMyGroups({ page: { limit: 50 } });
        setGroups(res.groups);
        onGroupsChange(res.groups);
        const selected =
          res.groups.find(group => group.groupId === (preferredId ?? selectedId.current)) ?? res.groups[0];
        onSelectGroup(selected?.groupId ?? '', selected?.name ?? '');
      } catch (reason) {
        setError(ConnectError.from(reason).rawMessage);
      } finally {
        setLoading(false);
      }
    },
    [onSelectGroup, onGroupsChange],
  );

  const loadMembers = useCallback(async (groupId: string) => {
    const request = ++memberRequest.current;
    if (!groupId) {
      setMembers([]);
      return;
    }
    try {
      const res = await groupsClient.listMembers({ groupId, page: { limit: 50 } });
      if (request === memberRequest.current) setMembers(res.members);
    } catch (reason) {
      if (request === memberRequest.current) setError(ConnectError.from(reason).rawMessage);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    setMembers([]);
    setGeneratedToken('');
    void loadMembers(selectedGroup?.groupId ?? '');
  }, [selectedGroup?.groupId, loadMembers]);

  useEffect(() => {
    const element = dialogRef.current;
    if (dialog && element && !element.open) element.showModal();
    if (!dialog && element?.open) element.close();
  }, [dialog]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    if (!groupName.trim() || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const res = await groupsClient.createGroup({ name: groupName.trim() });
      const createdName = groupName.trim();
      setGroupName('');
      setNotice(`Group "${createdName}" created.`);
      onSelectGroup(res.groupId, createdName);
      await loadGroups(res.groupId);
      onDialogClose();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleCreateInviteLink() {
    if (!selectedGroup || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const res = await groupsClient.inviteMember({
        groupId: selectedGroup.groupId,
        usageLimit: 10,
      });
      setGeneratedToken(res.inviteToken);
      setNotice('Invite link token created. Copy it now — only its hash is stored.');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleContactInvite(event: FormEvent) {
    event.preventDefault();
    if (!selectedGroup || !contactDestination.trim() || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const res = await groupsClient.inviteMemberByContact({
        groupId: selectedGroup.groupId,
        channel: contactChannel,
        destination: contactDestination.trim(),
      });
      setContactDestination('');
      setNotice(
        `Invitation sent to ${res.maskedDestination}${res.deliveryQueued ? ' (queued).' : ' (saved).'}`,
      );
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRespondInvite(accept: boolean) {
    if (!inviteTokenInput.trim() || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (accept) {
        const res = await groupsClient.acceptInvitation({ token: inviteTokenInput.trim() });
        setNotice('Joined group.');
        onSelectGroup(res.groupId, '');
        await loadGroups(res.groupId);
      } else {
        await groupsClient.declineInvitation({ token: inviteTokenInput.trim() });
        setNotice('Invitation declined.');
      }
      setInviteTokenInput('');
      onDialogClose();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRoleChange(userId: string, role: GroupRole) {
    if (!selectedGroup || pending) return;
    setPending(true);
    setError('');
    try {
      await groupsClient.updateMemberRole({ groupId: selectedGroup.groupId, userId, role });
      setNotice('Member role updated.');
      await loadMembers(selectedGroup.groupId);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRemove(userId: string) {
    if (!selectedGroup || pending || !window.confirm('Remove this member from the group?')) return;
    setPending(true);
    setError('');
    try {
      await groupsClient.removeMember({ groupId: selectedGroup.groupId, userId });
      setNotice('Member removed.');
      await loadMembers(selectedGroup.groupId);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleTransfer(userId: string) {
    if (!selectedGroup || pending || !window.confirm('Transfer group ownership to this member?')) return;
    setPending(true);
    setError('');
    try {
      await groupsClient.transferOwnership({ groupId: selectedGroup.groupId, newOwnerId: userId });
      setNotice('Ownership transferred.');
      await loadGroups();
      await loadMembers(selectedGroup.groupId);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleLeave() {
    if (!selectedGroup || pending || !window.confirm(`Leave "${selectedGroup.name}"?`)) return;
    setPending(true);
    setError('');
    try {
      await groupsClient.leaveGroup({ groupId: selectedGroup.groupId });
      setNotice('You left the group.');
      onSelectGroup('', '');
      await loadGroups();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  const canManage = selectedGroup?.myRole === GroupRole.OWNER || selectedGroup?.myRole === GroupRole.ADMIN;
  const isOwner = selectedGroup?.myRole === GroupRole.OWNER;

  const overviewRows: { key: string; label: string; hint: string; onClick: () => void }[] = [
    ...(onOpenChat ? [{ key: 'chat', label: '# chat', hint: 'Open ›', onClick: onOpenChat }] : []),
    { key: 'events', label: '# events', hint: 'Open ›', onClick: () => onOpenActivity('Events') },
    ...(onOpenMap ? [{ key: 'map', label: '# map', hint: 'Open ›', onClick: onOpenMap }] : []),
    { key: 'album', label: '# album', hint: 'Open ›', onClick: () => onOpenActivity('Photos') },
    { key: 'expenses', label: '# expenses', hint: 'Open ›', onClick: () => onOpenActivity('Expenses') },
    { key: 'polls', label: '# polls', hint: 'Open ›', onClick: () => onOpenActivity('Polls') },
    ...(onOpenCalls ? [{ key: 'calls', label: '# group call', hint: 'Open ›', onClick: onOpenCalls }] : []),
  ];

  return (
    <div className={styles.wrap}>
      <div className={styles.container}>
        <div className={layout.statusLine}>
          <small className={layout.statusMeta}>
            {selectedGroup
              ? `${statusLabel(selectedGroup.status)} group · ${selectedGroup.memberCount} ${selectedGroup.memberCount === 1 ? 'member' : 'members'}`
              : 'Create a circle or accept an invitation to get started.'}
          </small>
          <div className={styles.row}>
            <button
              type="button"
              className={styles.secondaryBtn}
              disabled={loading}
              onClick={() => {
                void loadGroups();
                if (selectedGroup) void loadMembers(selectedGroup.groupId);
              }}
            >
              Refresh
            </button>
            <button type="button" className={styles.secondaryBtn} onClick={() => onOpenDialog('join')}>
              Join group
            </button>
            <button type="button" className={styles.primaryBtn} onClick={() => onOpenDialog('create')}>
              New group
            </button>
          </div>
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}

        <dialog
          ref={dialogRef}
          className={layout.dialog}
          aria-labelledby="group-dialog-title"
          onClose={() => {
            if (dialog) onDialogClose();
          }}
        >
          <div className={layout.dialogHeading}>
            <h2 id="group-dialog-title">{dialog === 'join' ? 'Join a group' : 'New group'}</h2>
            <button
              type="button"
              className={layout.dialogClose}
              aria-label="Close"
              onClick={onDialogClose}
            >
              <svg
                aria-hidden="true"
                width={18}
                height={18}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m6 6 12 12M6 18 18 6" />
              </svg>
            </button>
          </div>
          {error && <p className={styles.error} role="alert">{error}</p>}
          {dialog === 'create' ? (
            <section>
              <form className={styles.form} onSubmit={e => void handleCreate(e)}>
                <label className={styles.field}>
                  New group name
                  <input
                    className={styles.input}
                    value={groupName}
                    onChange={e => setGroupName(e.target.value)}
                    placeholder="Weekend trip"
                    maxLength={80}
                    required
                  />
                </label>
                <button type="submit" className={styles.primaryBtn} disabled={pending || !groupName.trim()}>
                  Create group
                </button>
              </form>
            </section>
          ) : dialog === 'join' ? (
            <section className={styles.form}>
              <label className={styles.field}>
                Invitation token
                <input
                  className={styles.input}
                  value={inviteTokenInput}
                  onChange={e => setInviteTokenInput(e.target.value)}
                  placeholder="Paste invite token"
                />
              </label>
              <div className={styles.row}>
                <button
                  type="button"
                  className={styles.greenBtn}
                  disabled={pending || !inviteTokenInput.trim()}
                  onClick={() => void handleRespondInvite(true)}
                >
                  Accept invite
                </button>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={pending || !inviteTokenInput.trim()}
                  onClick={() => void handleRespondInvite(false)}
                >
                  Decline
                </button>
              </div>
            </section>
          ) : null}
        </dialog>

        {!selectedGroup && (
          <section className={styles.card}>
            <div className={styles.rowBetween}>
              <h2 className={styles.cardTitle}>Your circles</h2>
            </div>
            {loading ? (
              <p className={styles.empty} role="status">Loading groups…</p>
            ) : (
              <p className={styles.empty}>You are not in any groups yet. Create one above or accept an invite.</p>
            )}
          </section>
        )}

        {selectedGroup && (
          <>
            <section className={layout.pinnedNotice}>
              <div>
                <h2>Plan your next meetup</h2>
                <p>Keep plans and memories together in {selectedGroup.name}.</p>
              </div>
              <button type="button" className={styles.primaryBtn} onClick={() => onOpenActivity('Events')}>
                Open events
              </button>
            </section>

            <section className={layout.overviewList} aria-label="Group sections">
              {overviewRows.map(item => (
                <button key={item.key} type="button" className={layout.overviewItem} onClick={item.onClick}>
                  <strong>{item.label}</strong>
                  <span>{item.hint}</span>
                </button>
              ))}
            </section>

            <section className={styles.card}>
              <div className={styles.rowBetween}>
                <div>
                  <h2 className={styles.cardTitle}>Members &amp; invitations</h2>
                  <p className={styles.subtitle}>
                    {selectedGroup.memberCount} {selectedGroup.memberCount === 1 ? 'member' : 'members'} · {roleLabel(selectedGroup.myRole)}
                  </p>
                  <details className={layout.memberDetails}>
                    <summary>Group ID</summary>
                    {selectedGroup.groupId}
                  </details>
                </div>
                {!isOwner && (
                  <button type="button" className={styles.dangerBtn} disabled={pending} onClick={() => void handleLeave()}>
                    Leave group
                  </button>
                )}
              </div>

              {canManage && (
                <div className={`${styles.split} ${layout.inviteForms}`}>
                  <div className={styles.form}>
                    <button type="button" className={styles.primaryBtn} disabled={pending} onClick={() => void handleCreateInviteLink()}>
                      Create invite link
                    </button>
                    {generatedToken && (
                      <div className={styles.tokenBox} role="status">{generatedToken}</div>
                    )}
                  </div>
                  <form className={styles.form} onSubmit={e => void handleContactInvite(e)}>
                    <div className={styles.row}>
                      <select
                        className={styles.select}
                        value={contactChannel}
                        onChange={e => setContactChannel(Number(e.target.value) as InviteChannel)}
                        aria-label="Invite channel"
                        style={{ maxWidth: 120 }}
                      >
                        <option value={InviteChannel.EMAIL}>Email</option>
                        <option value={InviteChannel.SMS}>SMS</option>
                      </select>
                      <input
                        className={styles.input}
                        value={contactDestination}
                        onChange={e => setContactDestination(e.target.value)}
                        placeholder={contactChannel === InviteChannel.EMAIL ? 'friend@example.com' : '+919876543210'}
                        aria-label={contactChannel === InviteChannel.EMAIL ? 'Invite email address' : 'Invite phone number'}
                        style={{ flex: 1 }}
                      />
                    </div>
                    <button type="submit" className={styles.secondaryBtn} disabled={pending || !contactDestination.trim()}>
                      Send contact invite
                    </button>
                  </form>
                </div>
              )}

              <ul className={styles.list}>
                {members.map(member => (
                  <li key={member.membershipId} className={styles.listItem}>
                    <div className={layout.member}>
                      <span className={layout.avatar} aria-hidden="true">
                        {initials(member.displayName)}
                      </span>
                      <div className={styles.meta}>
                        <strong>{member.displayName}</strong>
                        <details className={layout.memberDetails}>
                          <summary>Member ID</summary>
                          <span>{member.userId}</span>
                        </details>
                      </div>
                    </div>
                    <div className={styles.row}>
                      <span className={`${styles.badge} ${member.role === GroupRole.OWNER ? styles.badgeAccent : ''}`}>
                        {roleLabel(member.role)}
                      </span>
                      {isOwner && member.role !== GroupRole.OWNER && (
                        <>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={pending}
                            onClick={() =>
                              void handleRoleChange(
                                member.userId,
                                member.role === GroupRole.ADMIN ? GroupRole.MEMBER : GroupRole.ADMIN,
                              )
                            }
                          >
                            {member.role === GroupRole.ADMIN ? 'Demote' : 'Make admin'}
                          </button>
                          <button
                            type="button"
                            className={styles.secondaryBtn}
                            disabled={pending}
                            onClick={() => void handleTransfer(member.userId)}
                          >
                            Transfer owner
                          </button>
                        </>
                      )}
                      {canManage && member.role === GroupRole.MEMBER && (
                        <button
                          type="button"
                          className={styles.dangerBtn}
                          disabled={pending}
                          onClick={() => void handleRemove(member.userId)}
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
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

export function GroupsPanel({
  selectedGroupId,
  onSelectGroup,
}: {
  selectedGroupId: string;
  onSelectGroup: (groupId: string, groupName: string) => void;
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

  const selectedGroup = groups.find(g => g.groupId === selectedGroupId) ?? groups[0];

  const loadGroups = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await groupsClient.listMyGroups({ page: { limit: 50 } });
      setGroups(res.groups);
      if (!selectedGroupId && res.groups[0]) {
        onSelectGroup(res.groups[0].groupId, res.groups[0].name);
      }
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setLoading(false);
    }
  }, [onSelectGroup, selectedGroupId]);

  const loadMembers = useCallback(async (groupId: string) => {
    if (!groupId) {
      setMembers([]);
      return;
    }
    try {
      const res = await groupsClient.listMembers({ groupId, page: { limit: 50 } });
      setMembers(res.members);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (selectedGroup?.groupId) {
      void loadMembers(selectedGroup.groupId);
    }
  }, [selectedGroup?.groupId, loadMembers]);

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
      await loadGroups();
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
        await loadGroups();
      } else {
        await groupsClient.declineInvitation({ token: inviteTokenInput.trim() });
        setNotice('Invitation declined.');
      }
      setInviteTokenInput('');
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

  return (
    <div className={styles.wrap}>
      <div className={styles.container}>
        <div className={styles.headerRow}>
          <div>
            <h1 className={styles.title}>Groups</h1>
            <p className={styles.subtitle}>Create circles, manage members, and invite by link, email, or phone.</p>
          </div>
          <button type="button" className={styles.secondaryBtn} onClick={() => void loadGroups()} disabled={loading}>
            Refresh
          </button>
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}
        {notice && <p className={styles.notice} role="status">{notice}</p>}

        <div className={styles.split}>
          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Create a group</h2>
            <form className={styles.form} onSubmit={e => void handleCreate(e)}>
              <label className={styles.field}>
                Group name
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

          <section className={styles.card}>
            <h2 className={styles.cardTitle}>Join or decline an invitation</h2>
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
              <button type="button" className={styles.greenBtn} disabled={pending || !inviteTokenInput.trim()} onClick={() => void handleRespondInvite(true)}>
                Accept invite
              </button>
              <button type="button" className={styles.secondaryBtn} disabled={pending || !inviteTokenInput.trim()} onClick={() => void handleRespondInvite(false)}>
                Decline
              </button>
            </div>
          </section>
        </div>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>My groups</h2>
          {loading ? (
            <p className={styles.empty} role="status">Loading groups…</p>
          ) : groups.length === 0 ? (
            <p className={styles.empty}>You are not in any groups yet. Create one above or accept an invite.</p>
          ) : (
            <ul className={styles.list}>
              {groups.map(group => (
                <li
                  key={group.groupId}
                  className={`${styles.listItem} ${selectedGroup?.groupId === group.groupId ? styles.listItemActive : ''}`}
                >
                  <div className={styles.meta}>
                    <strong>{group.name}</strong>
                    <span>{group.memberCount} members • {roleLabel(group.myRole)}</span>
                  </div>
                  <div className={styles.row}>
                    <span className={`${styles.badge} ${group.status === GroupStatus.ACTIVE ? styles.badgeGreen : ''}`}>
                      {statusLabel(group.status)}
                    </span>
                    <button
                      type="button"
                      className={styles.secondaryBtn}
                      onClick={() => onSelectGroup(group.groupId, group.name)}
                    >
                      {selectedGroup?.groupId === group.groupId ? 'Selected' : 'Open hub'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {selectedGroup && (
          <section className={styles.card}>
            <div className={styles.rowBetween}>
              <div>
                <h2 className={styles.cardTitle}>{selectedGroup.name} — Members & Invites</h2>
                <p className={styles.subtitle}>Group ID: {selectedGroup.groupId}</p>
              </div>
              {!isOwner && (
                <button type="button" className={styles.dangerBtn} disabled={pending} onClick={() => void handleLeave()}>
                  Leave group
                </button>
              )}
            </div>

            {canManage && (
              <div className={styles.split}>
                <div className={styles.form}>
                  <button type="button" className={styles.primaryBtn} disabled={pending} onClick={() => void handleCreateInviteLink()}>
                    Generate invite link token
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
                  <div className={styles.meta}>
                    <strong>{member.displayName}</strong>
                    <span>{member.userId}</span>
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
        )}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, Text, TextInput, View } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import {
  GroupRole,
  GroupStatus,
  InviteChannel,
  type GroupMember,
  type GroupSummary,
} from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import { sharedStyles as styles } from '../mobile-styles';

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

export function GroupsScreen({
  accessToken,
  selectedGroupId,
  onSelectGroup,
}: {
  accessToken: string;
  selectedGroupId: string;
  onSelectGroup: (groupId: string, groupName: string) => void;
}) {
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [groupName, setGroupName] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [generatedToken, setGeneratedToken] = useState('');
  const [contactChannel, setContactChannel] = useState<InviteChannel>(InviteChannel.EMAIL);
  const [contactDestination, setContactDestination] = useState('');
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const authHeaders = { Authorization: `Bearer ${accessToken}` };
  const selectedGroup = groups.find(g => g.groupId === selectedGroupId) ?? groups[0];

  const loadGroups = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await groupsClient.listMyGroups({ page: { limit: 50 } }, { headers: { Authorization: `Bearer ${accessToken}` } });
      setGroups(res.groups);
      if (!selectedGroupId && res.groups[0]) {
        onSelectGroup(res.groups[0].groupId, res.groups[0].name);
      }
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setLoading(false);
    }
  }, [accessToken, onSelectGroup, selectedGroupId]);

  const loadMembers = useCallback(
    async (groupId: string) => {
      if (!groupId) {
        setMembers([]);
        return;
      }
      try {
        const res = await groupsClient.listMembers(
          { groupId, page: { limit: 50 } },
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        setMembers(res.members);
      } catch (reason) {
        setError(ConnectError.from(reason).rawMessage);
      }
    },
    [accessToken],
  );

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    if (selectedGroup?.groupId) {
      void loadMembers(selectedGroup.groupId);
    }
  }, [selectedGroup?.groupId, loadMembers]);

  async function handleCreate() {
    if (!groupName.trim() || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const name = groupName.trim();
      const res = await groupsClient.createGroup({ name }, { headers: authHeaders });
      setGroupName('');
      setNotice(`Group "${name}" created.`);
      onSelectGroup(res.groupId, name);
      await loadGroups();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleGenerateInvite() {
    if (!selectedGroup || pending) return;
    setPending(true);
    setError('');
    try {
      const res = await groupsClient.inviteMember(
        { groupId: selectedGroup.groupId, usageLimit: 10 },
        { headers: authHeaders },
      );
      setGeneratedToken(res.inviteToken);
      setNotice('Invite token created. Share it before closing this screen.');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleContactInvite() {
    if (!selectedGroup || !contactDestination.trim() || pending) return;
    setPending(true);
    setError('');
    try {
      const res = await groupsClient.inviteMemberByContact(
        {
          groupId: selectedGroup.groupId,
          channel: contactChannel,
          destination: contactDestination.trim(),
        },
        { headers: authHeaders },
      );
      setContactDestination('');
      setNotice(`Invite sent to ${res.maskedDestination}.`);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  async function handleRespondInvite(accept: boolean) {
    if (!inviteToken.trim() || pending) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      if (accept) {
        const res = await groupsClient.acceptInvitation({ token: inviteToken.trim() }, { headers: authHeaders });
        onSelectGroup(res.groupId, '');
        setNotice('Joined group.');
        await loadGroups();
      } else {
        await groupsClient.declineInvitation({ token: inviteToken.trim() }, { headers: authHeaders });
        setNotice('Invitation declined.');
      }
      setInviteToken('');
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
      await groupsClient.updateMemberRole(
        { groupId: selectedGroup.groupId, userId, role },
        { headers: authHeaders },
      );
      setNotice('Member role updated.');
      await loadMembers(selectedGroup.groupId);
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage);
    } finally {
      setPending(false);
    }
  }

  function confirmRemove(userId: string) {
    if (!selectedGroup || pending) return;
    Alert.alert('Remove member?', 'This member will lose access to the group.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setPending(true);
            setError('');
            try {
              await groupsClient.removeMember(
                { groupId: selectedGroup.groupId, userId },
                { headers: authHeaders },
              );
              setNotice('Member removed.');
              await loadMembers(selectedGroup.groupId);
            } catch (reason) {
              setError(ConnectError.from(reason).rawMessage);
            } finally {
              setPending(false);
            }
          })();
        },
      },
    ]);
  }

  function confirmTransfer(userId: string) {
    if (!selectedGroup || pending) return;
    Alert.alert('Transfer ownership?', 'This member will become the group owner.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Transfer',
        onPress: () => {
          void (async () => {
            setPending(true);
            setError('');
            try {
              await groupsClient.transferOwnership(
                { groupId: selectedGroup.groupId, newOwnerId: userId },
                { headers: authHeaders },
              );
              setNotice('Ownership transferred.');
              await loadGroups();
              await loadMembers(selectedGroup.groupId);
            } catch (reason) {
              setError(ConnectError.from(reason).rawMessage);
            } finally {
              setPending(false);
            }
          })();
        },
      },
    ]);
  }

  function confirmLeave() {
    if (!selectedGroup || pending) return;
    Alert.alert(`Leave "${selectedGroup.name}"?`, 'You will need a new invite to rejoin.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Leave',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setPending(true);
            setError('');
            try {
              await groupsClient.leaveGroup({ groupId: selectedGroup.groupId }, { headers: authHeaders });
              onSelectGroup('', '');
              setNotice('You left the group.');
              await loadGroups();
            } catch (reason) {
              setError(ConnectError.from(reason).rawMessage);
            } finally {
              setPending(false);
            }
          })();
        },
      },
    ]);
  }

  const canManage = selectedGroup?.myRole === GroupRole.OWNER || selectedGroup?.myRole === GroupRole.ADMIN;
  const isOwner = selectedGroup?.myRole === GroupRole.OWNER;

  return (
    <View style={styles.scroll}>
      <View style={styles.headerRow}>
        <View>
          <Text accessibilityRole="header" style={styles.title}>Groups</Text>
          <Text style={styles.subtitle}>Create circles and manage members.</Text>
        </View>
        <Pressable accessibilityRole="button" style={styles.secondaryButton} onPress={() => void loadGroups()}>
          <Text style={styles.secondaryButtonText}>Refresh</Text>
        </Pressable>
      </View>

      {error ? <View style={styles.errorBox}><Text accessibilityRole="alert" style={styles.errorText}>{error}</Text></View> : null}
      {notice ? <View style={styles.noticeBox}><Text accessibilityLiveRegion="polite" style={styles.noticeText}>{notice}</Text></View> : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Create a group</Text>
        <TextInput
          accessibilityLabel="Group name"
          style={styles.input}
          value={groupName}
          onChangeText={setGroupName}
          placeholder="Weekend trip"
          maxLength={80}
        />
        <Pressable
          accessibilityRole="button"
          disabled={pending || !groupName.trim()}
          onPress={() => void handleCreate()}
          style={[styles.button, (pending || !groupName.trim()) && styles.buttonDisabled]}
        >
          <Text style={styles.buttonText}>Create group</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Join or decline an invitation</Text>
        <TextInput
          accessibilityLabel="Invitation token"
          style={styles.input}
          value={inviteToken}
          onChangeText={setInviteToken}
          placeholder="Paste invite token"
          autoCapitalize="none"
        />
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            disabled={pending || !inviteToken.trim()}
            onPress={() => void handleRespondInvite(true)}
            style={[styles.button, { flex: 1 }, (pending || !inviteToken.trim()) && styles.buttonDisabled]}
          >
            <Text style={styles.buttonText}>Accept</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={pending || !inviteToken.trim()}
            onPress={() => void handleRespondInvite(false)}
            style={[styles.secondaryButton, { flex: 1 }]}
          >
            <Text style={styles.secondaryButtonText}>Decline</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>My groups</Text>
        {loading ? (
          <Text style={styles.empty}>Loading groups…</Text>
        ) : groups.length === 0 ? (
          <Text style={styles.empty}>No groups yet. Create one above or accept an invite.</Text>
        ) : (
          groups.map(group => {
            const active = selectedGroup?.groupId === group.groupId;
            return (
              <Pressable
                key={group.groupId}
                accessibilityRole="button"
                onPress={() => onSelectGroup(group.groupId, group.name)}
                style={[styles.listItem, active && styles.listItemActive]}
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.itemTitle}>{group.name}</Text>
                  <View style={[styles.badge, group.status === GroupStatus.ACTIVE && styles.badgeActive]}>
                    <Text style={[styles.badgeText, group.status === GroupStatus.ACTIVE && styles.badgeActiveText]}>
                      {statusLabel(group.status)}
                    </Text>
                  </View>
                </View>
                <Text style={styles.itemMeta}>
                  {group.memberCount} members · {roleLabel(group.myRole)}
                  {active ? ' · Selected' : ''}
                </Text>
              </Pressable>
            );
          })
        )}
      </View>

      {selectedGroup ? (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.cardTitle}>{selectedGroup.name} — Members</Text>
            {!isOwner ? (
              <Pressable accessibilityRole="button" style={styles.dangerButton} onPress={confirmLeave}>
                <Text style={styles.dangerButtonText}>Leave</Text>
              </Pressable>
            ) : null}
          </View>

          {canManage ? (
            <View style={{ gap: 8 }}>
              <Pressable accessibilityRole="button" style={styles.button} disabled={pending} onPress={() => void handleGenerateInvite()}>
                <Text style={styles.buttonText}>Generate invite link token</Text>
              </Pressable>
              {generatedToken ? (
                <View style={styles.tokenBox}>
                  <Text selectable style={styles.tokenText}>{generatedToken}</Text>
                </View>
              ) : null}
              <View style={styles.row}>
                <Pressable
                  accessibilityRole="button"
                  style={[styles.secondaryButton, contactChannel === InviteChannel.EMAIL && styles.listItemActive]}
                  onPress={() => setContactChannel(InviteChannel.EMAIL)}
                >
                  <Text style={styles.secondaryButtonText}>Email</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  style={[styles.secondaryButton, contactChannel === InviteChannel.SMS && styles.listItemActive]}
                  onPress={() => setContactChannel(InviteChannel.SMS)}
                >
                  <Text style={styles.secondaryButtonText}>SMS</Text>
                </Pressable>
              </View>
              <TextInput
                accessibilityLabel="Invite email or phone"
                style={styles.input}
                value={contactDestination}
                onChangeText={setContactDestination}
                autoCapitalize="none"
                placeholder={contactChannel === InviteChannel.EMAIL ? 'friend@example.com' : '+919876543210'}
              />
              <Pressable
                accessibilityRole="button"
                disabled={pending || !contactDestination.trim()}
                onPress={() => void handleContactInvite()}
                style={[styles.secondaryButton, (pending || !contactDestination.trim()) && styles.buttonDisabled]}
              >
                <Text style={styles.secondaryButtonText}>Send contact invite</Text>
              </Pressable>
            </View>
          ) : null}

          {members.map(member => (
            <View key={member.membershipId} style={styles.listItem}>
              <View style={styles.rowBetween}>
                <Text style={styles.itemTitle}>{member.displayName}</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{roleLabel(member.role)}</Text>
                </View>
              </View>
              <Text style={styles.itemMeta}>{member.userId}</Text>
              <View style={styles.row}>
                {isOwner && member.role !== GroupRole.OWNER ? (
                  <>
                    <Pressable
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                      onPress={() =>
                        void handleRoleChange(
                          member.userId,
                          member.role === GroupRole.ADMIN ? GroupRole.MEMBER : GroupRole.ADMIN,
                        )
                      }
                    >
                      <Text style={styles.secondaryButtonText}>
                        {member.role === GroupRole.ADMIN ? 'Demote' : 'Make admin'}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      style={styles.secondaryButton}
                      onPress={() => confirmTransfer(member.userId)}
                    >
                      <Text style={styles.secondaryButtonText}>Transfer owner</Text>
                    </Pressable>
                  </>
                ) : null}
                {canManage && member.role === GroupRole.MEMBER ? (
                  <Pressable
                    accessibilityRole="button"
                    style={styles.dangerButton}
                    onPress={() => confirmRemove(member.userId)}
                  >
                    <Text style={styles.dangerButtonText}>Remove</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

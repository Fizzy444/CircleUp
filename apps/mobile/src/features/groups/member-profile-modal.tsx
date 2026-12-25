import Feather from '@expo/vector-icons/Feather';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import { GroupRole, type FriendEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import { DiscordAvatar } from '../../components/discord-ui';
import { mobileColors } from '../mobile-styles';

export interface ProfileTarget {
  userId: string;
  displayName: string;
  role?: GroupRole;
  isMe?: boolean;
}

export interface SocialSnapshot {
  friends: FriendEntry[];
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

function roleText(role?: GroupRole): string {
  if (role === GroupRole.OWNER) return 'Owner';
  if (role === GroupRole.ADMIN) return 'Admin';
  if (role === GroupRole.MEMBER) return 'Member';
  return '';
}

export function MemberProfileModal({
  member,
  accessToken,
  social,
  onClose,
  onSocialChanged,
  onOpenDm,
}: {
  member?: ProfileTarget;
  accessToken: string;
  social: SocialSnapshot;
  onClose: () => void;
  onSocialChanged: () => void | Promise<void>;
  onOpenDm: (peerId: string, displayName: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  if (!member) return null;

  const headers = { Authorization: `Bearer ${accessToken}` };
  const friend = social.friends.find(f => f.userId === member.userId);
  const incomingReq = social.incoming.find(r => r.userId === member.userId);
  const outgoingReq = social.outgoing.find(r => r.userId === member.userId);
  const roleLabel = roleText(member.role);

  async function runAction(fn: () => Promise<string>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      const msg = await fn();
      setFeedback(msg);
      await onSocialChanged();
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Action failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => undefined} accessibilityViewIsModal>
          <View style={s.banner}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close profile"
              onPress={onClose}
              style={s.closeBtn}
            >
              <Feather name="x" size={18} color="#FFFFFF" />
            </Pressable>
          </View>

          <View style={s.body}>
            <View style={s.avatarWrap}>
              <DiscordAvatar
                name={member.displayName}
                size={76}
                online
                dotBorderColor={mobileColors.surface}
              />
            </View>

            <View style={s.nameRow}>
              <Text style={s.name} numberOfLines={1}>
                {member.displayName}
              </Text>
              {member.isMe ? (
                <View style={s.selfChip}>
                  <Text style={s.selfChipText}>YOU</Text>
                </View>
              ) : null}
              {roleLabel ? (
                <View
                  style={[
                    s.roleChip,
                    member.role === GroupRole.OWNER && s.ownerChip,
                  ]}
                >
                  <Text
                    style={[
                      s.roleChipText,
                      member.role === GroupRole.OWNER && { color: mobileColors.link },
                    ]}
                  >
                    {roleLabel}
                  </Text>
                </View>
              ) : null}
            </View>

            <View style={s.infoCard}>
              <Text style={s.infoLabel}>USER ID</Text>
              <Text selectable style={s.infoValue}>
                {member.userId}
              </Text>
            </View>

            {error ? (
              <View style={s.errorBox}>
                <Text accessibilityRole="alert" style={s.errorText}>
                  {error}
                </Text>
              </View>
            ) : null}
            {feedback ? (
              <View style={s.noticeBox}>
                <Text style={s.noticeText}>{feedback}</Text>
              </View>
            ) : null}

            {member.isMe ? (
              <View style={s.selfNote}>
                <Feather name="check-circle" size={16} color={mobileColors.live} />
                <Text style={s.selfNoteText}>This is your profile.</Text>
              </View>
            ) : friend ? (
              <View style={s.actions}>
                <Pressable
                  accessibilityRole="button"
                  style={[s.primaryBtn, { flex: 1 }]}
                  onPress={() => {
                    onClose();
                    onOpenDm(member.userId, member.displayName);
                  }}
                >
                  <Feather name="message-circle" size={17} color="#FFFFFF" />
                  <Text style={s.primaryBtnText}>Send Message</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={[s.secondaryBtn, busy && { opacity: 0.5 }]}
                  onPress={() =>
                    void runAction(async () => {
                      await groupsClient.cancelFriendRequest(
                        { requestId: friend.friendshipId },
                        { headers },
                      );
                      return 'Removed from friends.';
                    })
                  }
                >
                  <Feather name="user-minus" size={16} color={mobileColors.danger} />
                </Pressable>
              </View>
            ) : incomingReq ? (
              <View style={s.actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={[s.acceptBtn, { flex: 1 }, busy && { opacity: 0.5 }]}
                  onPress={() =>
                    void runAction(async () => {
                      await groupsClient.respondFriendRequest(
                        { requestId: incomingReq.friendshipId, accept: true },
                        { headers },
                      );
                      return 'Friend request accepted! You can now DM.';
                    })
                  }
                >
                  <Feather name="check" size={17} color="#FFFFFF" />
                  <Text style={s.primaryBtnText}>Accept Request</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={[s.secondaryBtn, busy && { opacity: 0.5 }]}
                  onPress={() =>
                    void runAction(async () => {
                      await groupsClient.respondFriendRequest(
                        { requestId: incomingReq.friendshipId, accept: false },
                        { headers },
                      );
                      return 'Friend request declined.';
                    })
                  }
                >
                  <Feather name="x" size={16} color={mobileColors.body} />
                </Pressable>
              </View>
            ) : outgoingReq ? (
              <View style={s.actions}>
                <View style={[s.pendingPill, { flex: 1 }]}>
                  <Feather name="clock" size={16} color={mobileColors.secondary} />
                  <Text style={s.pendingText}>Friend request sent</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  style={[s.secondaryBtn, busy && { opacity: 0.5 }]}
                  onPress={() =>
                    void runAction(async () => {
                      await groupsClient.cancelFriendRequest(
                        { requestId: outgoingReq.friendshipId },
                        { headers },
                      );
                      return 'Friend request cancelled.';
                    })
                  }
                >
                  <Text style={s.secondaryBtnText}>Cancel</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={[s.primaryBtn, busy && { opacity: 0.5 }]}
                onPress={() =>
                  void runAction(async () => {
                    const res = await groupsClient.sendFriendRequest(
                      { userId: member.userId },
                      { headers },
                    );
                    return res.status === 'accepted'
                      ? 'You are now friends! Open DMs from Discover.'
                      : 'Friend request sent!';
                  })
                }
              >
                <Feather name="user-plus" size={17} color="#FFFFFF" />
                <Text style={s.primaryBtnText}>
                  {busy ? 'Sending…' : 'Send Friend Request'}
                </Text>
              </Pressable>
            )}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.66)',
  },
  sheet: {
    backgroundColor: mobileColors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
    borderTopWidth: 1,
    borderColor: mobileColors.divider,
  },
  banner: {
    height: 78,
    backgroundColor: mobileColors.primary,
    alignItems: 'flex-end',
    padding: 12,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(0, 0, 0, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 18,
    paddingBottom: 28,
    gap: 12,
  },
  avatarWrap: {
    marginTop: -40,
    alignSelf: 'flex-start',
    padding: 4,
    borderRadius: 42,
    backgroundColor: mobileColors.surface,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  name: { color: mobileColors.ink, fontSize: 22, fontWeight: '700' },
  selfChip: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: mobileColors.primary,
  },
  selfChipText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  roleChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: mobileColors.selected,
  },
  ownerChip: { backgroundColor: 'rgba(88, 101, 242, 0.25)' },
  roleChipText: { color: mobileColors.body, fontSize: 11, fontWeight: '700' },
  infoCard: {
    backgroundColor: mobileColors.dock,
    borderRadius: 12,
    padding: 12,
    gap: 4,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  infoLabel: {
    color: mobileColors.secondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  infoValue: {
    color: mobileColors.body,
    fontSize: 12,
    fontFamily: 'monospace',
  },
  errorBox: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: mobileColors.dangerSurface,
    borderWidth: 1,
    borderColor: 'rgba(218, 55, 60, 0.5)',
  },
  errorText: { color: mobileColors.danger, fontSize: 13 },
  noticeBox: {
    padding: 10,
    borderRadius: 8,
    backgroundColor: 'rgba(35, 165, 90, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(35, 165, 90, 0.45)',
  },
  noticeText: { color: '#5FD18B', fontSize: 13, fontWeight: '600' },
  selfNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  selfNoteText: { color: mobileColors.secondary, fontSize: 14 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  primaryBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: mobileColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  acceptBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: mobileColors.live,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondaryBtn: {
    minHeight: 48,
    minWidth: 48,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: mobileColors.input,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: { color: mobileColors.body, fontSize: 13, fontWeight: '600' },
  pendingPill: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: mobileColors.dock,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pendingText: { color: mobileColors.secondary, fontSize: 14, fontWeight: '600' },
});

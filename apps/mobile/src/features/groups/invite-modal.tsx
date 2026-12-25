import Feather from '@expo/vector-icons/Feather';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ConnectError } from '@connectrpc/connect';
import type { FriendEntry } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import { DiscordAvatar } from '../../components/discord-ui';
import { mobileColors } from '../mobile-styles';

export function InviteModal({
  visible,
  groupId,
  groupName,
  accessToken,
  friends,
  onClose,
  onDmSent,
}: {
  visible: boolean;
  groupId: string;
  groupName: string;
  accessToken: string;
  friends: FriendEntry[];
  onClose: () => void;
  onDmSent?: () => void;
}) {
  const [token, setToken] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [sentIds, setSentIds] = useState<Record<string, boolean>>({});
  const [sendingId, setSendingId] = useState<string>();
  const [copiedNotice, setCopiedNotice] = useState('');

  useEffect(() => {
    if (!visible || !groupId) return;
    setToken('');
    setError('');
    setSentIds({});
    setCopiedNotice('');
    setLoading(true);
    let cancelled = false;
    groupsClient
      .inviteMember(
        { groupId, usageLimit: 10 },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      )
      .then(res => {
        if (!cancelled) setToken(res.inviteToken);
      })
      .catch(reason => {
        if (!cancelled) {
          setError(
            ConnectError.from(reason).rawMessage ||
              'Only group owners and admins can create invite links.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, groupId, accessToken]);

  const inviteText = token
    ? `Join "${groupName}" on CircleUp!\nInvite token: ${token}`
    : '';

  async function shareInvite() {
    if (!token) return;
    setCopiedNotice('');
    try {
      await Share.share({
        message: inviteText,
        title: `Invite to ${groupName}`,
      });
      setCopiedNotice('Opened share sheet — copy or send it to anyone.');
    } catch {
      setError('Unable to share invite link.');
    }
  }

  async function regenerate() {
    if (!groupId || loading) return;
    setLoading(true);
    setError('');
    setSentIds({});
    try {
      const res = await groupsClient.inviteMember(
        { groupId, usageLimit: 10 },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setToken(res.inviteToken);
    } catch (reason) {
      setError(
        ConnectError.from(reason).rawMessage || 'Unable to generate invite link.',
      );
    } finally {
      setLoading(false);
    }
  }

  async function sendToFriend(friend: FriendEntry) {
    if (!token || sendingId || sentIds[friend.userId]) return;
    setSendingId(friend.userId);
    setError('');
    try {
      await groupsClient.sendDirectMessage(
        {
          peerId: friend.userId,
          messageId: randomUUID(),
          body: inviteText,
        },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setSentIds(prev => ({ ...prev, [friend.userId]: true }));
      onDmSent?.();
    } catch (reason) {
      setError(
        ConnectError.from(reason).rawMessage ||
          `Could not send invite to ${friend.displayName}.`,
      );
    } finally {
      setSendingId(undefined);
    }
  }

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose}>
        <Pressable style={s.sheet} onPress={() => undefined} accessibilityViewIsModal>
          <View style={s.handle} />
          <View style={s.header}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.title} numberOfLines={1}>
                Invite to {groupName}
              </Text>
              <Text style={s.subtitle}>
                Send an invite in DMs or share the link with others.
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close invite sheet"
              onPress={onClose}
              style={s.closeBtn}
            >
              <Feather name="x" size={20} color={mobileColors.body} />
            </Pressable>
          </View>

          {error ? (
            <View style={s.errorBox}>
              <Text accessibilityRole="alert" style={s.errorText}>
                {error}
              </Text>
            </View>
          ) : null}

          <View style={s.linkCard}>
            <View style={s.linkHeader}>
              <Text style={s.sectionLabel}>INVITE TOKEN</Text>
              <Pressable
                accessibilityRole="button"
                disabled={loading}
                onPress={() => void regenerate()}
                style={s.regenBtn}
              >
                <Feather name="refresh-cw" size={13} color={mobileColors.link} />
                <Text style={s.regenText}>New token</Text>
              </Pressable>
            </View>
            {loading ? (
              <View style={s.loadingRow}>
                <ActivityIndicator size="small" color={mobileColors.primary} />
                <Text style={s.subtitle}>Creating invite link…</Text>
              </View>
            ) : token ? (
              <>
                <View style={s.tokenBox}>
                  <Text selectable style={s.tokenText}>
                    {token}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void shareInvite()}
                  style={({ pressed }) => [s.shareBtn, pressed && { opacity: 0.85 }]}
                >
                  <Feather name="share-2" size={16} color="#FFFFFF" />
                  <Text style={s.shareBtnText}>Copy / Share Invite Link</Text>
                </Pressable>
                {copiedNotice ? (
                  <Text style={s.successText}>{copiedNotice}</Text>
                ) : null}
              </>
            ) : (
              <Text style={s.subtitle}>No invite link available.</Text>
            )}
          </View>

          <Text style={s.sectionLabel}>SEND TO A FRIEND IN DMs</Text>
          <ScrollView style={s.friendList} showsVerticalScrollIndicator={false}>
            {!friends.length ? (
              <View style={s.emptyFriends}>
                <Feather name="users" size={20} color={mobileColors.secondary} />
                <Text style={s.subtitle}>
                  No friends added yet. Use Copy / Share above to invite others!
                </Text>
              </View>
            ) : (
              friends.map(friend => {
                const isSent = Boolean(sentIds[friend.userId]);
                const isSending = sendingId === friend.userId;
                return (
                  <View key={friend.friendshipId} style={s.friendRow}>
                    <DiscordAvatar
                      name={friend.displayName}
                      size={36}
                      online
                      dotBorderColor={mobileColors.surface}
                    />
                    <Text style={s.friendName} numberOfLines={1}>
                      {friend.displayName}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      disabled={!token || isSent || Boolean(sendingId)}
                      onPress={() => void sendToFriend(friend)}
                      style={[
                        s.sendPill,
                        isSent && s.sentPill,
                        (!token || (Boolean(sendingId) && !isSending)) && { opacity: 0.45 },
                      ]}
                    >
                      <Text style={[s.sendPillText, isSent && { color: mobileColors.live }]}>
                        {isSent ? 'Sent' : isSending ? 'Sending…' : 'Invite'}
                      </Text>
                    </Pressable>
                  </View>
                );
              })
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
  },
  sheet: {
    maxHeight: '82%',
    backgroundColor: mobileColors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 12,
    borderTopWidth: 1,
    borderColor: mobileColors.divider,
  },
  handle: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: mobileColors.inputBorder,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: { color: mobileColors.ink, fontSize: 19, fontWeight: '700' },
  subtitle: { color: mobileColors.secondary, fontSize: 13 },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: mobileColors.dock,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    padding: 10,
    borderRadius: 10,
    backgroundColor: mobileColors.dangerSurface,
    borderWidth: 1,
    borderColor: 'rgba(218, 55, 60, 0.5)',
  },
  errorText: { color: mobileColors.danger, fontSize: 13 },
  linkCard: {
    backgroundColor: mobileColors.dock,
    borderRadius: 14,
    padding: 12,
    gap: 10,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  linkHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionLabel: {
    color: mobileColors.secondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  regenBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  regenText: { color: mobileColors.link, fontSize: 12, fontWeight: '600' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  tokenBox: {
    backgroundColor: mobileColors.rail,
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  tokenText: { color: mobileColors.ink, fontSize: 12, fontFamily: 'monospace' },
  shareBtn: {
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: mobileColors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shareBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  successText: { color: '#5FD18B', fontSize: 12, fontWeight: '600' },
  friendList: { maxHeight: 220 },
  emptyFriends: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 12,
    backgroundColor: mobileColors.dock,
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderColor: mobileColors.divider,
  },
  friendName: { flex: 1, color: mobileColors.ink, fontSize: 15, fontWeight: '600' },
  sendPill: {
    minHeight: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    backgroundColor: mobileColors.live,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sentPill: {
    backgroundColor: mobileColors.liveSurface,
    borderWidth: 1,
    borderColor: mobileColors.live,
  },
  sendPillText: { color: mobileColors.rail, fontSize: 13, fontWeight: '700' },
});

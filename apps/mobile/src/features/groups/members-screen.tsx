import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { ConnectError } from '@connectrpc/connect';
import { GroupRole, type GroupMember } from '@circleup/generated/web/groups/v1/groups_pb';
import { groupsClient } from '../auth/grpc';
import { DiscordAvatar } from '../../components/discord-ui';
import { mobileColors, sharedStyles } from '../mobile-styles';
import type { ProfileTarget } from './member-profile-modal';

export function MembersScreen({
  accessToken,
  groupId,
  currentUserId,
  onSelectMember,
}: {
  accessToken: string;
  groupId: string;
  currentUserId?: string;
  onSelectMember: (member: ProfileTarget) => void;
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
      const res = await groupsClient.listMembers(
        { groupId, page: { limit: 100 } },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setMembers(res.members);
      setError('');
    } catch (reason) {
      setError(ConnectError.from(reason).rawMessage || 'Unable to load members.');
    } finally {
      setLoading(false);
    }
  }, [accessToken, groupId]);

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
      <View style={s.section}>
        <Text style={s.sectionTitle}>
          {title} — {list.length}
        </Text>
        <View style={s.sectionCard}>
          {list.map((m, idx) => {
            const isMe = Boolean(currentUserId && m.userId === currentUserId);
            return (
              <Pressable
                key={m.membershipId}
                accessibilityRole="button"
                accessibilityLabel={`View ${m.displayName}'s profile`}
                onPress={() =>
                  onSelectMember({
                    userId: m.userId,
                    displayName: m.displayName || 'CircleUp user',
                    role: m.role,
                    isMe,
                  })
                }
                style={({ pressed }) => [
                  s.row,
                  idx < list.length - 1 && s.rowBorder,
                  pressed && s.rowPressed,
                ]}
              >
                <DiscordAvatar
                  name={m.displayName}
                  size={40}
                  online
                  dotBorderColor={mobileColors.surface}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={s.nameLine}>
                    <Text style={s.name} numberOfLines={1}>
                      {m.displayName || 'CircleUp user'}
                    </Text>
                    {isMe ? (
                      <View style={s.youChip}>
                        <Text style={s.youText}>YOU</Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={s.meta} numberOfLines={1}>
                    Tap to view profile
                  </Text>
                </View>
                <Feather name="chevron-right" size={18} color={mobileColors.secondary} />
              </Pressable>
            );
          })}
        </View>
      </View>
    );
  }

  return (
    <View style={sharedStyles.scroll}>
      <View style={s.searchPill}>
        <Feather name="search" size={16} color={mobileColors.secondary} />
        <TextInput
          accessibilityLabel="Search members"
          placeholder="Search members…"
          placeholderTextColor={mobileColors.secondary}
          style={s.searchInput}
          value={query}
          onChangeText={setQuery}
        />
        {query ? (
          <Pressable accessibilityRole="button" onPress={() => setQuery('')}>
            <Feather name="x" size={16} color={mobileColors.secondary} />
          </Pressable>
        ) : null}
      </View>

      {error ? (
        <View style={sharedStyles.errorBox}>
          <Text accessibilityRole="alert" style={sharedStyles.errorText}>
            {error}
          </Text>
        </View>
      ) : null}

      {loading ? (
        <View style={s.center}>
          <ActivityIndicator color={mobileColors.primary} />
          <Text style={s.meta}>Loading members…</Text>
        </View>
      ) : !filtered.length ? (
        <View style={s.center}>
          <Text style={s.meta}>
            {query ? 'No members match your search.' : 'No members in this group yet.'}
          </Text>
        </View>
      ) : (
        <>
          {renderSection('OWNER', owners)}
          {renderSection('ADMINS', admins)}
          {renderSection('MEMBERS', regulars)}
        </>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: mobileColors.rail,
    borderRadius: 20,
    paddingHorizontal: 14,
    minHeight: 42,
  },
  searchInput: {
    flex: 1,
    color: mobileColors.ink,
    fontSize: 14,
    paddingVertical: 6,
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 8,
  },
  section: { gap: 6 },
  sectionTitle: {
    color: mobileColors.secondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginHorizontal: 6,
  },
  sectionCard: {
    backgroundColor: mobileColors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rowBorder: {
    borderBottomWidth: 1,
    borderColor: mobileColors.divider,
  },
  rowPressed: { backgroundColor: mobileColors.hover },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: mobileColors.ink, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  youChip: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    backgroundColor: mobileColors.primary,
  },
  youText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  meta: { color: mobileColors.secondary, fontSize: 12 },
});

import Feather from '@expo/vector-icons/Feather';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Keyboard,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import {
  CUSTOM_SWATCHES,
  loadGroupCustomization,
  loadProfileCustomization,
  saveGroupCustomization,
  type GroupCustomization,
  type ProfileCustomization,
} from './customization-store';
import { ConnectError } from '@connectrpc/connect';
import { CircleChat } from './groups/circle-chat';
import { GroupsScreen } from './groups/groups-screen';
import { GroupActivity } from './groups/activity';
import { MembersScreen } from './groups/members-screen';
import {
  MemberProfileModal,
  type ProfileTarget,
  type SocialSnapshot,
} from './groups/member-profile-modal';
import { InviteModal } from './groups/invite-modal';
import { CreateJoinGroupModal } from './groups/create-join-modal';
import { DirectChat } from './social/direct-chat';
import { LocationScreen } from './location/location-screen';
import { CallsScreen, type MobileIncomingCall } from './calls/calls-screen';
import { IncomingCallModal } from './calls/incoming-call-modal';
import { NotificationsScreen, type MobileTab } from './notifications/notifications-screen';
import { GuardianScreen } from './guardian/guardian-screen';
import { AccountDetails } from './users/account-details';
import { useEffectiveConfig } from './rules/config-polling';
import { groupsClient, identityClient, notificationsClient } from './auth/grpc';
import { mobileColors, sharedStyles } from './mobile-styles';
import { DiscordAvatar, DiscordIconButton } from '../components/discord-ui';
import type { GroupSummary } from '@circleup/generated/web/groups/v1/groups_pb';
import type { ActivitySection } from '@circleup/circles';

type NavTab = MobileTab | 'chat' | 'members' | 'dm';

interface NavEntry {
  icon: keyof typeof Feather.glyphMap;
  id: NavTab;
  label: string;
  section?: ActivitySection;
  needsGroup?: boolean;
}

const CHANNEL_ENTRIES: NavEntry[] = [
  { id: 'chat', icon: 'hash', label: 'Chat', needsGroup: true },
];

const TOOL_ENTRIES: NavEntry[] = [
  { id: 'groups', icon: 'grid', label: 'Overview' },
  { id: 'members', icon: 'users', label: 'Members', needsGroup: true },
  { id: 'activity', icon: 'calendar', label: 'Events', section: 'Events', needsGroup: true },
  { id: 'location', icon: 'map-pin', label: 'Map', needsGroup: true },
  { id: 'activity', icon: 'image', label: 'Album', section: 'Photos', needsGroup: true },
  { id: 'activity', icon: 'credit-card', label: 'Expenses', section: 'Expenses', needsGroup: true },
  { id: 'activity', icon: 'bar-chart-2', label: 'Polls', section: 'Polls', needsGroup: true },
];

const VOICE_ENTRIES: NavEntry[] = [
  { id: 'calls', icon: 'volume-2', label: 'Group call', needsGroup: true },
];

const PERSONAL_ENTRIES: NavEntry[] = [
  { id: 'notifications', icon: 'bell', label: 'Notifications' },
  { id: 'guardian', icon: 'shield', label: 'Guardian' },
  { id: 'account', icon: 'user', label: 'Profile settings' },
];

const ALL_ENTRIES: NavEntry[] = [
  ...CHANNEL_ENTRIES,
  ...TOOL_ENTRIES,
  ...VOICE_ENTRIES,
  ...PERSONAL_ENTRIES,
];

function shortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export interface PreloadedWorkspaceData {
  userId: string;
  userName: string;
  groups: GroupSummary[];
  social: SocialSnapshot;
  unreadCount: number;
}

export function WorkspaceHub({
  accessToken,
  pending,
  initialData,
  onSignOut,
}: {
  accessToken: string;
  pending: boolean;
  initialData?: PreloadedWorkspaceData;
  onSignOut: () => void;
}) {
  const [tab, setTab] = useState<NavTab>('groups');
  const [selectedGroupId, setSelectedGroupId] = useState(
    () => initialData?.groups[0]?.groupId ?? '',
  );
  const [selectedGroupName, setSelectedGroupName] = useState(
    () => initialData?.groups[0]?.name ?? '',
  );
  const [groups, setGroups] = useState<GroupSummary[]>(() => initialData?.groups ?? []);
  const [activitySection, setActivitySection] = useState<ActivitySection>('Events');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [menuScope, setMenuScope] = useState<'home' | 'group'>('home');
  const [search, setSearch] = useState('');
  const [unreadCount, setUnreadCount] = useState(() => initialData?.unreadCount ?? 0);
  const [userName, setUserName] = useState(() => initialData?.userName || 'You');
  const [currentUserId, setCurrentUserId] = useState(() => initialData?.userId ?? '');
  const [incomingCall, setIncomingCall] = useState<MobileIncomingCall>();
  const [autoJoinCallId, setAutoJoinCallId] = useState<string>();
  const [callActive, setCallActive] = useState(false);
  const [callSplit, setCallSplit] = useState(false);

  // Social / friends / DMs state
  const [social, setSocial] = useState<SocialSnapshot>(
    () =>
      initialData?.social ?? {
        friends: [],
        incoming: [],
        outgoing: [],
      },
  );
  const [activeDm, setActiveDm] = useState<{ peerId: string; peerName: string }>();
  const [profileTarget, setProfileTarget] = useState<ProfileTarget>();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createJoinOpen, setCreateJoinOpen] = useState(false);
  const [groupIconOpen, setGroupIconOpen] = useState(false);
  const [profileCustom, setProfileCustom] = useState<ProfileCustomization>({});
  const [groupCustomMap, setGroupCustomMap] = useState<Record<string, GroupCustomization>>({});
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const [friendEmail, setFriendEmail] = useState('');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendNotice, setFriendNotice] = useState('');
  const [friendError, setFriendError] = useState('');

  const { width } = useWindowDimensions();
  const wide = width > 768;

  // Slide progress: 0 = content layer visible (menu closed), 1 = channel browser / discover revealed
  const slideAnim = useRef(new Animated.Value(wide ? 0 : 1)).current;
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;
  const menuScopeRef = useRef(menuScope);
  menuScopeRef.current = menuScope;

  const setDrawer = useCallback(
    (open: boolean) => {
      if (wide) return;
      if (open) Keyboard.dismiss();
      setDrawerOpen(open);
      Animated.timing(slideAnim, {
        toValue: open ? 1 : 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    },
    [slideAnim, wide],
  );

  useEffect(() => {
    if (wide) {
      setDrawerOpen(false);
      slideAnim.setValue(0);
    }
  }, [wide, slideAnim]);

  useEffect(() => {
    if (wide || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (inviteOpen) {
        setInviteOpen(false);
        return true;
      }
      if (createJoinOpen) {
        setCreateJoinOpen(false);
        return true;
      }
      if (profileTarget) {
        setProfileTarget(undefined);
        return true;
      }
      if (!drawerOpenRef.current) {
        setDrawer(true);
        return true;
      }
      if (menuScopeRef.current === 'group') {
        setMenuScope('home');
        return true;
      }
      // Already on Discover: let Android handle back (exit/minimize) instead of looping back to the previous tab.
      return false;
    });
    return () => sub.remove();
  }, [wide, inviteOpen, createJoinOpen, profileTarget, setDrawer]);

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) => {
          if (wide) return false;
          const horiz = Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.8;
          if (!horiz) return false;
          return drawerOpenRef.current ? gesture.dx < -10 : gesture.x0 < 36 && gesture.dx > 10;
        },
        onPanResponderRelease: (_event, gesture) => {
          if (wide) return;
          if (drawerOpenRef.current && gesture.dx < -44) setDrawer(false);
          else if (!drawerOpenRef.current && gesture.dx > 44) setDrawer(true);
        },
      }),
    [wide, setDrawer],
  );

  const config = useEffectiveConfig(accessToken);
  const locationEnabled = config.isFeatureEnabled('location', true);
  const callsEnabled = config.isFeatureEnabled('calls', true);
  const maxSharingSeconds = config.getInt('location.maxSharingSeconds', 86_400);
  const maxCallParticipants = config.getInt('calls.maxParticipants', 8);
  const maxCallDurationSeconds = config.getInt('calls.maxDurationSeconds', 3600);

  const selectGroup = useCallback((groupId: string, groupName: string) => {
    setSelectedGroupId(groupId);
    setSelectedGroupName(groupName);
  }, []);

  const refreshGroups = useCallback(
    async (selectId?: string, selectName?: string) => {
      try {
        const res = await groupsClient.listMyGroups(
          { page: { limit: 50 } },
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );
        setGroups(res.groups);
        if (selectId) {
          const found = res.groups.find(g => g.groupId === selectId);
          setSelectedGroupId(selectId);
          setSelectedGroupName(found?.name || selectName || '');
          setMenuScope('group');
        }
      } catch {
        // Ignore transient offline error.
      }
    },
    [accessToken],
  );

  const loadSocial = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await groupsClient.listSocialOverview(
          {},
          { headers: { Authorization: `Bearer ${accessToken}` }, signal },
        );
        if (!signal?.aborted) {
          setSocial({
            friends: [...res.friends],
            incoming: [...res.incoming],
            outgoing: [...res.outgoing],
          });
        }
      } catch {
        // Ignore transient offline/migration errors in background refresh.
      }
    },
    [accessToken],
  );

  useEffect(() => {
    const controller = new AbortController();
    notificationsClient
      .getUnreadCount(
        {},
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal },
      )
      .then(res => setUnreadCount(res.unreadCount))
      .catch(() => undefined);
    identityClient
      .getMe({}, { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal })
      .then(me => {
        if (me.userId) setCurrentUserId(me.userId);
        if (me.displayName?.trim()) setUserName(me.displayName.trim());
      })
      .catch(() => undefined);
    void loadSocial(controller.signal);
    const timer = setInterval(() => void loadSocial(controller.signal), 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [accessToken, loadSocial]);

  const openDm = useCallback(
    (peerId: string, peerName: string) => {
      setActiveDm({ peerId, peerName });
      setTab('dm');
      setDrawer(false);
    },
    [setDrawer],
  );

  async function submitFriendByEmail() {
    const email = friendEmail.trim();
    if (!email || friendBusy) return;
    setFriendBusy(true);
    setFriendError('');
    setFriendNotice('');
    try {
      const res = await groupsClient.sendFriendRequest(
        { email },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      setFriendEmail('');
      setFriendNotice(
        res.status === 'accepted'
          ? `${res.displayName || 'User'} added to Direct Messages!`
          : `Friend request sent to ${res.displayName || email}.`,
      );
      await loadSocial();
    } catch (reason) {
      setFriendError(ConnectError.from(reason).rawMessage || 'Unable to send friend request.');
    } finally {
      setFriendBusy(false);
    }
  }

  async function respondIncoming(requestId: string, accept: boolean) {
    if (friendBusy) return;
    setFriendBusy(true);
    setFriendError('');
    try {
      await groupsClient.respondFriendRequest(
        { requestId, accept },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      await loadSocial();
    } catch (reason) {
      setFriendError(ConnectError.from(reason).rawMessage || 'Action failed.');
    } finally {
      setFriendBusy(false);
    }
  }

  async function cancelOutgoing(requestId: string) {
    if (friendBusy) return;
    setFriendBusy(true);
    setFriendError('');
    try {
      await groupsClient.cancelFriendRequest(
        { requestId },
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      await loadSocial();
    } catch (reason) {
      setFriendError(ConnectError.from(reason).rawMessage || 'Action failed.');
    } finally {
      setFriendBusy(false);
    }
  }

  const current = ALL_ENTRIES.find(
    item => item.id === tab && (!item.section || item.section === activitySection),
  );
  useEffect(() => {
    if (!currentUserId) return;
    void loadProfileCustomization(currentUserId).then(setProfileCustom);
  }, [currentUserId]);

  useEffect(() => {
    if (!groups.length) return;
    let active = true;
    void Promise.all(
      groups.map(async g => [g.groupId, await loadGroupCustomization(g.groupId)] as const),
    ).then(entries => {
      if (!active) return;
      const map: Record<string, GroupCustomization> = {};
      for (const [id, data] of entries) map[id] = data;
      setGroupCustomMap(map);
    });
    return () => {
      active = false;
    };
  }, [groups]);

  async function pickGroupIcon() {
    if (!selectedGroupId) return;
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.85,
    });
    if (picked.canceled || !picked.assets[0]) return;
    const next: GroupCustomization = {
      ...(groupCustomMap[selectedGroupId] ?? {}),
      iconUri: picked.assets[0].uri,
    };
    setGroupCustomMap(prev => ({ ...prev, [selectedGroupId]: next }));
    await saveGroupCustomization(selectedGroupId, next);
  }

  async function setGroupIconColor(hex: string) {
    if (!selectedGroupId) return;
    const next: GroupCustomization = {
      ...(groupCustomMap[selectedGroupId] ?? {}),
      iconColor: hex,
    };
    setGroupCustomMap(prev => ({ ...prev, [selectedGroupId]: next }));
    await saveGroupCustomization(selectedGroupId, next);
  }

  async function clearGroupIcon() {
    if (!selectedGroupId) return;
    const next: GroupCustomization = {
      ...(groupCustomMap[selectedGroupId] ?? {}),
      iconUri: undefined,
    };
    setGroupCustomMap(prev => ({ ...prev, [selectedGroupId]: next }));
    await saveGroupCustomization(selectedGroupId, next);
  }

  const showingHome = menuScope === 'home' || !selectedGroupId;
  const query = search.trim().toLowerCase();
  const homeBadge = social.incoming.length + unreadCount;

  const navigateTo = useCallback(
    (entry: NavEntry) => {
      if (entry.section) setActivitySection(entry.section);
      setTab(entry.id);
      setDrawer(false);
    },
    [setDrawer],
  );

  const filteredGroups = groups.filter(
    g => !query || g.name.toLowerCase().includes(query),
  );
  const filteredFriends = social.friends.filter(
    f =>
      !query ||
      f.displayName.toLowerCase().includes(query) ||
      f.lastMessage.toLowerCase().includes(query),
  );

  function renderChannelRow(item: NavEntry) {
    const active = tab === item.id && (!item.section || item.section === activitySection);
    const disabled = Boolean(item.needsGroup && !selectedGroupId);
    const iconColor =
      item.id === 'calls' && active
        ? mobileColors.live
        : active
          ? mobileColors.text
          : mobileColors.secondary;
    return (
      <Pressable
        key={`${item.id}:${item.label}`}
        accessibilityRole="tab"
        accessibilityState={{ selected: active, disabled }}
        disabled={disabled}
        onPress={() => navigateTo(item)}
        style={({ pressed }) => [
          hubStyles.channelRow,
          active && hubStyles.channelRowActive,
          pressed && !disabled && !active && hubStyles.channelRowPressed,
          disabled && { opacity: 0.42 },
        ]}
      >
        <Feather name={item.icon} size={19} color={iconColor} accessible={false} />
        <Text
          numberOfLines={1}
          style={[hubStyles.channelLabel, active && hubStyles.channelLabelActive]}
        >
          {item.label}
        </Text>
      </Pressable>
    );
  }

  const channelBrowser = (
    <View style={[hubStyles.browser, wide && hubStyles.sidebar]}>
      <View style={hubStyles.browserBody}>
        {/* Far-left Discord Server Rail (#1E1F22) */}
        <View style={hubStyles.rail}>
          <View style={hubStyles.railRow}>
            {showingHome ? <View style={hubStyles.activePill} /> : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Discover and direct messages"
              accessibilityState={{ selected: showingHome }}
              onPress={() => setMenuScope('home')}
              style={hubStyles.railTap}
            >
              <View style={[hubStyles.homeIcon, showingHome && hubStyles.homeIconActive]}>
                <Feather
                  name="compass"
                  size={22}
                  color={mobileColors.text}
                  accessible={false}
                />
                {homeBadge > 0 ? (
                  <View style={hubStyles.railBadge}>
                    <Text style={hubStyles.railBadgeText}>
                      {homeBadge > 9 ? '9+' : homeBadge}
                    </Text>
                  </View>
                ) : null}
              </View>
            </Pressable>
          </View>

          <View style={hubStyles.railDivider} />

          <ScrollView
            style={hubStyles.railScroll}
            contentContainerStyle={hubStyles.railList}
            showsVerticalScrollIndicator={false}
          >
            {groups.map(g => {
              const selected = !showingHome && g.groupId === selectedGroupId;
              return (
                <View key={g.groupId} style={hubStyles.railRow}>
                  {selected ? <View style={hubStyles.activePill} /> : null}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={g.name}
                    accessibilityState={{ selected }}
                    onPress={() => {
                      selectGroup(g.groupId, g.name);
                      setMenuScope('group');
                    }}
                    style={hubStyles.railTap}
                  >
                    <DiscordAvatar
                      name={g.name}
                      size={44}
                      selected={selected}
                      imageUri={groupCustomMap[g.groupId]?.iconUri}
                      color={
                        groupCustomMap[g.groupId]?.iconColor ||
                        (selected ? mobileColors.primary : mobileColors.selected)
                      }
                    />
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Create or join a group"
            onPress={() => setCreateJoinOpen(true)}
            style={({ pressed }) => [hubStyles.addCircleBtn, pressed && { opacity: 0.75 }]}
          >
            <Feather name="plus" size={22} color={mobileColors.live} accessible={false} />
          </Pressable>
        </View>

        {/* Rounded Channel / Discover Panel (#2B2D31) */}
        <View style={hubStyles.channelPanel}>
          <View style={hubStyles.panelHeader}>
            <Text numberOfLines={1} style={hubStyles.panelTitle}>
              {showingHome ? 'Discover' : selectedGroupName || 'Circle'}
            </Text>
            {!showingHome && selectedGroupId ? (
              <DiscordIconButton
                name="image"
                label="Set group icon"
                size={18}
                onPress={() => setGroupIconOpen(true)}
              />
            ) : null}
            {!showingHome && selectedGroupId ? (
              <DiscordIconButton
                name="plus"
                label="Invite people to this group"
                size={19}
                color={mobileColors.live}
                onPress={() => setInviteOpen(true)}
              />
            ) : null}
            {!wide ? (
              <DiscordIconButton
                name="arrow-right"
                label={`Return to ${tab === 'dm' && activeDm ? activeDm.peerName : current?.label ?? 'workspace'}`}
                onPress={() => setDrawer(false)}
              />
            ) : null}
          </View>

          {/* Discord search pill + Add Friend button in Discover */}
          <View style={hubStyles.searchWrap}>
            <View style={hubStyles.searchPill}>
              <Feather name="search" size={15} color={mobileColors.secondary} accessible={false} />
              <TextInput
                accessibilityLabel={showingHome ? 'Search DMs and circles' : 'Search channels'}
                placeholder={showingHome ? 'Search DMs & circles…' : 'Search channels…'}
                placeholderTextColor={mobileColors.secondary}
                style={hubStyles.searchInput}
                value={search}
                onChangeText={setSearch}
              />
              {search ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                  onPress={() => setSearch('')}
                >
                  <Feather name="x" size={15} color={mobileColors.secondary} />
                </Pressable>
              ) : null}
            </View>
            {showingHome ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Add friend"
                accessibilityState={{ expanded: addFriendOpen }}
                onPress={() => {
                  setAddFriendOpen(v => !v);
                  setFriendError('');
                  setFriendNotice('');
                }}
                style={[hubStyles.addFriendIconBtn, addFriendOpen && hubStyles.addFriendIconBtnActive]}
              >
                <Feather name="user-plus" size={17} color={mobileColors.text} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView
            style={hubStyles.channelScroll}
            contentContainerStyle={hubStyles.channelContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {showingHome ? (
              <>
                {addFriendOpen ? (
                  <View style={hubStyles.addFriendCard}>
                    <Text style={hubStyles.addFriendTitle}>Add Friend</Text>
                    <Text style={hubStyles.circleRowMeta}>
                      Send a friend request by registered email.
                    </Text>
                    <TextInput
                      accessibilityLabel="Friend email"
                      placeholder="friend@example.com"
                      placeholderTextColor={mobileColors.secondary}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={hubStyles.addFriendInput}
                      value={friendEmail}
                      onChangeText={setFriendEmail}
                    />
                    {friendError ? (
                      <Text style={hubStyles.friendError}>{friendError}</Text>
                    ) : null}
                    {friendNotice ? (
                      <Text style={hubStyles.friendSuccess}>{friendNotice}</Text>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      disabled={friendBusy || !friendEmail.trim()}
                      onPress={() => void submitFriendByEmail()}
                      style={[
                        hubStyles.addFriendSubmit,
                        (friendBusy || !friendEmail.trim()) && { opacity: 0.45 },
                      ]}
                    >
                      <Text style={hubStyles.emptyCreateText}>
                        {friendBusy ? 'Sending…' : 'Send Friend Request'}
                      </Text>
                    </Pressable>
                  </View>
                ) : null}

                {social.incoming.length > 0 || social.outgoing.length > 0 ? (
                  <>
                    <Text style={hubStyles.sectionTitle}>
                      FRIEND REQUESTS · {social.incoming.length + social.outgoing.length}
                    </Text>
                    {social.incoming.map(req => (
                      <View key={req.friendshipId} style={hubStyles.requestRow}>
                        <DiscordAvatar name={req.displayName} size={34} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={hubStyles.circleRowName}>
                            {req.displayName}
                          </Text>
                          <Text numberOfLines={1} style={hubStyles.circleRowMeta}>
                            Incoming request
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Accept ${req.displayName}`}
                          disabled={friendBusy}
                          onPress={() => void respondIncoming(req.friendshipId, true)}
                          style={hubStyles.acceptBtn}
                        >
                          <Feather name="check" size={15} color={mobileColors.rail} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Decline ${req.displayName}`}
                          disabled={friendBusy}
                          onPress={() => void respondIncoming(req.friendshipId, false)}
                          style={hubStyles.declineBtn}
                        >
                          <Feather name="x" size={15} color={mobileColors.body} />
                        </Pressable>
                      </View>
                    ))}
                    {social.outgoing.map(req => (
                      <View key={req.friendshipId} style={hubStyles.requestRow}>
                        <DiscordAvatar name={req.displayName} size={34} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={hubStyles.circleRowName}>
                            {req.displayName}
                          </Text>
                          <Text numberOfLines={1} style={hubStyles.circleRowMeta}>
                            Pending · Sent
                          </Text>
                        </View>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Cancel request to ${req.displayName}`}
                          disabled={friendBusy}
                          onPress={() => void cancelOutgoing(req.friendshipId)}
                          style={hubStyles.declineBtn}
                        >
                          <Feather name="x" size={15} color={mobileColors.body} />
                        </Pressable>
                      </View>
                    ))}
                  </>
                ) : null}

                <Text style={hubStyles.sectionTitle}>
                  DIRECT MESSAGES · {filteredFriends.length}
                </Text>
                {filteredFriends.map(f => {
                  const selected = tab === 'dm' && activeDm?.peerId === f.userId;
                  const preview = f.lastMessage
                    ? (f.lastSenderId === currentUserId ? 'You: ' : '') + f.lastMessage
                    : 'Tap to start a private chat';
                  return (
                    <Pressable
                      key={f.friendshipId}
                      accessibilityRole="button"
                      accessibilityLabel={`Direct message ${f.displayName}`}
                      accessibilityState={{ selected }}
                      onPress={() => openDm(f.userId, f.displayName)}
                      style={({ pressed }) => [
                        hubStyles.circleRow,
                        selected && hubStyles.channelRowActive,
                        pressed && !selected && hubStyles.channelRowPressed,
                      ]}
                    >
                      <DiscordAvatar
                        name={f.displayName}
                        size={36}
                        selected={selected}
                        online
                        dotBorderColor={mobileColors.surface}
                      />
                      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
                        <View style={hubStyles.dmTopLine}>
                          <Text numberOfLines={1} style={hubStyles.circleRowName}>
                            {f.displayName}
                          </Text>
                          {f.lastMessageAt ? (
                            <Text style={hubStyles.dmTime}>{shortTime(f.lastMessageAt)}</Text>
                          ) : null}
                        </View>
                        <Text numberOfLines={1} style={hubStyles.circleRowMeta}>
                          {preview}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
                {!filteredFriends.length ? (
                  <Text style={hubStyles.emptyDms}>
                    {query
                      ? 'No matching friends.'
                      : 'No direct messages yet. Add a friend to start chatting.'}
                  </Text>
                ) : null}
              </>
            ) : (
              <>
                <Text style={hubStyles.sectionTitle}>CHANNEL</Text>
                {CHANNEL_ENTRIES.filter(
                  e => !query || e.label.toLowerCase().includes(query),
                ).map(renderChannelRow)}

                <Text style={hubStyles.sectionTitle}>CIRCLE TOOLS</Text>
                {TOOL_ENTRIES.filter(
                  e => !query || e.label.toLowerCase().includes(query),
                ).map(renderChannelRow)}

                <Text style={hubStyles.sectionTitle}>VOICE</Text>
                {VOICE_ENTRIES.filter(
                  e => !query || e.label.toLowerCase().includes(query),
                ).map(renderChannelRow)}
              </>
            )}
          </ScrollView>
        </View>
      </View>

      {/* Floating Discord User Dock */}
      <View style={hubStyles.userDock}>
        <DiscordAvatar
          name={userName}
          size={36}
          imageUri={profileCustom.avatarUri}
          color={profileCustom.avatarColor}
          online
          dotBorderColor={mobileColors.surface}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={hubStyles.userName}>
            {userName}
          </Text>
          <Text numberOfLines={1} style={hubStyles.userStatus}>
            {profileCustom.statusText?.trim() || 'Online'}
          </Text>
        </View>
        <DiscordIconButton
          name="bell"
          label="Notifications"
          size={18}
          badgeCount={unreadCount}
          backgroundColor={mobileColors.dock}
          onPress={() => {
            setTab('notifications');
            setDrawer(false);
          }}
        />
        <DiscordIconButton
          name="shield"
          label="Guardian"
          size={18}
          onPress={() => {
            setTab('guardian');
            setDrawer(false);
          }}
        />
        <DiscordIconButton
          name="settings"
          label="Profile settings"
          size={18}
          onPress={() => {
            setTab('account');
            setDrawer(false);
          }}
        />
      </View>
    </View>
  );

  const contentTranslateX = wide
    ? 0
    : slideAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, width],
      });

  const headerTitle =
    tab === 'dm' && activeDm ? activeDm.peerName : current?.label ?? 'CircleUp';
  const headerIcon: keyof typeof Feather.glyphMap =
    tab === 'dm' ? 'at-sign' : current?.icon ?? 'grid';

  const contentLayer = (
    <Animated.View
      style={[
        hubStyles.contentLayer,
        !wide && {
          transform: [{ translateX: contentTranslateX }],
        },
      ]}
      pointerEvents={!wide && drawerOpen ? 'none' : 'auto'}
    >
      {/* Clean top header bar (no call or settings redirects) */}
      <View style={hubStyles.header}>
        {!wide ? (
          <DiscordIconButton
            name="menu"
            label="Open navigation"
            onPress={() => setDrawer(true)}
            badgeCount={homeBadge}
          />
        ) : null}
        <View style={hubStyles.headerIconWrap}>
          <Feather name={headerIcon} size={20} color={mobileColors.secondary} accessible={false} />
        </View>
        <Pressable
          disabled={!(tab === 'dm' && activeDm)}
          accessibilityRole={tab === 'dm' && activeDm ? 'button' : undefined}
          accessibilityLabel={tab === 'dm' && activeDm ? `Inspect ${activeDm.peerName}'s profile` : undefined}
          style={{ flex: 1, minWidth: 0 }}
          onPress={() => {
            if (tab === 'dm' && activeDm) {
              setProfileTarget({ userId: activeDm.peerId, displayName: activeDm.peerName, isMe: false });
            }
          }}
        >
          <Text numberOfLines={1} style={hubStyles.headerTitle}>
            {headerTitle}
          </Text>
          {tab === 'dm' ? (
            <Text numberOfLines={1} style={hubStyles.headerSubtitle}>
              Direct Message · Tap to view profile
            </Text>
          ) : selectedGroupName && !['notifications', 'guardian', 'account'].includes(tab) ? (
            <Text numberOfLines={1} style={hubStyles.headerSubtitle}>
              {selectedGroupName}
            </Text>
          ) : null}
        </Pressable>
        {tab === 'dm' && activeDm ? (
          <DiscordIconButton
            name="user"
            label={`View ${activeDm.peerName}'s profile`}
            onPress={() =>
              setProfileTarget({ userId: activeDm.peerId, displayName: activeDm.peerName, isMe: false })
            }
          />
        ) : null}
      </View>

      {tab === 'dm' && activeDm ? (
        <DirectChat
          key={activeDm.peerId}
          peerId={activeDm.peerId}
          peerName={activeDm.peerName}
          accessToken={accessToken}
          onMessageSent={() => void loadSocial()}
          onPressProfile={target => setProfileTarget(target)}
        />
      ) : tab === 'chat' ? (
        <CircleChat
          key={selectedGroupId}
          groupId={selectedGroupId}
          token={accessToken}
          onPressProfile={target => setProfileTarget(target)}
        />
      ) : tab === 'calls' ? (
        <View style={{ flex: 1 }}>
          <View style={callActive && callSplit ? { height: 196 } : { flex: 1 }}>
            <CallsScreen
              accessToken={accessToken}
              groupId={selectedGroupId}
              groupName={selectedGroupName}
              currentUserId={currentUserId}
              featureEnabled={callsEnabled}
              maxParticipantsLimit={maxCallParticipants}
              maxDurationSecondsLimit={maxCallDurationSeconds}
              split={callSplit}
              onSplitChange={setCallSplit}
              onActiveChange={setCallActive}
              onIncomingCall={setIncomingCall}
              autoJoinCallId={autoJoinCallId}
              onAutoJoinConsumed={() => setAutoJoinCallId(undefined)}
            />
          </View>
          {callActive && callSplit ? (
            <View style={{ flex: 1, borderTopWidth: 1, borderColor: mobileColors.divider }}>
              <CircleChat
                key={`call-chat-${selectedGroupId}`}
                groupId={selectedGroupId}
                token={accessToken}
                onPressProfile={target => setProfileTarget(target)}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <ScrollView
          key={tab + activitySection + (tab === 'groups' ? '' : selectedGroupId)}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={hubStyles.content}
          showsVerticalScrollIndicator={false}
        >
          {tab === 'groups' ? (
            <GroupsScreen
              accessToken={accessToken}
              selectedGroupId={selectedGroupId}
              onSelectGroup={selectGroup}
              onGroupsChange={setGroups}
              onOpenActivity={section => {
                setActivitySection(section);
                setTab('activity');
              }}
            />
          ) : tab === 'members' ? (
            <MembersScreen
              accessToken={accessToken}
              groupId={selectedGroupId}
              currentUserId={currentUserId}
              onSelectMember={target => setProfileTarget(target)}
            />
          ) : tab === 'activity' ? (
            <GroupActivity token={accessToken} groupId={selectedGroupId} section={activitySection} />
          ) : tab === 'location' ? (
            <LocationScreen
              accessToken={accessToken}
              groupId={selectedGroupId}
              groupName={selectedGroupName}
              featureEnabled={locationEnabled}
              maxSharingSeconds={maxSharingSeconds}
            />
          ) : tab === 'notifications' ? (
            <NotificationsScreen
              accessToken={accessToken}
              onUnreadCountChange={setUnreadCount}
              onNavigate={(next, groupId, section) => {
                if (groupId) {
                  selectGroup(groupId, groups.find(g => g.groupId === groupId)?.name ?? '');
                }
                if (section) setActivitySection(section);
                setTab(next);
              }}
            />
          ) : tab === 'guardian' ? (
            <GuardianScreen accessToken={accessToken} />
          ) : (
            <View style={sharedStyles.scroll}>
              <AccountDetails
                accessToken={accessToken}
                onProfileChange={(nextName, nextCustom) => {
                  if (nextName) setUserName(nextName);
                  setProfileCustom(nextCustom);
                }}
              />
              <Pressable
                accessibilityRole="button"
                disabled={pending}
                onPress={onSignOut}
                style={({ pressed }) => [
                  hubStyles.signOutBtn,
                  pending && sharedStyles.buttonDisabled,
                  pressed && !pending && { opacity: 0.85 },
                ]}
              >
                <Feather name="log-out" size={17} color="#FFFFFF" />
                <Text style={hubStyles.signOutText}>
                  {pending ? 'Please wait…' : 'Sign out'}
                </Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
      )}
    </Animated.View>
  );

  return (
    <View style={[hubStyles.root, wide && hubStyles.rootWide]} {...swipe.panHandlers}>
      <IncomingCallModal
        call={incomingCall}
        onAccept={call => {
          setSelectedGroupId(call.groupId);
          if (call.groupName) setSelectedGroupName(call.groupName);
          setAutoJoinCallId(call.callId);
          setIncomingCall(undefined);
          setTab('calls');
        }}
        onDecline={() => setIncomingCall(undefined)}
      />

      <MemberProfileModal
        member={profileTarget}
        accessToken={accessToken}
        social={social}
        onClose={() => setProfileTarget(undefined)}
        onSocialChanged={loadSocial}
        onOpenDm={openDm}
      />

      <InviteModal
        visible={inviteOpen}
        groupId={selectedGroupId}
        groupName={selectedGroupName || 'Group'}
        accessToken={accessToken}
        friends={social.friends}
        onClose={() => setInviteOpen(false)}
        onDmSent={() => void loadSocial()}
      />

      <CreateJoinGroupModal
        visible={createJoinOpen}
        accessToken={accessToken}
        onClose={() => setCreateJoinOpen(false)}
        onSuccess={(groupId, groupName) => refreshGroups(groupId, groupName)}
      />

      <Modal
        visible={groupIconOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setGroupIconOpen(false)}
      >
        <Pressable
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.65)' }}
          onPress={() => setGroupIconOpen(false)}
        >
          <Pressable
            onPress={() => undefined}
            style={{
              backgroundColor: mobileColors.surface,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              padding: 18,
              gap: 14,
              borderTopWidth: 1,
              borderColor: mobileColors.divider,
            }}
          >
            <View style={{ alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: mobileColors.inputBorder }} />
            <Text style={{ color: mobileColors.ink, fontSize: 18, fontWeight: '700' }}>
              Group Server Icon
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <DiscordAvatar
                name={selectedGroupName || 'G'}
                size={60}
                squircle
                imageUri={groupCustomMap[selectedGroupId]?.iconUri}
                color={groupCustomMap[selectedGroupId]?.iconColor || mobileColors.primary}
              />
              <View style={{ flex: 1, gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void pickGroupIcon()}
                  style={{
                    minHeight: 42,
                    borderRadius: 10,
                    backgroundColor: mobileColors.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                    {groupCustomMap[selectedGroupId]?.iconUri ? 'Change icon' : 'Upload icon'}
                  </Text>
                </Pressable>
                {groupCustomMap[selectedGroupId]?.iconUri ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void clearGroupIcon()}
                    style={{
                      minHeight: 36,
                      borderRadius: 10,
                      backgroundColor: mobileColors.dangerSurface,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ color: mobileColors.danger, fontWeight: '600', fontSize: 13 }}>
                      Remove image
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>
            <Text style={{ color: mobileColors.secondary, fontSize: 11, fontWeight: '700', letterSpacing: 0.7 }}>
              ICON COLOR
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {CUSTOM_SWATCHES.map(hex => {
                const selected =
                  (groupCustomMap[selectedGroupId]?.iconColor || '').toLowerCase() === hex.toLowerCase();
                return (
                  <Pressable
                    key={hex}
                    accessibilityRole="button"
                    onPress={() => void setGroupIconColor(hex)}
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      backgroundColor: hex,
                      borderWidth: 2,
                      borderColor: selected ? '#FFFFFF' : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {selected ? <Feather name="check" size={14} color="#FFFFFF" /> : null}
                  </Pressable>
                );
              })}
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {wide ? (
        <>
          {channelBrowser}
          <View style={hubStyles.wideContent}>{contentLayer}</View>
        </>
      ) : (
        <View style={hubStyles.mobileStack}>
          {channelBrowser}
          {contentLayer}
        </View>
      )}
    </View>
  );
}

const hubStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: mobileColors.rail },
  rootWide: { flexDirection: 'row' },
  mobileStack: { flex: 1, position: 'relative', overflow: 'hidden' },
  wideContent: { flex: 1, minWidth: 0, backgroundColor: mobileColors.canvas },

  browser: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: mobileColors.rail,
  },
  sidebar: {
    position: 'relative',
    width: 312,
    borderRightWidth: 1,
    borderColor: mobileColors.divider,
  },
  browserBody: { flex: 1, flexDirection: 'row' },

  rail: {
    width: 66,
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 8,
    backgroundColor: mobileColors.rail,
  },
  railRow: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  activePill: {
    position: 'absolute',
    left: 0,
    width: 4,
    height: 28,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
    backgroundColor: mobileColors.text,
  },
  railTap: {
    width: 50,
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
  },
  homeIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: mobileColors.selected,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  homeIconActive: {
    backgroundColor: mobileColors.primary,
    borderRadius: 15,
  },
  railBadge: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: mobileColors.dangerSolid,
    borderWidth: 2,
    borderColor: mobileColors.rail,
    alignItems: 'center',
    justifyContent: 'center',
  },
  railBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  railDivider: {
    width: 32,
    height: 2,
    borderRadius: 1,
    backgroundColor: mobileColors.divider,
    marginVertical: 8,
  },
  railScroll: { flex: 1, width: '100%' },
  railList: { gap: 8, paddingBottom: 8, alignItems: 'center' },
  addCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: mobileColors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },

  channelPanel: {
    flex: 1,
    minWidth: 0,
    backgroundColor: mobileColors.surface,
    borderTopLeftRadius: 20,
    borderBottomLeftRadius: 20,
    marginTop: 2,
    overflow: 'hidden',
  },
  panelHeader: {
    minHeight: 56,
    paddingLeft: 16,
    paddingRight: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: 1,
    borderColor: mobileColors.divider,
  },
  panelTitle: {
    flex: 1,
    color: mobileColors.text,
    fontSize: 19,
    fontWeight: '700',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  searchPill: {
    flex: 1,
    minHeight: 38,
    borderRadius: 19,
    backgroundColor: mobileColors.rail,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    color: mobileColors.text,
    fontSize: 14,
    paddingVertical: 6,
  },
  addFriendIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: mobileColors.rail,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addFriendIconBtnActive: {
    backgroundColor: mobileColors.primary,
  },
  addFriendCard: {
    marginHorizontal: 4,
    marginTop: 6,
    padding: 12,
    borderRadius: 12,
    backgroundColor: mobileColors.dock,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    gap: 8,
  },
  addFriendTitle: { color: mobileColors.text, fontSize: 15, fontWeight: '700' },
  addFriendInput: {
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: mobileColors.input,
    borderWidth: 1,
    borderColor: mobileColors.divider,
    paddingHorizontal: 12,
    color: mobileColors.text,
    fontSize: 14,
  },
  addFriendSubmit: {
    minHeight: 38,
    borderRadius: 10,
    backgroundColor: mobileColors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendError: { color: mobileColors.danger, fontSize: 12 },
  friendSuccess: { color: '#5FD18B', fontSize: 12, fontWeight: '600' },
  requestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: mobileColors.dock,
    marginBottom: 4,
  },
  acceptBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: mobileColors.live,
    alignItems: 'center',
    justifyContent: 'center',
  },
  declineBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: mobileColors.selected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dmTopLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  dmTime: { color: mobileColors.secondary, fontSize: 11 },
  emptyDms: {
    color: mobileColors.secondary,
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },

  channelScroll: { flex: 1 },
  channelContent: { padding: 10, paddingBottom: 18 },
  sectionTitle: {
    color: mobileColors.secondary,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginTop: 12,
    marginBottom: 5,
    marginHorizontal: 8,
  },
  channelRow: {
    minHeight: 42,
    borderRadius: 10,
    paddingHorizontal: 10,
    marginBottom: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  channelRowActive: { backgroundColor: mobileColors.selected },
  channelRowPressed: { backgroundColor: mobileColors.hover },
  channelLabel: {
    flex: 1,
    color: mobileColors.body,
    fontSize: 15,
    fontWeight: '500',
  },
  channelLabelActive: { color: mobileColors.text, fontWeight: '600' },
  circleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    marginBottom: 2,
  },
  circleRowName: { color: mobileColors.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  circleRowMeta: { color: mobileColors.secondary, fontSize: 12 },
  emptyCircles: { paddingHorizontal: 12, paddingVertical: 20, alignItems: 'center', gap: 10 },
  emptyCreateBtn: {
    minHeight: 38,
    borderRadius: 19,
    backgroundColor: mobileColors.primary,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  emptyCreateText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },

  userDock: {
    marginHorizontal: 10,
    marginVertical: 8,
    borderRadius: 15,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: mobileColors.surface,
    borderWidth: 1,
    borderColor: mobileColors.divider,
  },
  userName: { color: mobileColors.text, fontSize: 14, fontWeight: '700' },
  userStatus: { color: mobileColors.secondary, fontSize: 12 },

  contentLayer: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: mobileColors.canvas,
    borderLeftWidth: 1,
    borderColor: mobileColors.divider,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    minHeight: 56,
    backgroundColor: mobileColors.canvas,
    borderBottomWidth: 1,
    borderColor: mobileColors.divider,
  },
  headerIconWrap: {
    width: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { color: mobileColors.text, fontSize: 18, fontWeight: '700' },
  headerSubtitle: { color: mobileColors.secondary, fontSize: 12 },
  content: { flexGrow: 1, padding: 14, gap: 12 },
  signOutBtn: {
    minHeight: 48,
    borderRadius: 10,
    backgroundColor: mobileColors.dangerSolid,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 8,
  },
  signOutText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});

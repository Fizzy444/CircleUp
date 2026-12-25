import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Keyboard,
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
import { CircleChat } from './groups/circle-chat';
import { GroupsScreen } from './groups/groups-screen';
import { GroupActivity } from './groups/activity';
import { LocationScreen } from './location/location-screen';
import { CallsScreen, type MobileIncomingCall } from './calls/calls-screen';
import { IncomingCallModal } from './calls/incoming-call-modal';
import { NotificationsScreen, type MobileTab } from './notifications/notifications-screen';
import { GuardianScreen } from './guardian/guardian-screen';
import { AccountDetails } from './users/account-details';
import { useEffectiveConfig } from './rules/config-polling';
import { identityClient, notificationsClient } from './auth/grpc';
import { mobileColors, sharedStyles } from './mobile-styles';
import { DiscordAvatar, DiscordIconButton } from '../components/discord-ui';
import type { GroupSummary } from '@circleup/generated/web/groups/v1/groups_pb';
import type { ActivitySection } from '@circleup/circles';

type NavTab = MobileTab | 'chat';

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

export function WorkspaceHub({
  accessToken,
  pending,
  onSignOut,
}: {
  accessToken: string;
  pending: boolean;
  onSignOut: () => void;
}) {
  const [tab, setTab] = useState<NavTab>('groups');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedGroupName, setSelectedGroupName] = useState('');
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [activitySection, setActivitySection] = useState<ActivitySection>('Events');
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [menuScope, setMenuScope] = useState<'home' | 'group'>('home');
  const [search, setSearch] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [userName, setUserName] = useState('You');
  const [incomingCall, setIncomingCall] = useState<MobileIncomingCall>();
  const [autoJoinCallId, setAutoJoinCallId] = useState<string>();

  const { width } = useWindowDimensions();
  const wide = width > 768;

  // Slide progress: 0 = content layer visible (menu closed), 1 = channel browser / discover revealed
  const slideAnim = useRef(new Animated.Value(wide ? 0 : 1)).current;
  const drawerOpenRef = useRef(drawerOpen);
  drawerOpenRef.current = drawerOpen;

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
      if (drawerOpenRef.current) {
        setDrawer(false);
        return true;
      }
      if (tab !== 'groups') {
        setDrawer(true);
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [wide, tab, setDrawer]);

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
    if (groupId) setMenuScope('group');
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    notificationsClient
      .getUnreadCount(
        {},
        { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal },
      )
      .then(res => setUnreadCount(res.unreadCount))
      .catch(() => {
        // Ignore initial badge fetch failures when notifications service is offline.
      });
    identityClient
      .getMe({}, { headers: { Authorization: `Bearer ${accessToken}` }, signal: controller.signal })
      .then(me => {
        if (me.displayName?.trim()) setUserName(me.displayName.trim());
      })
      .catch(() => {
        // Keep fallback name when offline.
      });
    return () => controller.abort();
  }, [accessToken]);

  const current = ALL_ENTRIES.find(
    item => item.id === tab && (!item.section || item.section === activitySection),
  );
  const showingHome = menuScope === 'home' || !selectedGroupId;
  const query = search.trim().toLowerCase();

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
        {item.id === 'notifications' && unreadCount > 0 ? (
          <View style={hubStyles.channelBadge}>
            <Text style={hubStyles.channelBadgeText}>
              {unreadCount > 99 ? '99+' : unreadCount}
            </Text>
          </View>
        ) : null}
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
              accessibilityLabel="Home and direct channels"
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
                {unreadCount > 0 ? (
                  <View style={hubStyles.railBadge}>
                    <Text style={hubStyles.railBadgeText}>
                      {unreadCount > 9 ? '9+' : unreadCount}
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
                      color={selected ? mobileColors.primary : mobileColors.selected}
                    />
                  </Pressable>
                </View>
              );
            })}
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Manage or create groups"
            onPress={() => {
              setTab('groups');
              setDrawer(false);
            }}
            style={({ pressed }) => [hubStyles.addCircleBtn, pressed && { opacity: 0.75 }]}
          >
            <Feather name="plus" size={22} color={mobileColors.live} accessible={false} />
          </Pressable>
        </View>

        {/* Rounded Channel / Home Panel (#2B2D31) */}
        <View style={hubStyles.channelPanel}>
          <View style={hubStyles.panelHeader}>
            <Text numberOfLines={1} style={hubStyles.panelTitle}>
              {showingHome ? 'Discover' : selectedGroupName || 'Circle'}
            </Text>
            {!wide ? (
              <DiscordIconButton
                name="arrow-right"
                label={`Return to ${current?.label ?? 'workspace'}`}
                onPress={() => setDrawer(false)}
              />
            ) : null}
          </View>

          {/* Discord search pill */}
          <View style={hubStyles.searchWrap}>
            <View style={hubStyles.searchPill}>
              <Feather name="search" size={15} color={mobileColors.secondary} accessible={false} />
              <TextInput
                accessibilityLabel="Search circles"
                placeholder={showingHome ? 'Find a circle…' : 'Search channels…'}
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
          </View>

          <ScrollView
            style={hubStyles.channelScroll}
            contentContainerStyle={hubStyles.channelContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {showingHome ? (
              <>
                <Text style={hubStyles.sectionTitle}>
                  YOUR CIRCLES · {filteredGroups.length}
                </Text>
                {filteredGroups.map(g => {
                  const selected = g.groupId === selectedGroupId;
                  return (
                    <Pressable
                      key={g.groupId}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${g.name}`}
                      onPress={() => {
                        selectGroup(g.groupId, g.name);
                        setMenuScope('group');
                      }}
                      style={({ pressed }) => [
                        hubStyles.circleRow,
                        selected && hubStyles.channelRowActive,
                        pressed && !selected && hubStyles.channelRowPressed,
                      ]}
                    >
                      <DiscordAvatar name={g.name} size={36} selected={selected} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={hubStyles.circleRowName}>
                          {g.name}
                        </Text>
                        <Text numberOfLines={1} style={hubStyles.circleRowMeta}>
                          {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                        </Text>
                      </View>
                      <Feather name="chevron-right" size={16} color={mobileColors.secondary} />
                    </Pressable>
                  );
                })}
                {!filteredGroups.length ? (
                  <View style={hubStyles.emptyCircles}>
                    <Text style={hubStyles.circleRowMeta}>
                      {query ? 'No circles match your search.' : 'No circles yet.'}
                    </Text>
                    {!query ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setTab('groups');
                          setDrawer(false);
                        }}
                        style={hubStyles.emptyCreateBtn}
                      >
                        <Feather name="plus" size={15} color="#FFFFFF" />
                        <Text style={hubStyles.emptyCreateText}>Create or join</Text>
                      </Pressable>
                    ) : null}
                  </View>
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
          online
          dotBorderColor={mobileColors.surface}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={hubStyles.userName}>
            {userName}
          </Text>
          <Text numberOfLines={1} style={hubStyles.userStatus}>
            Online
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

  // Content layer slides right by (width - 18) when drawer opens on mobile
  const contentTranslateX = wide
    ? 0
    : slideAnim.interpolate({
        inputRange: [0, 1],
        outputRange: [0, width],
      });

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
      {/* Discord-style clean top header bar */}
      <View style={hubStyles.header}>
        {!wide ? (
          <DiscordIconButton
            name="menu"
            label="Open navigation"
            onPress={() => setDrawer(true)}
            badgeCount={unreadCount}
          />
        ) : null}
        <View style={hubStyles.headerIconWrap}>
          <Feather
            name={current?.icon ?? 'grid'}
            size={20}
            color={mobileColors.secondary}
            accessible={false}
          />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={hubStyles.headerTitle}>
            {current?.label ?? 'CircleUp'}
          </Text>
          {selectedGroupName && !['notifications', 'guardian', 'account'].includes(tab) ? (
            <Text numberOfLines={1} style={hubStyles.headerSubtitle}>
              {selectedGroupName}
            </Text>
          ) : null}
        </View>
      </View>

      {tab === 'chat' ? (
        <CircleChat key={selectedGroupId} groupId={selectedGroupId} token={accessToken} />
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
          ) : tab === 'calls' ? (
            <CallsScreen
              accessToken={accessToken}
              groupId={selectedGroupId}
              groupName={selectedGroupName}
              featureEnabled={callsEnabled}
              maxParticipantsLimit={maxCallParticipants}
              maxDurationSecondsLimit={maxCallDurationSeconds}
              onIncomingCall={setIncomingCall}
              autoJoinCallId={autoJoinCallId}
              onAutoJoinConsumed={() => setAutoJoinCallId(undefined)}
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
              <AccountDetails accessToken={accessToken} />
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

  // Server rail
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

  // Rounded channel panel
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
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 4,
  },
  searchPill: {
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
  channelBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    backgroundColor: mobileColors.dangerSolid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  channelBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  circleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    marginBottom: 2,
  },
  circleRowName: { color: mobileColors.text, fontSize: 15, fontWeight: '600' },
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

  // Floating Discord User Dock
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

  // Main Content Layer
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

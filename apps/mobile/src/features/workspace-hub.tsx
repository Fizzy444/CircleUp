import Feather from '@expo/vector-icons/Feather';
import { CircleChat } from './groups/circle-chat';
import { useCallback, useEffect, useState } from 'react';
import { useWindowDimensions, Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GroupsScreen } from './groups/groups-screen';
import { GroupActivity } from './groups/activity';
import { LocationScreen } from './location/location-screen';
import { CallsScreen, type MobileIncomingCall } from './calls/calls-screen';
import { IncomingCallModal } from './calls/incoming-call-modal';
import { NotificationsScreen, type MobileTab } from './notifications/notifications-screen';
import { GuardianScreen } from './guardian/guardian-screen';
import { AccountDetails } from './users/account-details';
import { useEffectiveConfig } from './rules/config-polling';
import { notificationsClient } from './auth/grpc';
import { mobileColors, sharedStyles } from './mobile-styles';
import type { GroupSummary } from '@circleup/generated/web/groups/v1/groups_pb';
import type { ActivitySection } from '@circleup/circles';

const TABS: { icon: keyof typeof Feather.glyphMap; id: MobileTab | 'chat'; label: string; section?: ActivitySection }[] = [
  { id: 'chat', icon: 'hash', label: 'Chat' },
  { id: 'groups', icon: 'grid', label: 'Overview' },
  { id: 'activity', icon: 'calendar', label: 'Events', section: 'Events' },
  { id: 'location', icon: 'map-pin', label: 'Map' },
  { id: 'activity', icon: 'image', label: 'Album', section: 'Photos' },
  { id: 'activity', icon: 'credit-card', label: 'Expenses', section: 'Expenses' },
  { id: 'activity', icon: 'activity', label: 'Polls', section: 'Polls' },
  { id: 'calls', icon: 'phone', label: 'Group call' },
  { id: 'notifications', icon: 'bell', label: 'Notifications' },
  { id: 'guardian', icon: 'shield', label: 'Guardian' },
  { id: 'account', icon: 'user', label: 'Profile settings' },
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
  const [tab, setTab] = useState<MobileTab | 'chat'>('groups');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedGroupName, setSelectedGroupName] = useState('');
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [activitySection, setActivitySection] = useState<ActivitySection>('Events');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [incomingCall, setIncomingCall] = useState<MobileIncomingCall>();
  const [autoJoinCallId, setAutoJoinCallId] = useState<string>();

  const dockTabs = [
    { id: 'groups', title: 'Circles', icon: 'grid' },
    { id: 'chat', title: 'Chat', icon: 'message-circle' },
    { id: 'notifications', title: 'Inbox', icon: 'bell' },
    { id: 'account', title: 'You', icon: 'user' },
  ] as const;
  const { width } = useWindowDimensions();
  const wide = width > 768;
  useEffect(() => { if (wide) setDrawerOpen(false); }, [wide]);
  const current = TABS.find(item => item.id === tab && (!item.section || item.section === activitySection));
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder: (event, gesture) =>
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 2 &&
      !wide && (drawerOpen ? gesture.dx < 0 : gesture.x0 < 32 && gesture.dx > 0),
    onPanResponderRelease: (_, gesture) => {
      if (Math.abs(gesture.dx) > 48) setDrawerOpen(gesture.dx > 0);
    },
  });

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
    return () => controller.abort();
  }, [accessToken]);

  const navigation = (
    <View style={[hubStyles.drawer, wide && hubStyles.sidebar]} accessibilityViewIsModal={!wide}>
      <View style={hubStyles.header}>
        <Text numberOfLines={1} style={[hubStyles.circleTitle, { flex: 1 }]}>
          {selectedGroupName || 'CircleUp'}
        </Text>
        {!wide && (
          <Pressable accessibilityRole="button" accessibilityLabel="Close navigation"
            onPress={() => setDrawerOpen(false)} style={hubStyles.iconButton}>
            <Feather name="x" size={21} color={mobileColors.secondary} />
          </Pressable>
        )}
      </View>
      <View style={hubStyles.drawerBody}>
        <ScrollView style={hubStyles.rail} contentContainerStyle={hubStyles.railContent}>
          {groups.map(group => {
            const selected = group.groupId === selectedGroupId;
            const initials = group.name.match(/[\p{L}\p{N}]+/gu)?.slice(0, 2)
              .map(word => Array.from(word)[0]).join('').toUpperCase();
            return (
              <Pressable key={group.groupId} accessibilityRole="button" accessibilityLabel={group.name}
                accessibilityState={{ selected }}
                onPress={() => {
                  selectGroup(group.groupId, group.name);
                  setTab('chat');
                  setDrawerOpen(false);
                }}
                style={[hubStyles.circle, selected && hubStyles.selectedCircle]}>
                <Text style={hubStyles.circleText}>{initials || 'G'}</Text>
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" accessibilityLabel="Manage or create groups"
            onPress={() => { setTab('groups'); setDrawerOpen(false); }} style={hubStyles.circle}>
            <Feather name="plus" size={22} color={mobileColors.link} />
          </Pressable>
        </ScrollView>
        <ScrollView style={hubStyles.sections} contentContainerStyle={hubStyles.tabBar}>
          <Text style={hubStyles.sectionLabel}>CIRCLE</Text>
          {TABS.map(item => {
            const active = tab === item.id && (!item.section || item.section === activitySection);
            const disabled = !selectedGroupId && ['chat', 'activity', 'location', 'calls'].includes(item.id);
            const label = item.id === 'notifications' && unreadCount > 0
              ? item.label + ' (' + unreadCount + ')'
              : item.label;
            return (
              <View key={item.label}>
                {item.id === 'notifications' && <Text style={hubStyles.sectionLabel}>PERSONAL</Text>}
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active, disabled }}
                  disabled={disabled}
                  onPress={() => {
                    if (item.section) setActivitySection(item.section);
                    setTab(item.id);
                    setDrawerOpen(false);
                  }}
                  style={[hubStyles.tab, active && hubStyles.tabActive, disabled && { opacity: .5 }]}
                >
                  <Feather name={item.icon} size={18} color={active ? mobileColors.ink : mobileColors.secondary} />
                  <Text style={[hubStyles.tabText, active && hubStyles.tabTextActive]}>{label}</Text>
                </Pressable>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </View>
  );

  return (
    <View style={hubStyles.root} {...swipe.panHandlers}>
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

      {wide ? navigation : (
        <Modal visible={drawerOpen} transparent animationType="fade" onRequestClose={() => setDrawerOpen(false)}>
          <View style={hubStyles.overlay} {...swipe.panHandlers}>
            {navigation}
            <Pressable accessibilityRole="button" accessibilityLabel="Close navigation" style={{ flex: 1 }} onPress={() => setDrawerOpen(false)} />
          </View>
        </Modal>
      )}

      <View style={{ flex: 1 }}>
        <View style={hubStyles.header}>
          {!wide && (
            <Pressable accessibilityRole="button" accessibilityLabel="Open navigation" onPress={() => setDrawerOpen(true)} style={hubStyles.iconButton}>
              <Feather name="menu" size={22} color={mobileColors.ink} />
            </Pressable>
          )}
          <Feather name={current?.icon ?? 'grid'} size={20} color={mobileColors.secondary} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={hubStyles.circleTitle}>{current?.label}</Text>
            <Text numberOfLines={1} style={hubStyles.tabText}>{selectedGroupName || 'CircleUp'}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Profile settings" onPress={() => setTab('account')} style={hubStyles.iconButton}>
            <Feather name="settings" size={20} color={mobileColors.secondary} />
          </Pressable>
        </View>

        {tab === 'chat' ? (
          <CircleChat key={selectedGroupId} groupId={selectedGroupId} token={accessToken} />
        ) : (
        <ScrollView key={tab + activitySection + (tab === 'groups' ? '' : selectedGroupId)}
          keyboardShouldPersistTaps="handled" contentContainerStyle={hubStyles.content}>
          {tab === 'groups' ? (
            <GroupsScreen
              accessToken={accessToken}
              selectedGroupId={selectedGroupId}
              onSelectGroup={selectGroup}
              onGroupsChange={setGroups}
              onOpenActivity={section => { setActivitySection(section); setTab('activity'); }}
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
              onNavigate={(next, groupId, section) => { if (groupId) selectGroup(groupId, groups.find(group => group.groupId === groupId)?.name ?? ''); if (section) setActivitySection(section); setTab(next); }}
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
                style={[sharedStyles.button, { marginTop: 16 }, pending && sharedStyles.buttonDisabled]}
              >
                <Text style={sharedStyles.buttonText}>{pending ? 'Please wait…' : 'Sign out'}</Text>
              </Pressable>
            </View>
          )}
        </ScrollView>
        )}
        {!wide && <View style={hubStyles.dock}>
          {dockTabs.map(item => {
            const active = tab === item.id;
            const disabled = item.id === 'chat' && !selectedGroupId;
            return (
              <Pressable key={item.id} accessibilityRole="tab" disabled={disabled}
                accessibilityState={{ selected: active, disabled }}
                onPress={() => setTab(item.id)}
                style={[hubStyles.destination, active && hubStyles.highlight, disabled && { opacity: 0.45 }]}>
                <Feather name={item.icon} size={20}
                  color={active ? mobileColors.link : mobileColors.secondary} />
                <Text style={[hubStyles.caption, active && { color: mobileColors.link }]}>{item.title}</Text>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <Text style={hubStyles.badge}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
                )}
              </Pressable>
            );
          })}
        </View>}
      </View>
    </View>
  );
}

const hubStyles = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row' },
  sidebar: { width: 306, paddingTop: 0, borderRightWidth: 1, borderColor: mobileColors.border },
  caption: { color: mobileColors.secondary, fontSize: 12, fontWeight: '600' },
  badge: { position: 'absolute', top: 2, left: '55%', backgroundColor: '#da373c', borderRadius: 10, color: 'white', fontSize: 11, minWidth: 18, lineHeight: 18, paddingHorizontal: 4, textAlign: 'center' },
  sectionLabel: { marginTop: 16, marginBottom: 8, paddingHorizontal: 10, color: mobileColors.secondary, fontWeight: '700', fontSize: 11, letterSpacing: 1 },
  selectedCircle: { backgroundColor: mobileColors.primary, borderRadius: 15 },
  dock: { flexDirection: 'row', backgroundColor: mobileColors.rail, padding: 6, gap: 4 },
  destination: { flex: 1, minHeight: 56, gap: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  highlight: { backgroundColor: mobileColors.primaryMuted },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 10, minHeight: 60, borderBottomWidth: 1, borderColor: mobileColors.border },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: mobileColors.surface },
  circleTitle: { flexShrink: 1, color: mobileColors.ink, fontSize: 17, fontWeight: '700' },
  overlay: { flex: 1, flexDirection: 'row', backgroundColor: '#0009' },
  drawer: { width: '85%', maxWidth: 320, backgroundColor: mobileColors.surface, paddingTop: 38, paddingHorizontal: 8 },
  drawerBody: { flexDirection: 'row', flex: 1, gap: 8 },
  rail: { flexGrow: 0, flexShrink: 0, width: 64, backgroundColor: mobileColors.rail },
  railContent: { alignItems: 'center', paddingVertical: 12, gap: 10 },
  circle: { width: 46, height: 46, borderRadius: 23, backgroundColor: mobileColors.canvas, alignItems: 'center', justifyContent: 'center' },
  circleText: { color: mobileColors.ink, fontWeight: '700', fontSize: 15 },
  sections: { flex: 1 },
  tabBar: { gap: 4, paddingVertical: 12 },
  tab: {
    paddingHorizontal: 12,
    minHeight: 48,
    borderRadius: 8,
    backgroundColor: mobileColors.surface,
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: mobileColors.primaryMuted, borderColor: mobileColors.primary },
  tabText: { flexShrink: 1, color: mobileColors.secondary, fontSize: 14, fontWeight: '600' },
  tabTextActive: { color: '#ffffff' },
  content: { flexGrow: 1, padding: 16, gap: 12 },
  configFoot: { color: mobileColors.secondary, fontSize: 11, textAlign: 'right' },
});

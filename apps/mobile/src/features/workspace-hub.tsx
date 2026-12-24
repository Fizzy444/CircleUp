import { CircleChat } from './groups/circle-chat';
import { useCallback, useEffect, useState } from 'react';
import { Modal, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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

const TABS: { id: MobileTab | 'chat'; label: string; section?: ActivitySection }[] = [
  { id: 'groups', label: 'Overview' },
  { id: 'chat', label: 'Chat' },
  { id: 'activity', label: 'Events', section: 'Events' },
  { id: 'location', label: 'Map' },
  { id: 'activity', label: 'Album', section: 'Photos' },
  { id: 'activity', label: 'Expenses', section: 'Expenses' },
  { id: 'activity', label: 'Polls', section: 'Polls' },
  { id: 'calls', label: 'Group call' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'guardian', label: 'Guardian' },
  { id: 'account', label: 'Profile settings' },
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

  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder: (event, gesture) =>
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 2 &&
      (drawerOpen ? gesture.dx < 0 : gesture.x0 < 32 && gesture.dx > 0),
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

      <View style={hubStyles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Open navigation" onPress={() => setDrawerOpen(true)} style={hubStyles.iconButton}><Text style={hubStyles.iconText}>☰</Text></Pressable>
        <View style={{ flex: 1 }}><Text numberOfLines={1} style={hubStyles.circleTitle}>{selectedGroupName || 'CircleUp'}</Text><Text style={hubStyles.tabText}>{TABS.find(item => item.id === tab && (!item.section || item.section === activitySection))?.label}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="Profile settings" onPress={() => setTab('account')} style={hubStyles.iconButton}><Text style={hubStyles.iconText}>⚙</Text></Pressable>
      </View>

      <Modal visible={drawerOpen} transparent animationType="fade" onRequestClose={() => setDrawerOpen(false)}>
        <View style={hubStyles.overlay} {...swipe.panHandlers}>
          <View style={hubStyles.drawer} accessibilityViewIsModal>
          <View style={hubStyles.header}><Text style={hubStyles.circleTitle}>{selectedGroupName || 'CircleUp'}</Text><Pressable accessibilityRole="button" accessibilityLabel="Close navigation" onPress={() => setDrawerOpen(false)} style={hubStyles.iconButton}><Text style={hubStyles.iconText}>×</Text></Pressable></View>
          <View style={hubStyles.drawerBody}>
          <ScrollView style={hubStyles.rail} contentContainerStyle={hubStyles.railContent}>
            {groups.map(group => <Pressable key={group.groupId} accessibilityRole="button" accessibilityLabel={group.name} accessibilityState={{ selected: group.groupId === selectedGroupId }} onPress={() => { selectGroup(group.groupId, group.name); setTab('chat'); setDrawerOpen(false); }} style={[hubStyles.circle, group.groupId === selectedGroupId && hubStyles.tabActive]}><Text style={hubStyles.circleText}>{group.name.match(/[\p{L}\p{N}]+/gu)?.slice(0, 2).map(word => word[0]).join('').toUpperCase() || 'G'}</Text></Pressable>)}
            <Pressable accessibilityRole="button" accessibilityLabel="Manage or create groups" onPress={() => { setTab('groups'); setDrawerOpen(false); }} style={hubStyles.circle}><Text style={hubStyles.circleText}>+</Text></Pressable>
          </ScrollView>
          <ScrollView style={hubStyles.sections} contentContainerStyle={hubStyles.tabBar}>
        {TABS.map(item => {
          const active = tab === item.id && (!item.section || item.section === activitySection);
          const disabled = !selectedGroupId && (item.id === 'chat' || item.id === 'activity' || item.id === 'location' || item.id === 'calls');
          const label =
            item.id === 'notifications' && unreadCount > 0
              ? `${item.label} (${unreadCount})`
              : item.label;
          return (
            <Pressable
              key={item.label}
              accessibilityRole="tab"
              accessibilityState={{ selected: active, disabled }}
              disabled={disabled}
              onPress={() => { if (item.section) setActivitySection(item.section); setTab(item.id); setDrawerOpen(false); }}
              style={[hubStyles.tab, active && hubStyles.tabActive, disabled && { opacity: .5 }]}
            >
              <Text style={[hubStyles.tabText, active && hubStyles.tabTextActive]}>{item.section || item.id === 'chat' ? '#  ' : ''}{label}</Text>
            </Pressable>
          );
        })}
          </ScrollView>
          </View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close navigation" style={{ flex: 1 }} onPress={() => setDrawerOpen(false)} />
        </View>
      </Modal>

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
      <View style={hubStyles.dock}>
        {TABS.filter(item => ['groups', 'chat', 'notifications', 'account'].includes(item.id)).map(item => {
          const active = tab === item.id;
          const disabled = item.id === 'chat' && !selectedGroupId;
          const title = item.id === 'notifications' ? 'Inbox' : item.id === 'account' ? 'You' : item.id === 'groups' ? 'Circles' : item.label;
          return (
            <Pressable key={item.id} accessibilityRole="tab" disabled={disabled}
              accessibilityState={{ selected: active, disabled }}
              onPress={() => setTab(item.id)}
              style={[hubStyles.destination, active && hubStyles.highlight, disabled && { opacity: 0.45 }]}>
              <Text style={[hubStyles.tabText, active && { color: mobileColors.link }]}>
                {title}{item.id === 'notifications' && unreadCount ? ' ? ' + unreadCount : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const hubStyles = StyleSheet.create({
  root: { flex: 1, paddingTop: 8, width: '100%', maxWidth: 760, alignSelf: 'center' },
  dock: { flexDirection: 'row', backgroundColor: mobileColors.rail, padding: 6, gap: 4 },
  destination: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 16 },
  highlight: { backgroundColor: mobileColors.primaryMuted },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 10, paddingBottom: 10, borderBottomWidth: 1, borderColor: mobileColors.border },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: mobileColors.surface },
  iconText: { color: mobileColors.ink, fontSize: 24 },
  circleTitle: { flexShrink: 1, color: mobileColors.ink, fontSize: 17, fontWeight: '700' },
  overlay: { flex: 1, flexDirection: 'row', backgroundColor: '#0009' },
  drawer: { width: '85%', maxWidth: 320, backgroundColor: mobileColors.surface, paddingTop: 38, paddingHorizontal: 8 },
  drawerBody: { flexDirection: 'row', flex: 1, gap: 8 },
  rail: { flexGrow: 0, width: 64, backgroundColor: mobileColors.rail },
  railContent: { alignItems: 'center', paddingVertical: 12, gap: 10 },
  circle: { width: 46, height: 46, borderRadius: 16, backgroundColor: mobileColors.canvas, alignItems: 'center', justifyContent: 'center' },
  circleText: { color: mobileColors.ink, fontWeight: '700', fontSize: 15 },
  sections: { flex: 1 },
  tabBar: { gap: 4, paddingVertical: 12 },
  tab: {
    paddingHorizontal: 12,
    minHeight: 48,
    borderRadius: 8,
    backgroundColor: mobileColors.surface,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  tabActive: { backgroundColor: mobileColors.primary, borderColor: mobileColors.primary },
  tabText: { color: mobileColors.ink, fontSize: 13, fontWeight: '600' },
  tabTextActive: { color: '#ffffff' },
  content: { flexGrow: 1, padding: 16, gap: 12 },
  configFoot: { color: mobileColors.secondary, fontSize: 11, textAlign: 'right' },
});

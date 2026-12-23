import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GroupsScreen } from './groups/groups-screen';
import { LocationScreen } from './location/location-screen';
import { CallsScreen, type MobileIncomingCall } from './calls/calls-screen';
import { IncomingCallModal } from './calls/incoming-call-modal';
import { NotificationsScreen, type MobileTab } from './notifications/notifications-screen';
import { GuardianScreen } from './guardian/guardian-screen';
import { AccountDetails } from './users/account-details';
import { useEffectiveConfig } from './rules/config-polling';
import { notificationsClient } from './auth/grpc';
import { mobileColors, sharedStyles } from './mobile-styles';

const TABS: { id: MobileTab; label: string }[] = [
  { id: 'groups', label: 'Groups' },
  { id: 'location', label: 'Location' },
  { id: 'calls', label: 'Calls' },
  { id: 'notifications', label: 'Alerts' },
  { id: 'guardian', label: 'Guardian' },
  { id: 'account', label: 'Account' },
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
  const [tab, setTab] = useState<MobileTab>('groups');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedGroupName, setSelectedGroupName] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [incomingCall, setIncomingCall] = useState<MobileIncomingCall>();
  const [autoJoinCallId, setAutoJoinCallId] = useState<string>();

  const config = useEffectiveConfig(accessToken);
  const locationEnabled = config.isFeatureEnabled('location', true);
  const callsEnabled = config.isFeatureEnabled('calls', true);
  const maxSharingSeconds = config.getInt('location.max_duration_seconds', 86_400);
  const maxCallParticipants = config.getInt('calls.max_participants', 8);
  const maxCallDurationSeconds = config.getInt('calls.max_duration_seconds', 3600);

  const selectGroup = useCallback((groupId: string, groupName: string) => {
    setSelectedGroupId(groupId);
    if (groupName || !groupId) {
      setSelectedGroupName(groupName);
    }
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
    <View style={hubStyles.root}>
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

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={hubStyles.tabBar}>
        {TABS.map(item => {
          const active = tab === item.id;
          const label =
            item.id === 'notifications' && unreadCount > 0
              ? `${item.label} (${unreadCount})`
              : item.label;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setTab(item.id)}
              style={[hubStyles.tab, active && hubStyles.tabActive]}
            >
              <Text style={[hubStyles.tabText, active && hubStyles.tabTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={hubStyles.content}>
        {tab === 'groups' ? (
          <GroupsScreen
            accessToken={accessToken}
            selectedGroupId={selectedGroupId}
            onSelectGroup={selectGroup}
          />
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
            onNavigate={setTab}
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
      </View>

      {config.version ? (
        <Text style={hubStyles.configFoot}>Config v{config.version}</Text>
      ) : null}
    </View>
  );
}

const hubStyles = StyleSheet.create({
  root: { gap: 14 },
  tabBar: { flexDirection: 'row', gap: 8, paddingBottom: 4 },
  tab: {
    paddingHorizontal: 12,
    minHeight: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: mobileColors.border,
    backgroundColor: mobileColors.canvas,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabActive: { backgroundColor: mobileColors.primary, borderColor: mobileColors.primary },
  tabText: { color: mobileColors.ink, fontSize: 13, fontWeight: '600' },
  tabTextActive: { color: '#ffffff' },
  content: { gap: 12 },
  configFoot: { color: mobileColors.secondary, fontSize: 11, textAlign: 'right' },
});

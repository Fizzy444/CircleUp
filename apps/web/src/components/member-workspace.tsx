'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import styles from './member-workspace.module.css';
import { GroupActivity } from '../features/groups/activity';
import { AccountPanel } from '../features/users/account-panel';
import { SafetyPanel } from '../features/users/safety-panel';
import { GroupsPanel } from '../features/groups/groups-panel';
import { LocationPanel } from '../features/location/location-panel';
import { CallsPanel, type IncomingCallEvent } from '../features/calls/calls-panel';
import { IncomingCallBanner } from '../features/calls/incoming-call-banner';
import {
  NotificationsPanel,
  type NotificationTargetView,
} from '../features/notifications/notifications-panel';
import { GuardianPanel } from '../features/guardian/guardian-panel';
import { useEffectiveConfig } from '../features/rules/config-polling';
import { notificationsClient } from '../features/auth/grpc';

type WorkspaceView = NotificationTargetView | 'activity';

const paths = {
  Chat: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.6A8.5 8.5 0 1 1 21 11.5Z',
  groups: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm12 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  activity: 'M3 12h4l3-7 4 14 3-7h4',
  pin: 'M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Zm0-7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z',
  phone: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9Zm-4.27 13a2 2 0 0 1-3.46 0',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z',
  plus: 'M12 5v14M5 12h14',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M6 18 18 6',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm11-3v6m3-3h-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
};

function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

const VIEW_TITLES: Record<WorkspaceView, string> = {
  messages: 'Direct Messages',
  groups: 'Groups',
  activity: 'Group activity',
  location: 'Location',
  calls: 'Calls',
  notifications: 'Notifications',
  guardian: 'Guardian & Consent',
  safety: 'Safety and privacy',
  account: 'My account',
};

export function MemberWorkspace({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [view, setView] = useState<WorkspaceView>('groups');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedGroupName, setSelectedGroupName] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const [incomingCall, setIncomingCall] = useState<IncomingCallEvent>();
  const [autoJoinCallId, setAutoJoinCallId] = useState<string>();
  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);

  const config = useEffectiveConfig();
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

  const closeNavigation = useCallback(() => {
    setNavigationOpen(false);
    navigationTrigger.current?.focus();
  }, []);

  const navigate = useCallback(
    (next: WorkspaceView) => {
      setView(next);
      closeNavigation();
    },
    [closeNavigation],
  );

  useEffect(() => {
    const controller = new AbortController();
    notificationsClient
      .getUnreadCount({}, { signal: controller.signal })
      .then(res => setUnreadCount(res.unreadCount))
      .catch(() => {
        // Ignore initial badge fetch failures when notifications service is offline.
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!navigationOpen) return;
    closeButton.current?.focus();
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNavigationOpen(false);
        navigationTrigger.current?.focus();
      }
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [navigationOpen]);

  return (
    <div className={styles.messenger}>
      {incomingCall && (
        <IncomingCallBanner
          call={incomingCall}
          onAccept={call => {
            setSelectedGroupId(call.groupId);
            if (call.groupName) setSelectedGroupName(call.groupName);
            setAutoJoinCallId(call.callId);
            setIncomingCall(undefined);
            setView('calls');
          }}
          onDecline={() => setIncomingCall(undefined)}
        />
      )}
      {navigationOpen && (
        <button
          type="button"
          className={styles.navigationShade}
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={closeNavigation}
        />
      )}
      <aside
        className={`${styles.serverNavigation} ${navigationOpen ? styles.navigationOpen : ''}`}
        id="circle-navigation"
        aria-label="CircleUp navigation"
      >
        <nav className={styles.circleRail} aria-label="Primary sections">
          <button
            type="button"
            onClick={() => navigate('messages')}
            className={styles.circleTile}
            aria-label="Direct Messages"
            aria-current={view === 'messages' ? 'page' : undefined}
            title="Direct Messages"
          >
            <Icon name="Chat" size={20} />
          </button>
          <span className={styles.circleRailDivider} aria-hidden="true" />
          <button
            type="button"
            onClick={() => navigate('groups')}
            className={styles.circleTile}
            aria-label="Groups"
            aria-current={view === 'groups' ? 'page' : undefined}
            title="Groups"
          >
            <Icon name="groups" size={20} />
          </button>
          <button
            type="button"
            onClick={() => navigate('activity')}
            className={styles.circleTile}
            aria-label="Group activity"
            aria-current={view === 'activity' ? 'page' : undefined}
            title="Group activity"
          >
            <Icon name="activity" size={20} />
          </button>
          <button
            type="button"
            onClick={() => navigate('location')}
            className={styles.circleTile}
            aria-label="Location"
            aria-current={view === 'location' ? 'page' : undefined}
            title="Location"
          >
            <Icon name="pin" size={20} />
          </button>
          <button
            type="button"
            onClick={() => navigate('calls')}
            className={styles.circleTile}
            aria-label="Calls"
            aria-current={view === 'calls' ? 'page' : undefined}
            title="Calls"
          >
            <Icon name="phone" size={19} />
          </button>
          <button
            type="button"
            onClick={() => navigate('notifications')}
            className={styles.circleTile}
            aria-label="Notifications"
            aria-current={view === 'notifications' ? 'page' : undefined}
            title="Notifications"
          >
            <Icon name="bell" size={19} />
          </button>
          <button
            type="button"
            onClick={() => navigate('guardian')}
            className={styles.circleTile}
            aria-label="Guardian and consent"
            aria-current={view === 'guardian' ? 'page' : undefined}
            title="Guardian"
          >
            <Icon name="shield" size={19} />
          </button>
          <button
            type="button"
            onClick={() => navigate('groups')}
            className={`${styles.circleTile} ${styles.createCircle}`}
            aria-label="New group"
            title="Create or join a group"
          >
            <Icon name="plus" />
          </button>
        </nav>

        <div className={styles.channelSidebar}>
          <header className={styles.channelHeading}>
            <strong>{selectedGroupName || 'CircleUp'}</strong>
            <button
              type="button"
              className={styles.iconButton}
              aria-label="Groups"
              title="Manage groups"
              onClick={() => navigate('groups')}
            >
              <Icon name="userPlus" size={17} />
            </button>
            <button
              ref={closeButton}
              type="button"
              className={`${styles.iconButton} ${styles.closeNavigation}`}
              aria-label="Close navigation"
              onClick={closeNavigation}
            >
              <Icon name="close" />
            </button>
          </header>
          <div className={styles.channelList}>
            <div className={styles.dmSearchWrap}>
              <Icon name="search" size={15} />
              <input disabled aria-label="Search direct messages (coming later)" placeholder="Search" />
            </div>

            <h2 className={styles.railSection}>Circle Hub</h2>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'groups' ? 'page' : undefined}
              onClick={() => navigate('groups')}
            >
              Groups & invites
            </button>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'activity' ? 'page' : undefined}
              onClick={() => navigate('activity')}
            >
              Group activity
            </button>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'location' ? 'page' : undefined}
              onClick={() => navigate('location')}
            >
              Live location
            </button>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'calls' ? 'page' : undefined}
              onClick={() => navigate('calls')}
            >
              Audio & video calls
            </button>

            <h2 className={styles.railSection}>Personal</h2>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'notifications' ? 'page' : undefined}
              onClick={() => navigate('notifications')}
            >
              Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}
            </button>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'guardian' ? 'page' : undefined}
              onClick={() => navigate('guardian')}
            >
              Guardian & consent
            </button>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'safety' ? 'page' : undefined}
              onClick={() => navigate('safety')}
            >
              Safety and privacy
            </button>
            <button
              type="button"
              className={styles.sidebarLink}
              aria-current={view === 'messages' ? 'page' : undefined}
              onClick={() => navigate('messages')}
            >
              Direct Messages
            </button>
            {config.version && (
              <p style={{ fontSize: 11, marginTop: 'auto' }}>Config v{config.version}</p>
            )}
          </div>
        </div>

        <button
          type="button"
          className={styles.userDock}
          aria-label="My account"
          aria-current={view === 'account' ? 'page' : undefined}
          onClick={() => navigate('account')}
        >
          <div className={styles.avatar}>{email ? email.charAt(0).toUpperCase() : 'C'}</div>
          <div className={styles.userMetaText}>
            <strong title={email || 'Your account'}>{email || 'Your account'}</strong>
            <small>Signed in</small>
          </div>
        </button>
      </aside>

      <main className={styles.conversationStage}>
        <header className={styles.conversationHeader}>
          <button
            ref={navigationTrigger}
            type="button"
            className={`${styles.iconButton} ${styles.mobileBack}`}
            aria-label="Open navigation"
            aria-expanded={navigationOpen}
            aria-controls="circle-navigation"
            onClick={() => setNavigationOpen(true)}
          >
            <Icon name="menu" />
          </button>
          {view === 'messages' && <Icon name="Chat" size={20} />}
          {view === 'groups' && <Icon name="groups" size={20} />}
          {view === 'activity' && <Icon name="activity" size={20} />}
          {view === 'location' && <Icon name="pin" size={20} />}
          {view === 'calls' && <Icon name="phone" size={19} />}
          {view === 'notifications' && <Icon name="bell" size={19} />}
          {view === 'guardian' && <Icon name="shield" size={19} />}
          <strong>{VIEW_TITLES[view]}</strong>
        </header>

        {view === 'account' ? (
          <AccountPanel onSignOut={onSignOut} />
        ) : view === 'safety' ? (
          <SafetyPanel />
        ) : view === 'groups' ? (
          <GroupsPanel selectedGroupId={selectedGroupId} onSelectGroup={selectGroup} />
        ) : view === 'activity' ? (
          <GroupActivity />
        ) : view === 'location' ? (
          <LocationPanel
            groupId={selectedGroupId}
            groupName={selectedGroupName}
            featureEnabled={locationEnabled}
            maxSharingSeconds={maxSharingSeconds}
          />
        ) : view === 'calls' ? (
          <CallsPanel
            groupId={selectedGroupId}
            groupName={selectedGroupName}
            featureEnabled={callsEnabled}
            maxParticipantsLimit={maxCallParticipants}
            maxDurationSecondsLimit={maxCallDurationSeconds}
            onIncomingCall={setIncomingCall}
            autoJoinCallId={autoJoinCallId}
            onAutoJoinConsumed={() => setAutoJoinCallId(undefined)}
          />
        ) : view === 'notifications' ? (
          <NotificationsPanel
            onUnreadCountChange={setUnreadCount}
            onNavigate={navigate}
          />
        ) : view === 'guardian' ? (
          <GuardianPanel />
        ) : (
          <div className={styles.workspaceEmpty}>
            <span className={styles.emptyIcon}>
              <Icon name="Chat" size={30} />
            </span>
            <h1>Your conversations</h1>
            <p role="status">
              Your account is active. Open Groups, Group activity, Location, Calls, Notifications, or Guardian from the sidebar.
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

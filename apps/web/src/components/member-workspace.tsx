'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ConnectError } from '@connectrpc/connect';
import styles from './member-workspace.module.css';
import { GroupActivity } from '../features/groups/activity';
import { AccountPanel } from '../features/users/account-panel';
import { SafetyPanel } from '../features/users/safety-panel';
import { GroupsPanel } from '../features/groups/groups-panel';
import { GroupChatPanel } from '../features/groups/group-chat-panel';
import { LocationPanel } from '../features/location/location-panel';
import { CallsPanel, type IncomingCallEvent } from '../features/calls/calls-panel';
import { IncomingCallBanner } from '../features/calls/incoming-call-banner';
import {
  NotificationsPanel,
  type NotificationTargetView,
} from '../features/notifications/notifications-panel';
import { GuardianPanel } from '../features/guardian/guardian-panel';
import { useEffectiveConfig } from '../features/rules/config-polling';
import { groupsClient, identityClient, notificationsClient } from '../features/auth/grpc';
import { GroupRole, type GroupMember, type GroupSummary } from '@circleup/generated/web/groups/v1/groups_pb';
import type { ActivitySection } from '@circleup/circles';

type WorkspaceView = NotificationTargetView | 'activity' | 'chat';

const paths = {
  profile: 'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  Chat: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.6A8.5 8.5 0 1 1 21 11.5Z',
  hash: 'M10 3 8 21m8-18-2 18M4 9h16M3 15h16',
  overview: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  groups: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm12 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  members: 'M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-4m-5-6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-4a4 4 0 0 1 0 8',
  activity: 'M3 12h4l3-7 4 14 3-7h4',
  pin: 'M19 10c0 4-7 10-7 10S5 14 5 10a7 7 0 0 1 14 0Zm-7-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  speaker: 'M4 9h4l4-4v14l-4-4H4zm12 0q3 3 0 6m3-9q6 6 0 12',
  phone: 'M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9Zm-4.27 13a2 2 0 0 1-3.46 0',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z',
  plus: 'M12 5v14M5 12h14',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M6 18 18 6',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm11-3v6m3-3h-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
  settings: 'M10 3h4l1 3 3 1 3-1 1 3-2 2v3l2 2-2 3-3-1-2 1-1 3h-4l-1-3-3-1-3 1-1-3 2-2v-3L2 9l2-3 3 1 2-1zm5 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  sliders: 'M5 5v14m7-14v14m7-14v14M3 9h4m3 6h4m3-6h4',
  calendar: 'M4 6h16v14H4zM8 4v4m8-4v4M4 10h16',
  photos: 'M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4M15 8h.01',
  wallet: 'M4 6h16v13H4zM4 10h16m-6 5h3',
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

function getInitials(name: string): string {
  return (
    name
      .match(/[\p{L}\p{N}]+/gu)
      ?.slice(0, 2)
      .map(word => word[0])
      .join('')
      .toUpperCase() || 'G'
  );
}

function roleLabel(role: GroupRole): string {
  if (role === GroupRole.OWNER) return 'Owner';
  if (role === GroupRole.ADMIN) return 'Admin';
  return 'Member';
}

const VIEW_TITLES: Record<WorkspaceView, string> = {
  messages: 'Direct Messages',
  chat: 'Chat',
  groups: 'Overview',
  activity: 'Group activity',
  location: 'Map',
  calls: 'Group Call',
  notifications: 'Notifications',
  guardian: 'Guardian & Consent',
  safety: 'Safety and privacy',
  account: 'Settings',
};

export function MemberWorkspace({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [view, setView] = useState<WorkspaceView>('groups');
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [selectedGroupName, setSelectedGroupName] = useState('');
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [groupMembers, setGroupMembers] = useState<GroupMember[]>([]);
  const [showMembers, setShowMembers] = useState(false);
  const [dmSearch, setDmSearch] = useState('');
  const [joinPopoverOpen, setJoinPopoverOpen] = useState(false);
  const [activitySection, setActivitySection] = useState<ActivitySection>('Events');
  const [groupDialog, setGroupDialog] = useState<'create' | 'join' | undefined>();
  const [groupNameInput, setGroupNameInput] = useState('');
  const [inviteTokenInput, setInviteTokenInput] = useState('');
  const [groupDialogError, setGroupDialogError] = useState('');
  const [groupDialogPending, setGroupDialogPending] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState(email);
  const [unreadCount, setUnreadCount] = useState(0);
  const [incomingCall, setIncomingCall] = useState<IncomingCallEvent>();
  const [autoJoinCallId, setAutoJoinCallId] = useState<string>();
  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const groupDialogRef = useRef<HTMLDialogElement>(null);

  const config = useEffectiveConfig();
  const locationEnabled = config.isFeatureEnabled('location', true);
  const callsEnabled = config.isFeatureEnabled('calls', true);
  const maxSharingSeconds = config.getInt('location.maxSharingSeconds', 86_400);
  const maxCallParticipants = config.getInt('calls.maxParticipants', 8);
  const maxCallDurationSeconds = config.getInt('calls.maxDurationSeconds', 3600);

  const selectGroup = useCallback((groupId: string, groupName: string) => {
    setSelectedGroupId(groupId);
    setSelectedGroupName(groupName);
    if (!groupId) setShowMembers(false);
  }, []);

  const closeNavigation = useCallback(() => {
    setNavigationOpen(false);
    navigationTrigger.current?.focus();
  }, []);

  const navigate = useCallback(
    (next: WorkspaceView) => {
      setView(next);
      if (next === 'messages' || next === 'notifications' || next === 'guardian' || next === 'safety' || next === 'account') {
        setShowMembers(false);
      }
      closeNavigation();
    },
    [closeNavigation],
  );

  const openGroupDialog = (action: 'create' | 'join') => {
    setJoinPopoverOpen(false);
    setGroupDialogError('');
    setGroupDialog(action);
  };

  const closeGroupDialog = () => {
    setGroupDialog(undefined);
    setGroupDialogError('');
  };

  const refreshGroupList = useCallback(async (preferredId?: string) => {
    const res = await groupsClient.listMyGroups({ page: { limit: 50 } });
    setGroups(res.groups);
    if (preferredId) {
      const match = res.groups.find(group => group.groupId === preferredId);
      if (match) selectGroup(match.groupId, match.name);
    }
    return res.groups;
  }, [selectGroup]);

  async function handleCreateGroup(event: FormEvent) {
    event.preventDefault();
    const trimmed = groupNameInput.trim();
    if (!trimmed || groupDialogPending) return;
    setGroupDialogPending(true);
    setGroupDialogError('');
    try {
      const res = await groupsClient.createGroup({ name: trimmed });
      setGroupNameInput('');
      selectGroup(res.groupId, trimmed);
      await refreshGroupList(res.groupId);
      closeGroupDialog();
      navigate('groups');
    } catch (reason) {
      setGroupDialogError(ConnectError.from(reason).rawMessage);
    } finally {
      setGroupDialogPending(false);
    }
  }

  async function handleRespondInvite(accept: boolean) {
    const token = inviteTokenInput.trim();
    if (!token || groupDialogPending) return;
    setGroupDialogPending(true);
    setGroupDialogError('');
    try {
      if (accept) {
        const res = await groupsClient.acceptInvitation({ token });
        setInviteTokenInput('');
        await refreshGroupList(res.groupId);
        closeGroupDialog();
        navigate('groups');
      } else {
        await groupsClient.declineInvitation({ token });
        setInviteTokenInput('');
        closeGroupDialog();
      }
    } catch (reason) {
      setGroupDialogError(ConnectError.from(reason).rawMessage);
    } finally {
      setGroupDialogPending(false);
    }
  }

  const openActivity = (section: ActivitySection) => {
    setActivitySection(section);
    navigate('activity');
  };

  const groupSections: { label: string; icon: keyof typeof paths; view: WorkspaceView; section?: ActivitySection }[] = [
    { label: 'Chat', icon: 'hash', view: 'chat' },
    { label: 'Overview', icon: 'overview', view: 'groups' },
    { label: 'Events', icon: 'calendar', view: 'activity', section: 'Events' },
    { label: 'Map', icon: 'pin', view: 'location' },
    { label: 'Album', icon: 'photos', view: 'activity', section: 'Photos' },
    { label: 'Expenses', icon: 'wallet', view: 'activity', section: 'Expenses' },
    { label: 'Polls', icon: 'activity', view: 'activity', section: 'Polls' },
  ];

  const isGroupView =
    view === 'chat' || view === 'groups' || view === 'activity' || view === 'location' || view === 'calls';
  const showGroupSidebar = isGroupView && Boolean(selectedGroupId);
  const activeGroup = groups.find(group => group.groupId === selectedGroupId);

  const ownerMembers = useMemo(
    () => groupMembers.filter(member => member.role === GroupRole.OWNER),
    [groupMembers],
  );
  const regularMembers = useMemo(
    () => groupMembers.filter(member => member.role !== GroupRole.OWNER),
    [groupMembers],
  );

  useEffect(() => {
    const controller = new AbortController();
    identityClient
      .getMe({}, { signal: controller.signal })
      .then(account => setProfileName(account.displayName || account.email))
      .catch(() => {
        /* The settings panel provides a retry when the profile is unavailable. */
      });
    notificationsClient
      .getUnreadCount({}, { signal: controller.signal })
      .then(res => setUnreadCount(res.unreadCount))
      .catch(() => {
        // Ignore initial badge fetch failures when notifications service is offline.
      });
    groupsClient
      .listMyGroups({ page: { limit: 50 } }, { signal: controller.signal })
      .then(res => {
        setGroups(res.groups);
        if (!selectedGroupId && res.groups[0]) {
          selectGroup(res.groups[0].groupId, res.groups[0].name);
        }
      })
      .catch(() => {
        // Handled with retry inside GroupsPanel.
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!showMembers || !selectedGroupId) return;
    const controller = new AbortController();
    groupsClient
      .listMembers({ groupId: selectedGroupId, page: { limit: 50 } }, { signal: controller.signal })
      .then(res => setGroupMembers(res.members))
      .catch(() => {
        setGroupMembers([]);
      });
    return () => controller.abort();
  }, [showMembers, selectedGroupId, activeGroup?.memberCount]);

  useEffect(() => {
    const element = groupDialogRef.current;
    if (groupDialog && element && !element.open) element.showModal();
    if (!groupDialog && element?.open) element.close();
  }, [groupDialog]);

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

  const headerTitle =
    view === 'activity'
      ? activitySection === 'Photos'
        ? 'Album'
        : activitySection
      : VIEW_TITLES[view];

  const shortcuts = [
    { id: 'groups', icon: 'overview', title: 'Circles' },
    { id: 'chat', icon: 'Chat', title: 'Chat' },
    { id: 'notifications', icon: 'bell', title: 'Inbox' },
    { id: 'account', icon: 'profile', title: 'You' },
  ] as const;

  const headerSubtitle = showGroupSidebar
    ? activeGroup?.name || selectedGroupName
    : view === 'messages'
      ? 'Private chats & circles'
      : 'CircleUp';

  return (
    <div className={`${styles.messenger} ${navigationOpen ? styles.navigationOpen : ''}`}>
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
      <button
        type="button"
        className={styles.navigationShade}
        aria-label="Close navigation"
        tabIndex={-1}
        onClick={closeNavigation}
      />
      <aside className={styles.serverNavigation} id="circle-navigation" aria-label="CircleUp navigation">
        <nav className={styles.circleRail} aria-label="Groups">
          <button
            type="button"
            onClick={() => navigate('messages')}
            className={`${styles.circleTile} ${styles.circleHome}`}
            aria-label="Direct Messages"
            aria-current={!showGroupSidebar ? 'page' : undefined}
            title="Direct Messages"
          >
            <Icon name="Chat" size={21} />
            {unreadCount > 0 && (
              <span className={styles.railBadge} aria-label="Unread notifications">
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          <span className={styles.circleRailDivider} aria-hidden="true" />
          {groups.map(group => (
            <button
              key={group.groupId}
              type="button"
              className={styles.circleTile}
              aria-label={group.name}
              title={group.name}
              aria-current={showGroupSidebar && selectedGroupId === group.groupId ? 'page' : undefined}
              onClick={() => {
                selectGroup(group.groupId, group.name);
                navigate('chat');
              }}
            >
              {getInitials(group.name)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => openGroupDialog('create')}
            className={`${styles.circleTile} ${styles.createCircle}`}
            aria-label="New group"
            title="New group"
          >
            <Icon name="plus" />
          </button>
        </nav>

        <div className={styles.channelSidebar}>
          <header className={styles.channelHeading}>
            <strong>{showGroupSidebar ? selectedGroupName || 'CircleUp' : 'Messages'}</strong>
            {showGroupSidebar ? (
              <button
                type="button"
                className={`${styles.iconButton} ${styles.channelSettings}`}
                aria-label="Group settings"
                title="Open group settings"
                onClick={() => navigate('groups')}
              >
                <Icon name="sliders" size={16} />
              </button>
            ) : (
              <button
                type="button"
                className={`${styles.iconButton} ${styles.channelSettings}`}
                aria-label="Join a group"
                title="Join a group"
                aria-expanded={joinPopoverOpen}
                onClick={() => setJoinPopoverOpen(prev => !prev)}
              >
                <Icon name="userPlus" size={17} />
              </button>
            )}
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

          <nav
            className={styles.channelList}
            aria-label={showGroupSidebar ? 'Group sections' : 'Direct messages'}
          >
            {showGroupSidebar ? (
              <>
                {groupSections.map(item => (
                  <button
                    key={item.label}
                    type="button"
                    className={styles.channelRow}
                    aria-current={
                      view === item.view && (!item.section || activitySection === item.section)
                        ? 'page'
                        : undefined
                    }
                    onClick={() => (item.section ? openActivity(item.section) : navigate(item.view))}
                  >
                    <Icon name={item.icon} size={17} />
                    <span>{item.label}</span>
                  </button>
                ))}
                <div className={styles.voiceChannel}>
                  <button
                    type="button"
                    className={styles.channelRow}
                    aria-label="Group Call"
                    aria-current={view === 'calls' ? 'page' : undefined}
                    onClick={() => navigate('calls')}
                  >
                    <Icon name="speaker" size={17} />
                    <span>Group Call</span>
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={styles.dmSearchWrap}>
                  <Icon name="search" size={15} />
                  <input
                    aria-label="Search direct messages"
                    placeholder="Search"
                    value={dmSearch}
                    onChange={event => setDmSearch(event.target.value)}
                  />
                </div>
                {joinPopoverOpen && (
                  <div className={styles.addFriendBox}>
                    <strong>Join or create a circle</strong>
                    <small>Friend DMs are coming soon. You can create a group or join with an invite token now.</small>
                    <button type="button" onClick={() => openGroupDialog('join')}>
                      Join with invite token
                    </button>
                  </div>
                )}
                <h2 className={styles.railSection}>Direct Messages</h2>
                <p>No DMs yet. Direct messaging and friend requests aren&apos;t connected on this branch yet.</p>

                <div className={styles.sidebarDivider} aria-hidden="true" />
                <h2 className={styles.railSection}>Personal</h2>
                <button
                  type="button"
                  className={styles.channelRow}
                  aria-current={view === 'notifications' ? 'page' : undefined}
                  onClick={() => navigate('notifications')}
                >
                  <Icon name="bell" size={17} />
                  <span>Notifications</span>
                  {unreadCount > 0 && (
                    <span className={styles.sidebarBadge}>{unreadCount > 9 ? '9+' : unreadCount}</span>
                  )}
                </button>
                <button
                  type="button"
                  className={styles.channelRow}
                  aria-current={view === 'guardian' ? 'page' : undefined}
                  onClick={() => navigate('guardian')}
                >
                  <Icon name="shield" size={17} />
                  <span>Guardian &amp; consent</span>
                </button>
                <button
                  type="button"
                  className={styles.channelRow}
                  aria-current={view === 'safety' ? 'page' : undefined}
                  onClick={() => navigate('safety')}
                >
                  <Icon name="shield" size={17} />
                  <span>Safety and privacy</span>
                </button>
                <button
                  type="button"
                  className={styles.channelRow}
                  onClick={() => openGroupDialog('join')}
                >
                  <Icon name="userPlus" size={17} />
                  <span>Join a group</span>
                </button>
              </>
            )}
          </nav>
        </div>

        <button
          type="button"
          className={styles.userDock}
          aria-label="Profile settings"
          aria-current={view === 'account' ? 'page' : undefined}
          onClick={() => {
            closeNavigation();
            setProfileOpen(true);
            settingsDialog.current?.showModal();
          }}
        >
          <span className={styles.avatar}>
            {profileName ? profileName.charAt(0).toUpperCase() : 'C'}
            <i className={styles.onlineDot} aria-hidden="true" />
          </span>
          <div className={styles.userMetaText}>
            <strong title={profileName || 'Your account'}>{profileName || 'Your account'}</strong>
            <small>Online</small>
          </div>
          <span className={styles.settingsIcon}>
            <Icon name="settings" size={18} />
          </span>
        </button>
      </aside>

      <dialog
        ref={settingsDialog}
        className={styles.settingsDialog}
        aria-labelledby="profile-settings-title"
        onClose={() => setProfileOpen(false)}
      >
        <div className={styles.dialogHeader}>
          <h2 id="profile-settings-title">Profile settings</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close profile settings"
            onClick={() => settingsDialog.current?.close()}
          >
            <Icon name="close" />
          </button>
        </div>
        {profileOpen && <AccountPanel onSignOut={onSignOut} onProfileChange={setProfileName} />}
      </dialog>

      <dialog
        ref={groupDialogRef}
        className={styles.groupDialog}
        aria-labelledby="group-dialog-title"
        onClose={() => {
          if (groupDialog) closeGroupDialog();
        }}
      >
        <div className={styles.dialogHeader}>
          <h2 id="group-dialog-title">{groupDialog === 'join' ? 'Join a group' : 'New group'}</h2>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close"
            onClick={closeGroupDialog}
          >
            <Icon name="close" />
          </button>
        </div>
        {groupDialog === 'create' ? (
          <form className={styles.groupDialogBody} onSubmit={event => void handleCreateGroup(event)}>
            {groupDialogError && <p className={styles.groupError} role="alert">{groupDialogError}</p>}
            <label className={styles.groupField}>
              New group name
              <input
                className={styles.groupInput}
                value={groupNameInput}
                onChange={event => setGroupNameInput(event.target.value)}
                placeholder="Weekend trip"
                maxLength={80}
                required
                autoFocus
              />
            </label>
            <div className={styles.groupActions}>
              <button
                type="submit"
                className={styles.primaryAction}
                disabled={groupDialogPending || !groupNameInput.trim()}
              >
                {groupDialogPending ? 'Creating…' : 'Create group'}
              </button>
              <button
                type="button"
                className={styles.secondaryAction}
                onClick={closeGroupDialog}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : groupDialog === 'join' ? (
          <div className={styles.groupDialogBody}>
            {groupDialogError && <p className={styles.groupError} role="alert">{groupDialogError}</p>}
            <label className={styles.groupField}>
              Invitation token
              <input
                className={styles.groupInput}
                value={inviteTokenInput}
                onChange={event => setInviteTokenInput(event.target.value)}
                placeholder="Paste invite token"
                autoFocus
              />
            </label>
            <div className={styles.groupActions}>
              <button
                type="button"
                className={styles.greenAction}
                disabled={groupDialogPending || !inviteTokenInput.trim()}
                onClick={() => void handleRespondInvite(true)}
              >
                Accept invite
              </button>
              <button
                type="button"
                className={styles.secondaryAction}
                disabled={groupDialogPending || !inviteTokenInput.trim()}
                onClick={() => void handleRespondInvite(false)}
              >
                Decline
              </button>
            </div>
          </div>
        ) : null}
      </dialog>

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
          {view === 'messages' && <Icon name="Chat" size={19} />}
          {view === 'chat' && <Icon name="hash" size={19} />}
          {view === 'groups' && <Icon name="overview" size={18} />}
          {view === 'activity' && <Icon name="activity" size={19} />}
          {view === 'location' && <Icon name="pin" size={19} />}
          {view === 'calls' && <Icon name="speaker" size={19} />}
          {view === 'notifications' && <Icon name="bell" size={19} />}
          {view === 'guardian' && <Icon name="shield" size={19} />}
          {view === 'safety' && <Icon name="shield" size={19} />}
          <div className={styles.conversationTitle}>
            <h1>{headerTitle}</h1>
            <small>{headerSubtitle}</small>
          </div>
          {showGroupSidebar && (
            <>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Join a group"
                title="Join a group"
                onClick={() => openGroupDialog('join')}
              >
                <Icon name="plus" size={18} />
              </button>
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Members"
                title="Members"
                aria-expanded={showMembers}
                aria-controls={showMembers ? 'circle-members' : undefined}
                onClick={() => setShowMembers(prev => !prev)}
              >
                <Icon name="members" size={18} />
              </button>
            </>
          )}
        </header>

        <div className={`${styles.stageBody} ${showMembers && showGroupSidebar ? styles.withMembers : ''}`}>
          <div className={styles.stageContent}>
            {view === 'account' ? (
              <AccountPanel onSignOut={onSignOut} onProfileChange={setProfileName} />
            ) : view === 'safety' ? (
              <SafetyPanel />
            ) : view === 'chat' ? (
              <GroupChatPanel key={selectedGroupId} groupId={selectedGroupId} groupName={activeGroup?.name || selectedGroupName} />
            ) : view === 'groups' ? (
              <GroupsPanel
                selectedGroupId={selectedGroupId}
                onSelectGroup={selectGroup}
                onGroupsChange={setGroups}
                onOpenDialog={openGroupDialog}
                onOpenActivity={openActivity}
                onOpenChat={() => navigate('chat')}
                onOpenMap={() => navigate('location')}
                onOpenCalls={() => navigate('calls')}
              />
            ) : view === 'activity' ? (
              <GroupActivity groupId={selectedGroupId} section={activitySection} />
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
                onNavigate={(next, groupId, section) => {
                  if (groupId) {
                    selectGroup(groupId, groups.find(group => group.groupId === groupId)?.name ?? '');
                  }
                  if (section) setActivitySection(section);
                  navigate(next);
                }}
              />
            ) : view === 'guardian' ? (
              <GuardianPanel />
            ) : (
              <div className={styles.workspaceEmpty}>
                <span className={styles.emptyIcon}>
                  <Icon name="Chat" size={30} />
                </span>
                <h1>{groups.length ? 'Direct Messages & Friends' : 'Start your first group'}</h1>
                <p role="status">
                  {groups.length
                    ? 'Choose a circle from the rail or create a new one. Direct messaging and friend requests are not yet available on this backend.'
                    : 'Create your first circle or join one with an invitation token to get started.'}
                </p>
                <div className={styles.emptyActions}>
                  <button
                    type="button"
                    className={styles.primaryAction}
                    onClick={() => openGroupDialog('create')}
                  >
                    New group
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={() => openGroupDialog('join')}
                  >
                    Join with token
                  </button>
                </div>
              </div>
            )}
          </div>

          {showMembers && showGroupSidebar && (
            <aside className={styles.membersRail} id="circle-members" aria-label="Members">
              <div className={styles.membersHeading}>
                <h2>Group members</h2>
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label="Close members"
                  onClick={() => setShowMembers(false)}
                >
                  <Icon name="close" />
                </button>
              </div>
              {ownerMembers.length > 0 && (
                <>
                  <div className={styles.railSection}>Owner</div>
                  {ownerMembers.map(member => (
                    <div key={member.membershipId} className={styles.memberRow}>
                      <span className={styles.avatar} aria-hidden="true">
                        {getInitials(member.displayName || 'O')}
                        <i className={styles.onlineDot} />
                      </span>
                      <div className={styles.memberRowText}>
                        <strong>{member.displayName}</strong>
                        <small>{roleLabel(member.role)}</small>
                      </div>
                    </div>
                  ))}
                </>
              )}
              <div className={styles.railSection}>Members ({regularMembers.length})</div>
              {regularMembers.map(member => (
                <div key={member.membershipId} className={styles.memberRow}>
                  <span className={styles.avatar} aria-hidden="true">
                    {getInitials(member.displayName || 'M')}
                  </span>
                  <div className={styles.memberRowText}>
                    <strong>{member.displayName}</strong>
                    <small>{roleLabel(member.role)}</small>
                  </div>
                </div>
              ))}
              {groupMembers.length === 0 && (
                <p style={{ padding: '6px', color: 'var(--muted)', fontSize: '13px' }}>No members loaded.</p>
              )}
            </aside>
          )}
        </div>
        <nav className={styles.mobileDock} aria-label="Quick navigation">
          {shortcuts.map(({ id, icon, title }) => (
            <button
              type="button"
              key={id}
              aria-current={view === id || (id === 'account' && profileOpen) ? 'page' : undefined}
              disabled={id === 'chat' && !selectedGroupId}
              onClick={() => {
                if (id === 'account') {
                  setProfileOpen(true);
                  settingsDialog.current?.showModal();
                } else {
                  navigate(id);
                }
              }}
            >
              <Icon name={icon} size={20} />
              {title}
              {id === 'notifications' && unreadCount > 0 && (
                <span aria-label={unreadCount + ' unread'}>{Math.min(99, unreadCount)}{unreadCount > 99 && '+'}</span>
              )}
            </button>
          ))}
        </nav>
      </main>
    </div>
  );
}

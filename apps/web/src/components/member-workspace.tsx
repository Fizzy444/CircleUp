'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ConnectError } from '@connectrpc/connect';
import styles from './member-workspace.module.css';
import { GroupActivity } from '../features/groups/activity';
import { AccountPanel } from '../features/users/account-panel';
import { SafetyPanel } from '../features/users/safety-panel';
import { GroupsPanel } from '../features/groups/groups-panel';
import { GroupChatPanel } from '../features/groups/group-chat-panel';
import { MembersPanel } from '../features/groups/members-panel';
import {
  MemberProfileModal,
  type WebProfileTarget,
  type WebSocialSnapshot,
} from '../features/groups/member-profile-modal';
import { InviteModal } from '../features/groups/invite-modal';
import { CreateJoinGroupModal } from '../features/groups/create-join-modal';
import { DirectChatPanel } from '../features/social/direct-chat-panel';
import {
  CUSTOM_SWATCHES,
  fileToDataUrl,
  loadGroupCustomization,
  loadProfileCustomization,
  saveGroupCustomization,
  type GroupCustomization,
  type ProfileCustomization,
} from '../lib/customization-store';
import socialStyles from '../features/social/social.module.css';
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
import type { GroupSummary } from '@circleup/generated/web/groups/v1/groups_pb';
import type { ActivitySection } from '@circleup/circles';

type WorkspaceView = NotificationTargetView | 'activity' | 'chat' | 'members' | 'dm';

export interface PreloadedWebWorkspaceData {
  userId: string;
  userName: string;
  groups: GroupSummary[];
  social: WebSocialSnapshot;
  unreadCount: number;
}

const paths = {
  profile: 'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  compass: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm4.24-14.24-2.12 6.36-6.36 2.12 2.12-6.36 6.36-2.12Z',
  at: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm4 0v1a3 3 0 0 0 6 0v-5a10 10 0 1 0-4 8',
  hash: 'M10 3 8 21m8-18-2 18M4 9h16M3 15h16',
  overview: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  members: 'M15 20v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2m18 0v-2a4 4 0 0 0-3-4m-5-6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm3-4a4 4 0 0 1 0 8',
  activity: 'M3 12h4l3-7 4 14 3-7h4',
  pin: 'M19 10c0 4-7 10-7 10S5 14 5 10a7 7 0 0 1 14 0Zm-7-2a2 2 0 1 0 0 4 2 2 0 0 0 0-4Z',
  speaker: 'M4 9h4l4-4v14l-4-4H4zm12 0q3 3 0 6m3-9q6 6 0 12',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9Zm-4.27 13a2 2 0 0 1-3.46 0',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z',
  plus: 'M12 5v14M5 12h14',
  check: 'm5 12 5 5L20 7',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M6 18 18 6',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm11-3v6m3-3h-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
  settings: 'M10 3h4l1 3 3 1 3-1 1 3-2 2v3l2 2-2 3-3-1-2 1-1 3h-4l-1-3-3-1-3 1-1-3 2-2v-3L2 9l2-3 3 1 2-1zm5 9a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  calendar: 'M4 6h16v14H4zM8 4v4m8-4v4M4 10h16',
  photos: 'M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4M15 8h.01',
  wallet: 'M4 6h16v13H4zM4 10h16m-6 5h3',
};

function Icon({ name, size = 18 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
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

function shortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.valueOf())) return '';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const VIEW_TITLES: Record<WorkspaceView, string> = {
  messages: 'Discover',
  dm: 'Direct Message',
  chat: 'Chat',
  members: 'Members',
  groups: 'Overview',
  activity: 'Group activity',
  location: 'Map',
  calls: 'Group call',
  notifications: 'Notifications',
  guardian: 'Guardian & Consent',
  safety: 'Safety and privacy',
  account: 'Profile settings',
};

export function MemberWorkspace({
  email,
  initialData,
  onSignOut,
}: {
  email: string;
  initialData?: PreloadedWebWorkspaceData;
  onSignOut: () => void;
}) {
  const [navigationOpen, setNavigationOpen] = useState(true);
  const [menuScope, setMenuScope] = useState<'home' | 'group'>('home');
  const [view, setView] = useState<WorkspaceView>('messages');
  const [selectedGroupId, setSelectedGroupId] = useState(
    () => initialData?.groups[0]?.groupId ?? '',
  );
  const [selectedGroupName, setSelectedGroupName] = useState(
    () => initialData?.groups[0]?.name ?? '',
  );
  const [groups, setGroups] = useState<GroupSummary[]>(() => initialData?.groups ?? []);
  const [activitySection, setActivitySection] = useState<ActivitySection>('Events');
  const [search, setSearch] = useState('');
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState(() => initialData?.userName || email || 'You');
  const [currentUserId, setCurrentUserId] = useState(() => initialData?.userId ?? '');
  const [unreadCount, setUnreadCount] = useState(() => initialData?.unreadCount ?? 0);
  const [incomingCall, setIncomingCall] = useState<IncomingCallEvent>();
  const [autoJoinCallId, setAutoJoinCallId] = useState<string>();

  // Social / DMs / Modals
  const [social, setSocial] = useState<WebSocialSnapshot>(
    () => initialData?.social ?? { friends: [], incoming: [], outgoing: [] },
  );
  const [activeDm, setActiveDm] = useState<{ peerId: string; peerName: string }>();
  const [profileTarget, setProfileTarget] = useState<WebProfileTarget>();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [createJoinOpen, setCreateJoinOpen] = useState(false);
  const [groupIconOpen, setGroupIconOpen] = useState(false);
  const [profileCustom, setProfileCustom] = useState<ProfileCustomization>({});
  const [groupCustomMap, setGroupCustomMap] = useState<Record<string, GroupCustomization>>({});
  const [addFriendOpen, setAddFriendOpen] = useState(false);
  const groupIconDialogRef = useRef<HTMLDialogElement>(null);
  const [friendEmail, setFriendEmail] = useState('');
  const [friendBusy, setFriendBusy] = useState(false);
  const [friendError, setFriendError] = useState('');
  const [friendNotice, setFriendNotice] = useState('');

  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const settingsDialog = useRef<HTMLDialogElement>(null);

  const config = useEffectiveConfig();
  const locationEnabled = config.isFeatureEnabled('location', true);
  const callsEnabled = config.isFeatureEnabled('calls', true);
  const maxSharingSeconds = config.getInt('location.maxSharingSeconds', 86_400);
  const maxCallParticipants = config.getInt('calls.maxParticipants', 8);
  const maxCallDurationSeconds = config.getInt('calls.maxDurationSeconds', 3600);

  const selectGroup = useCallback((groupId: string, groupName: string) => {
    setSelectedGroupId(groupId);
    setSelectedGroupName(groupName);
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

  const openActivity = (section: ActivitySection) => {
    setActivitySection(section);
    navigate('activity');
  };

  const openDm = useCallback(
    (peerId: string, peerName: string) => {
      setActiveDm({ peerId, peerName });
      setView('dm');
      closeNavigation();
    },
    [closeNavigation],
  );

  const loadSocial = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await groupsClient.listSocialOverview({}, { signal });
      if (!signal?.aborted) {
        setSocial({
          friends: [...res.friends],
          incoming: [...res.incoming],
          outgoing: [...res.outgoing],
        });
      }
    } catch {
      // Ignore transient refresh error.
    }
  }, []);

  const refreshGroups = useCallback(
    async (selectId?: string, selectName?: string) => {
      const res = await groupsClient.listMyGroups({ page: { limit: 50 } });
      setGroups(res.groups);
      if (selectId) {
        const match = res.groups.find(g => g.groupId === selectId);
        selectGroup(selectId, match?.name || selectName || '');
        setMenuScope('group');
      }
    },
    [selectGroup],
  );

  useEffect(() => {
    const controller = new AbortController();
    if (!initialData) {
      identityClient
        .getMe({}, { signal: controller.signal })
        .then(account => {
          if (account.userId) setCurrentUserId(account.userId);
          setProfileName(account.displayName || account.email);
        })
        .catch(() => undefined);
      notificationsClient
        .getUnreadCount({}, { signal: controller.signal })
        .then(res => setUnreadCount(res.unreadCount))
        .catch(() => undefined);
      groupsClient
        .listMyGroups({ page: { limit: 50 } }, { signal: controller.signal })
        .then(res => {
          setGroups(res.groups);
          if (!selectedGroupId && res.groups[0]) {
            selectGroup(res.groups[0].groupId, res.groups[0].name);
          }
        })
        .catch(() => undefined);
    }
    void loadSocial(controller.signal);
    const timer = setInterval(() => void loadSocial(controller.signal), 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submitFriendByEmail() {
    const trimmed = friendEmail.trim();
    if (!trimmed || friendBusy) return;
    setFriendBusy(true);
    setFriendError('');
    setFriendNotice('');
    try {
      const res = await groupsClient.sendFriendRequest({ email: trimmed });
      setFriendEmail('');
      setFriendNotice(
        res.status === 'accepted'
          ? `${res.displayName || 'User'} added to Direct Messages!`
          : `Friend request sent to ${res.displayName || trimmed}.`,
      );
      await loadSocial();
    } catch (reason) {
      setFriendError(ConnectError.from(reason).rawMessage || 'Unable to send request.');
    } finally {
      setFriendBusy(false);
    }
  }

  async function respondIncoming(requestId: string, accept: boolean) {
    if (friendBusy) return;
    setFriendBusy(true);
    try {
      await groupsClient.respondFriendRequest({ requestId, accept });
      await loadSocial();
    } catch {
      // ignore
    } finally {
      setFriendBusy(false);
    }
  }

  async function cancelOutgoing(requestId: string) {
    if (friendBusy) return;
    setFriendBusy(true);
    try {
      await groupsClient.cancelFriendRequest({ requestId });
      await loadSocial();
    } catch {
      // ignore
    } finally {
      setFriendBusy(false);
    }
  }

  useEffect(() => {
    if (!currentUserId) return;
    setProfileCustom(loadProfileCustomization(currentUserId));
  }, [currentUserId]);

  useEffect(() => {
    const map: Record<string, GroupCustomization> = {};
    for (const g of groups) map[g.groupId] = loadGroupCustomization(g.groupId);
    setGroupCustomMap(map);
  }, [groups]);

  useEffect(() => {
    const d = groupIconDialogRef.current;
    if (!d) return;
    if (groupIconOpen && !d.open) d.showModal();
    if (!groupIconOpen && d.open) d.close();
  }, [groupIconOpen]);

  async function handleGroupIconUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedGroupId) return;
    const dataUrl = await fileToDataUrl(file);
    const next: GroupCustomization = {
      ...(groupCustomMap[selectedGroupId] ?? {}),
      iconDataUrl: dataUrl,
    };
    setGroupCustomMap(prev => ({ ...prev, [selectedGroupId]: next }));
    saveGroupCustomization(selectedGroupId, next);
  }

  function setGroupIconColor(hex: string) {
    if (!selectedGroupId) return;
    const next: GroupCustomization = {
      ...(groupCustomMap[selectedGroupId] ?? {}),
      iconColor: hex,
    };
    setGroupCustomMap(prev => ({ ...prev, [selectedGroupId]: next }));
    saveGroupCustomization(selectedGroupId, next);
  }

  function clearGroupIcon() {
    if (!selectedGroupId) return;
    const next: GroupCustomization = {
      ...(groupCustomMap[selectedGroupId] ?? {}),
      iconDataUrl: undefined,
    };
    setGroupCustomMap(prev => ({ ...prev, [selectedGroupId]: next }));
    saveGroupCustomization(selectedGroupId, next);
  }

  const showingHome = menuScope === 'home' || !selectedGroupId;
  const activeGroup = groups.find(g => g.groupId === selectedGroupId);
  const homeBadge = social.incoming.length + unreadCount;
  const q = search.trim().toLowerCase();

  const filteredFriends = social.friends.filter(
    f =>
      !q ||
      f.displayName.toLowerCase().includes(q) ||
      f.lastMessage.toLowerCase().includes(q),
  );
  const filteredGroups = groups.filter(g => !q || g.name.toLowerCase().includes(q));

  const groupTools: {
    label: string;
    icon: keyof typeof paths;
    view: WorkspaceView;
    section?: ActivitySection;
  }[] = [
    { label: 'Overview', icon: 'overview', view: 'groups' },
    { label: 'Members', icon: 'members', view: 'members' },
    { label: 'Events', icon: 'calendar', view: 'activity', section: 'Events' },
    { label: 'Map', icon: 'pin', view: 'location' },
    { label: 'Album', icon: 'photos', view: 'activity', section: 'Photos' },
    { label: 'Expenses', icon: 'wallet', view: 'activity', section: 'Expenses' },
    { label: 'Polls', icon: 'activity', view: 'activity', section: 'Polls' },
  ];

  const headerTitle =
    view === 'dm' && activeDm
      ? activeDm.peerName
      : view === 'activity'
        ? activitySection === 'Photos'
          ? 'Album'
          : activitySection
        : VIEW_TITLES[view];

  const headerSubtitle =
    view === 'dm'
      ? 'Direct Message'
      : ['chat', 'members', 'groups', 'activity', 'location', 'calls'].includes(view) &&
          (activeGroup?.name || selectedGroupName)
        ? activeGroup?.name || selectedGroupName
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
            closeNavigation();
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
        {/* Far-left Discord Server Rail (#1E1F22) */}
        <nav className={styles.circleRail} aria-label="Groups">
          <button
            type="button"
            onClick={() => {
              setMenuScope('home');
              setActiveDm(undefined);
              setView('messages');
            }}
            className={`${styles.circleTile} ${styles.circleHome}`}
            aria-label="Discover and direct messages"
            aria-current={showingHome ? 'page' : undefined}
            title="Discover"
          >
            <Icon name="compass" size={22} />
            {homeBadge > 0 && (
              <span className={styles.railBadge} aria-label="Notifications and requests">
                {homeBadge > 9 ? '9+' : homeBadge}
              </span>
            )}
          </button>
          <span className={styles.circleRailDivider} aria-hidden="true" />
          {groups.map(group => {
            const gCustom = groupCustomMap[group.groupId];
            return (
              <button
                key={group.groupId}
                type="button"
                className={styles.circleTile}
                style={{
                  background: gCustom?.iconColor || undefined,
                  overflow: 'hidden',
                }}
                aria-label={group.name}
                title={group.name}
                aria-current={!showingHome && selectedGroupId === group.groupId ? 'page' : undefined}
                onClick={() => {
                  selectGroup(group.groupId, group.name);
                  setMenuScope('group');
                  setView('chat');
                }}
              >
                {gCustom?.iconDataUrl ? (
                  <img
                    src={gCustom.iconDataUrl}
                    alt=""
                    style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                  />
                ) : (
                  getInitials(group.name)
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setCreateJoinOpen(true)}
            className={`${styles.circleTile} ${styles.createCircle}`}
            aria-label="Create or join a group"
            title="Create or join a group"
          >
            <Icon name="plus" />
          </button>
        </nav>

        {/* Rounded Channel / Discover Panel (#2B2D31) */}
        <div className={styles.channelSidebar}>
          <header className={styles.channelHeading}>
            <strong>{showingHome ? 'Discover' : selectedGroupName || 'Circle'}</strong>
            {!showingHome && selectedGroupId && (
              <button
                type="button"
                className={styles.iconButton}
                aria-label="Set group icon"
                title="Set group icon"
                onClick={() => setGroupIconOpen(true)}
              >
                <Icon name="photos" size={16} />
              </button>
            )}
            {!showingHome && selectedGroupId && (
              <button
                type="button"
                className={styles.iconButton}
                style={{ color: 'var(--green)' }}
                aria-label="Invite people to this group"
                title="Invite people"
                onClick={() => setInviteOpen(true)}
              >
                <Icon name="plus" size={18} />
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
            aria-label={showingHome ? 'Discover and direct messages' : 'Group channels'}
          >
            <div className={styles.dmSearchWrap}>
              <Icon name="search" size={15} />
              <input
                aria-label={showingHome ? 'Search DMs and circles' : 'Search channels'}
                placeholder={showingHome ? 'Search DMs & circles…' : 'Search channels…'}
                value={search}
                onChange={event => setSearch(event.target.value)}
              />
              {showingHome && (
                <button
                  type="button"
                  className={styles.iconButton}
                  style={{ width: 28, minHeight: 28, color: addFriendOpen ? '#bcc2ff' : undefined }}
                  aria-label="Add friend"
                  title="Add friend"
                  aria-expanded={addFriendOpen}
                  onClick={() => {
                    setAddFriendOpen(v => !v);
                    setFriendError('');
                    setFriendNotice('');
                  }}
                >
                  <Icon name="userPlus" size={16} />
                </button>
              )}
            </div>

            {showingHome ? (
              <>
                {addFriendOpen && (
                  <div className={styles.addFriendBox}>
                    <strong>Add Friend</strong>
                    <small>Send a friend request by registered email.</small>
                    <input
                      className={styles.groupInput}
                      type="email"
                      placeholder="friend@example.com"
                      value={friendEmail}
                      onChange={e => setFriendEmail(e.target.value)}
                    />
                    {friendError && (
                      <small style={{ color: '#ffb4b6' }}>{friendError}</small>
                    )}
                    {friendNotice && (
                      <small style={{ color: '#5fd18b' }}>{friendNotice}</small>
                    )}
                    <button
                      type="button"
                      disabled={friendBusy || !friendEmail.trim()}
                      onClick={() => void submitFriendByEmail()}
                    >
                      {friendBusy ? 'Sending…' : 'Send Friend Request'}
                    </button>
                  </div>
                )}

                {(social.incoming.length > 0 || social.outgoing.length > 0) && (
                  <>
                    <h2 className={styles.railSection}>
                      FRIEND REQUESTS · {social.incoming.length + social.outgoing.length}
                    </h2>
                    {social.incoming.map(req => (
                      <div key={req.friendshipId} className={styles.memberRow} style={{ background: 'var(--bg-user)', borderRadius: 8, marginBottom: 4 }}>
                        <span className={styles.avatar} aria-hidden="true">
                          {getInitials(req.displayName)}
                        </span>
                        <div className={styles.dmRowText}>
                          <strong>{req.displayName}</strong>
                          <small>Incoming request</small>
                        </div>
                        <button
                          type="button"
                          className={styles.iconButton}
                          style={{ width: 28, minHeight: 28, background: 'var(--green)', color: '#1e1f22' }}
                          aria-label={`Accept ${req.displayName}`}
                          onClick={() => void respondIncoming(req.friendshipId, true)}
                        >
                          <Icon name="check" size={14} />
                        </button>
                        <button
                          type="button"
                          className={styles.iconButton}
                          style={{ width: 28, minHeight: 28, background: 'var(--bg-selected)' }}
                          aria-label={`Decline ${req.displayName}`}
                          onClick={() => void respondIncoming(req.friendshipId, false)}
                        >
                          <Icon name="close" size={14} />
                        </button>
                      </div>
                    ))}
                    {social.outgoing.map(req => (
                      <div key={req.friendshipId} className={styles.memberRow} style={{ background: 'var(--bg-user)', borderRadius: 8, marginBottom: 4 }}>
                        <span className={styles.avatar} aria-hidden="true">
                          {getInitials(req.displayName)}
                        </span>
                        <div className={styles.dmRowText}>
                          <strong>{req.displayName}</strong>
                          <small>Pending · Sent</small>
                        </div>
                        <button
                          type="button"
                          className={styles.iconButton}
                          style={{ width: 28, minHeight: 28, background: 'var(--bg-selected)' }}
                          aria-label={`Cancel request to ${req.displayName}`}
                          onClick={() => void cancelOutgoing(req.friendshipId)}
                        >
                          <Icon name="close" size={14} />
                        </button>
                      </div>
                    ))}
                  </>
                )}

                <h2 className={styles.railSection}>
                  DIRECT MESSAGES · {filteredFriends.length}
                </h2>
                {filteredFriends.map(f => {
                  const preview = f.lastMessage
                    ? (f.lastSenderId === currentUserId ? 'You: ' : '') + f.lastMessage
                    : 'Click to start a private chat';
                  return (
                    <button
                      key={f.friendshipId}
                      type="button"
                      className={`${styles.channelRow} ${styles.dmRow}`}
                      aria-current={view === 'dm' && activeDm?.peerId === f.userId ? 'page' : undefined}
                      onClick={() => openDm(f.userId, f.displayName)}
                    >
                      <span className={styles.avatar} aria-hidden="true">
                        {getInitials(f.displayName)}
                        <i className={styles.onlineDot} />
                      </span>
                      <span className={styles.dmRowText}>
                        <span style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                          <strong>{f.displayName}</strong>
                          {f.lastMessageAt && <small>{shortTime(f.lastMessageAt)}</small>}
                        </span>
                        <small>{preview}</small>
                      </span>
                    </button>
                  );
                })}
                {!filteredFriends.length && (
                  <p>
                    {q ? 'No matching friends.' : 'No direct messages yet. Add a friend to start chatting.'}
                  </p>
                )}
              </>
            ) : (
              <>
                <h2 className={styles.railSection}>CHANNEL</h2>
                {(!q || 'chat'.includes(q)) && (
                  <button
                    type="button"
                    className={styles.channelRow}
                    aria-current={view === 'chat' ? 'page' : undefined}
                    onClick={() => navigate('chat')}
                  >
                    <Icon name="hash" size={17} />
                    <span>Chat</span>
                  </button>
                )}

                <h2 className={styles.railSection}>CIRCLE TOOLS</h2>
                {groupTools
                  .filter(item => !q || item.label.toLowerCase().includes(q))
                  .map(item => (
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

                <h2 className={styles.railSection}>VOICE</h2>
                {(!q || 'group call'.includes(q)) && (
                  <div className={styles.voiceChannel}>
                    <button
                      type="button"
                      className={styles.channelRow}
                      aria-label="Group call"
                      aria-current={view === 'calls' ? 'page' : undefined}
                      onClick={() => navigate('calls')}
                    >
                      <Icon name="speaker" size={17} />
                      <span>Group call</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </nav>
        </div>

        {/* Floating bottom User Dock (Bell, Shield, Settings Gear) */}
        <div className={styles.userDock} style={{ cursor: 'default' }}>
          <span
            className={styles.avatar}
            style={{ background: profileCustom.avatarColor || undefined, overflow: 'hidden' }}
            aria-hidden="true"
          >
            {profileCustom.avatarDataUrl ? (
              <img
                src={profileCustom.avatarDataUrl}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : profileName ? (
              getInitials(profileName)
            ) : (
              'C'
            )}
            <i className={styles.onlineDot} />
          </span>
          <div className={styles.userMetaText} style={{ flex: 1 }}>
            <strong title={profileName}>{profileName}</strong>
            <small>{profileCustom.statusText?.trim() || 'Online'}</small>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Notifications"
            title="Notifications"
            style={{ position: 'relative' }}
            onClick={() => navigate('notifications')}
          >
            <Icon name="bell" size={17} />
            {unreadCount > 0 && (
              <span className={styles.railBadge} style={{ right: 0, top: 0, bottom: 'auto' }}>
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Guardian"
            title="Guardian"
            onClick={() => navigate('guardian')}
          >
            <Icon name="shield" size={17} />
          </button>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Profile settings"
            title="Profile settings"
            onClick={() => {
              closeNavigation();
              setProfileOpen(true);
              settingsDialog.current?.showModal();
            }}
          >
            <Icon name="settings" size={17} />
          </button>
        </div>
      </aside>

      {/* Modals */}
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
        {profileOpen && (
          <AccountPanel
            onSignOut={onSignOut}
            onProfileChange={(nextName, nextCustom) => {
              if (nextName) setProfileName(nextName);
              if (nextCustom) setProfileCustom(nextCustom);
            }}
          />
        )}
      </dialog>

      <dialog
        ref={groupIconDialogRef}
        className={socialStyles.dialog}
        onClose={() => setGroupIconOpen(false)}
        onClick={e => {
          if (e.target === groupIconDialogRef.current) setGroupIconOpen(false);
        }}
      >
        <div className={socialStyles.modalHeader}>
          <h2>Group Server Icon</h2>
          <button
            type="button"
            className={socialStyles.closeBtn}
            aria-label="Close"
            onClick={() => setGroupIconOpen(false)}
          >
            ✕
          </button>
        </div>
        <div className={socialStyles.modalBody}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 60,
                height: 60,
                borderRadius: 18,
                background: groupCustomMap[selectedGroupId]?.iconColor || 'var(--accent)',
                overflow: 'hidden',
                display: 'grid',
                placeItems: 'center',
                color: '#fff',
                fontWeight: 700,
                fontSize: 20,
              }}
            >
              {groupCustomMap[selectedGroupId]?.iconDataUrl ? (
                <img
                  src={groupCustomMap[selectedGroupId]!.iconDataUrl}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              ) : (
                getInitials(selectedGroupName || 'G')
              )}
            </div>
            <div style={{ display: 'grid', gap: 6, flex: 1 }}>
              <label className={socialStyles.primaryBtn} style={{ cursor: 'pointer' }}>
                {groupCustomMap[selectedGroupId]?.iconDataUrl ? 'Change icon' : 'Upload icon'}
                <input type="file" accept="image/*" hidden onChange={e => void handleGroupIconUpload(e)} />
              </label>
              {groupCustomMap[selectedGroupId]?.iconDataUrl && (
                <button type="button" className={socialStyles.dangerBtn} onClick={clearGroupIcon}>
                  Remove image
                </button>
              )}
            </div>
          </div>
          <span className={socialStyles.sectionLabel}>Icon color</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {CUSTOM_SWATCHES.map(hex => {
              const selected =
                (groupCustomMap[selectedGroupId]?.iconColor || '').toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setGroupIconColor(hex)}
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: '50%',
                    background: hex,
                    border: selected ? '2px solid #fff' : '2px solid transparent',
                    cursor: 'pointer',
                  }}
                />
              );
            })}
          </div>
        </div>
      </dialog>

      <MemberProfileModal
        member={profileTarget}
        social={social}
        onClose={() => setProfileTarget(undefined)}
        onSocialChanged={loadSocial}
        onOpenDm={openDm}
      />

      <InviteModal
        visible={inviteOpen}
        groupId={selectedGroupId}
        groupName={selectedGroupName || 'Group'}
        friends={social.friends}
        onClose={() => setInviteOpen(false)}
        onDmSent={() => void loadSocial()}
      />

      <CreateJoinGroupModal
        visible={createJoinOpen}
        onClose={() => setCreateJoinOpen(false)}
        onSuccess={(groupId, groupName) => refreshGroups(groupId, groupName)}
      />

      {/* Main Content Stage (clean header — no call or settings redirect buttons) */}
      <main className={styles.conversationStage}>
        <header className={`${styles.conversationHeader} ${view === 'messages' ? styles.blankHeader : ''}`}>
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
          {view !== 'messages' && (
            <>
              {view === 'dm' && <Icon name="at" size={19} />}
              {view === 'chat' && <Icon name="hash" size={19} />}
              {view === 'members' && <Icon name="members" size={19} />}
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
              {view === 'dm' && activeDm && (
                <button
                  type="button"
                  className={styles.iconButton}
                  aria-label={`View ${activeDm.peerName}'s profile`}
                  title="View profile"
                  onClick={() =>
                    setProfileTarget({ userId: activeDm.peerId, displayName: activeDm.peerName, isMe: false })
                  }
                >
                  <Icon name="profile" size={18} />
                </button>
              )}
            </>
          )}
        </header>

        <div className={styles.stageBody}>
          <div className={styles.stageContent}>
            {view === 'account' ? (
              <AccountPanel onSignOut={onSignOut} onProfileChange={setProfileName} />
            ) : view === 'safety' ? (
              <SafetyPanel />
            ) : view === 'dm' && activeDm ? (
              <DirectChatPanel
                key={activeDm.peerId}
                peerId={activeDm.peerId}
                peerName={activeDm.peerName}
                onMessageSent={() => void loadSocial()}
                onPressProfile={target => setProfileTarget(target)}
              />
            ) : view === 'chat' ? (
              <GroupChatPanel
                key={selectedGroupId}
                groupId={selectedGroupId}
                groupName={activeGroup?.name || selectedGroupName}
                onPressProfile={target => setProfileTarget(target)}
              />
            ) : view === 'members' ? (
              <MembersPanel
                groupId={selectedGroupId}
                currentUserId={currentUserId}
                onSelectMember={target => setProfileTarget(target)}
              />
            ) : view === 'groups' ? (
              <GroupsPanel
                selectedGroupId={selectedGroupId}
                onSelectGroup={selectGroup}
                onGroupsChange={setGroups}
                onOpenDialog={() => setCreateJoinOpen(true)}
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
                currentUserId={currentUserId}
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
                    selectGroup(groupId, groups.find(g => g.groupId === groupId)?.name ?? '');
                  }
                  if (section) setActivitySection(section);
                  navigate(next);
                }}
              />
            ) : view === 'guardian' ? (
              <GuardianPanel />
            ) : null}
          </div>
        </div>
      </main>
    </div>
  );
}

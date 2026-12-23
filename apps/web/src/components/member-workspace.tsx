'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './member-workspace.module.css';
import { GroupActivity } from '../features/groups/activity';
import { AccountPanel } from '../features/users/account-panel';
import { SafetyPanel } from '../features/users/safety-panel';

const paths = {
  Chat: 'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l1.8-3.6A8.5 8.5 0 1 1 21 11.5Z',
  plus: 'M12 5v14M5 12h14',
  menu: 'M4 6h16M4 12h16M4 18h16',
  close: 'm6 6 12 12M6 18 18 6',
  userPlus: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2m8-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm11-3v6m3-3h-6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm10 2-4.35-4.35',
};

function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

export function MemberWorkspace({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [view, setView] = useState<'messages' | 'groups' | 'account' | 'safety'>('messages');
  const navigationTrigger = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  function closeNavigation() {
    setNavigationOpen(false);
    navigationTrigger.current?.focus();
  }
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

  return <div className={styles.messenger}>
    {navigationOpen && <button type="button" className={styles.navigationShade} aria-label="Close navigation" tabIndex={-1} onClick={closeNavigation} />}
    <aside className={`${styles.serverNavigation} ${navigationOpen ? styles.navigationOpen : ''}`} id="circle-navigation" aria-label="CircleUp navigation">
      <nav className={styles.circleRail} aria-label="Groups">
        <button type="button" onClick={() => { setView('messages'); closeNavigation(); }} className={styles.circleTile} aria-label="Direct Messages" aria-current={view === 'messages' ? 'page' : undefined} title="Direct Messages">
          <Icon name="Chat" size={21} />
        </button>
        <span className={styles.circleRailDivider} aria-hidden="true" />
        <button type="button" className={`${styles.circleTile} ${styles.createCircle}`} disabled aria-label="New group (coming later)" title="Group creation is not available yet">
          <Icon name="plus" />
        </button>
      </nav>
      <div className={styles.channelSidebar}>
        <header className={styles.channelHeading}>
          <strong>Messages</strong>
          <button type="button" className={styles.iconButton} disabled aria-label="Add friend (coming later)" title="Friend requests are not available yet"><Icon name="userPlus" size={17} /></button>
          <button ref={closeButton} type="button" className={`${styles.iconButton} ${styles.closeNavigation}`} aria-label="Close navigation" onClick={closeNavigation}><Icon name="close" /></button>
        </header>
        <div className={styles.channelList}>
          <div className={styles.dmSearchWrap}>
            <Icon name="search" size={15} />
            <input disabled aria-label="Search direct messages (coming later)" placeholder="Search" />
          </div>
          <button type="button" className={styles.sidebarLink} aria-current={view === 'groups' ? 'page' : undefined} onClick={() => { setView('groups'); closeNavigation(); }}>Group activity</button>
          <h2 className={styles.railSection}>Direct Messages</h2>
          <p>Direct messaging will appear here when it is available.</p>
          <button type="button" className={styles.sidebarLink} aria-current={view === 'safety' ? 'page' : undefined} onClick={() => { setView('safety'); closeNavigation(); }}>Safety and privacy</button>
        </div>
      </div>
      <button type="button" className={styles.userDock} aria-label="My account" aria-current={view === 'account' ? 'page' : undefined} onClick={() => { setView('account'); closeNavigation(); }}>
        <div className={styles.avatar}>{email ? email.charAt(0).toUpperCase() : 'C'}</div>
        <div className={styles.userMetaText}>
          <strong title={email || 'Your account'}>{email || 'Your account'}</strong>
          <small>Signed in</small>
        </div>
      </button>
    </aside>
    <main className={styles.conversationStage}>
      <header className={styles.conversationHeader}>
        <button ref={navigationTrigger} type="button" className={`${styles.iconButton} ${styles.mobileBack}`} aria-label="Open navigation" aria-expanded={navigationOpen} aria-controls="circle-navigation" onClick={() => setNavigationOpen(true)}>
          <Icon name="menu" />
        </button>
        {view === 'messages' && <Icon name="Chat" size={20} />}
        <strong>{view === 'groups' ? 'Groups' : view === 'account' ? 'My account' : view === 'safety' ? 'Safety and privacy' : 'Direct Messages'}</strong>
      </header>
      {view === 'groups' ? <GroupActivity /> : view === 'account' ? <AccountPanel onSignOut={onSignOut} /> : view === 'safety' ? <SafetyPanel /> : <div className={styles.workspaceEmpty}>
        <span className={styles.emptyIcon}><Icon name="Chat" size={30} /></span>
        <h1>Your conversations</h1>
        <p role="status">Your account is active. Open Group activity for expenses, events, polls and photos.</p>
      </div>}
    </main>
  </div>;
}

'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RulesPanel, PlacesPanel } from './settings-panels';
import { identity, session } from './grpc';
import { errorMessage } from './ui';
import { Dashboard, AuditPanel } from './audit-panel';
import { DirectoryPanel } from './directory-panel';
import { UsersPanel, GroupsPanel } from './operations-panel';
import { ReportsPanel } from './reports-panel';

const pages = ['Overview', 'Users', 'Groups', 'Regions', 'Organizations', 'Reports', 'Rules', 'Places', 'Audit log'] as const;
type Page = typeof pages[number];
type Account = Awaited<ReturnType<typeof identity.getMe>>;

function Brand() {
  return <div className="brand"><svg width="30" height="30" viewBox="0 0 1024 1024" aria-hidden="true"><g transform="translate(512 512) scale(1.25) translate(-476 -512)"><path d="M 672.14 672.14 A 242 242 0 1 1 672.14 351.86" fill="none" stroke="currentColor" strokeWidth="64" strokeLinecap="round"/><path d="M 556.07 645.28 A 144 144 0 1 1 603.30 417.66" fill="none" stroke="currentColor" strokeWidth="34" strokeLinecap="round"/><circle cx="611" cy="611" r="26" fill="currentColor"/></g></svg><span>CircleUp <small>Admin</small></span></div>;
}

let renewal: Promise<boolean> | undefined;
function restore(): Promise<boolean> {
  if (!renewal) {
    const refresh = async () => (await session.renew({})).signedIn;
    const run = async () => navigator.locks ? await navigator.locks.request('circleup-session-renewal', refresh) : await refresh();
    renewal = run().finally(() => { renewal = undefined; });
  }
  return renewal;
}

export function AdminPortal() {
  const [account, setAccount] = useState<Account>();
  const [page, setPage] = useState<Page>('Overview');
  const [pending, setPending] = useState(true);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const fetchAccount = useCallback(() => identity.getMe({}), []);

  useEffect(() => {
    let active = true;
    restore().then(signedIn => signedIn ? fetchAccount() : undefined).then(value => { if (active) setAccount(value); }).catch(reason => { if (active) setError(errorMessage(reason)); }).finally(() => { if (active) setPending(false); });
    return () => { active = false; };
  }, [fetchAccount]);

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setPending(true); setError('');
    try {
      await session.signIn({ email: String(data.get('email')), password: String(data.get('password')) });
      setAccount(await fetchAccount());
    } catch (reason) { setError(errorMessage(reason)); }
    finally { setPending(false); }
  }

  async function signOut() {
    setPending(true); setError('');
    try { await session.signOut({}); setAccount(undefined); setPage('Overview'); }
    catch (reason) { setError(errorMessage(reason)); }
    finally { setPending(false); }
  }

  const privileged = account?.accountRole === 'ADMIN' || account?.accountRole === 'MODERATOR';
  if (!account || !privileged) return <main className="auth-page"><section className="auth-panel">
    <Brand />
    <h1>{account ? 'Access restricted' : 'Sign in to administration'}</h1>
    {error && <p className="notice error" role="alert">{error}</p>}
    {account ? <><p>Your account does not have an administrator or moderator role.</p><button disabled={pending} onClick={signOut}>Sign out</button></> : <form className="stack" onSubmit={signIn}>
      <label>Email address<input name="email" type="email" autoComplete="email" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
      <button disabled={pending}>{pending ? 'Checking session…' : 'Sign in'}</button>
    </form>}
  </section></main>;

  const canWrite = account.accountRole === 'ADMIN';
  return <div className="portal">
    <aside className={`sidebar ${menuOpen ? 'open' : ''}`}><Brand /><nav aria-label="Administration">{pages.filter(p=>canWrite||p!=='Rules').map(item => <button type="button" key={item} className={page === item ? 'nav-item selected' : 'nav-item'} aria-current={page === item ? 'page' : undefined} onClick={() => { setPage(item); setMenuOpen(false); }}>{item}</button>)}</nav>
      <div className="sidebar-account"><span className="account-avatar" aria-hidden="true">{(account.displayName || account.email).charAt(0).toUpperCase()}</span><div><strong>{account.displayName || account.email}</strong><small>{account.accountRole.toLowerCase()}</small></div><button className="secondary" onClick={signOut} disabled={pending}>Sign out</button></div>
    </aside>
    <main className="main-content"><header className="topbar"><button className="secondary mobile-menu" onClick={() => setMenuOpen(value => !value)} aria-expanded={menuOpen}>Menu</button><span>Administration</span><span className="topbar-account">{account.email}</span></header>
      <div className="content"><header className="page-title"><h1>{page}</h1><p>{({ Rules: 'Inspect effective rules, manage feature access and restore versions.', Places: 'Find recommendations by distance and manage their details.', Overview: 'Monitor platform activity and account status.', Users: 'Review accounts, roles and access.', Groups: 'Inspect group ownership and membership.', Regions: 'Manage regional directories.', Organizations: 'Manage organizations and their regional assignments.', Reports: 'Review reported content and record moderation decisions.', 'Audit log': 'Inspect recorded administrative activity.' })[page]}</p></header>
        {error && <p className="notice error" role="alert">{error}</p>}
        {page==='Rules'&&canWrite&&<RulesPanel/>}
        {page==='Places'&&<PlacesPanel canWrite={canWrite}/>}
        {page === 'Overview' && <Dashboard />}
        {page === 'Users' && <UsersPanel canWrite={canWrite} />}
        {page === 'Groups' && <GroupsPanel canWrite={canWrite} />}
        {page === 'Regions' && <DirectoryPanel key="regions" kind="regions" canWrite={canWrite} />}
        {page === 'Organizations' && <DirectoryPanel key="organizations" kind="organizations" canWrite={canWrite} />}
        {page === 'Reports' && <ReportsPanel />}
        {page === 'Audit log' && <AuditPanel />}
      </div>
    </main>
  </div>;
}

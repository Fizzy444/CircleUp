'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { audit, directory, operations } from './grpc';
import { errorMessage, formatDate, Pagination, RemoteState, Status, Table, usePage, useRemote } from './ui';
import { GuardianPreferences } from './guardian-preferences';

export function UsersPanel({ canWrite }: { canWrite: boolean }) {
  const page = usePage();
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<string>();
  const load = useCallback((signal: AbortSignal) => directory.listAdminUsers({ role: role || undefined, status: status || undefined, page: { limit: 20, cursor: page.cursor } }, { signal }), [role, status, page.cursor]);
  const { data, error, reload } = useRemote(load);
  return <>
    <div className="filter-bar"><label>Role<select value={role} onChange={event => { setRole(event.target.value); page.reset(); }}><option value="">All roles</option><option>USER</option><option>ADMIN</option><option>MODERATOR</option></select></label><label>Status<select value={status} onChange={event => { setStatus(event.target.value); page.reset(); }}><option value="">All statuses</option><option>ACTIVE</option><option>PENDING</option><option>SUSPENDED</option><option>DELETED</option></select></label></div>
    {data ? <><Table headings={['Account', 'Role', 'Status', 'Joined', 'Action']} rows={data.users.map(user => ({ key: user.userId, cells: [<><strong>{user.displayName || 'Unnamed user'}</strong><small>{user.email}</small></>, <Status value={user.role} />, <Status value={user.status} />, formatDate(user.createdAt), <button className="secondary" onClick={() => setSelected(user.userId)}>View</button>] }))} empty="No users match these filters." /><Pagination page={page.page} nextCursor={data.page?.nextCursor} back={page.back} next={page.next} /></> : <RemoteState error={error} retry={reload} />}
    {selected && <UserDetail key={selected} userId={selected} canWrite={canWrite} onClose={() => setSelected(undefined)} onChange={reload} />}
  </>;
}

function UserDetail({ userId, canWrite, onClose, onChange }: { userId: string; canWrite: boolean; onClose: () => void; onChange: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  const load = useCallback((signal: AbortSignal) => operations.getUserDetails({ userId }, { signal }), [userId]);
  const { data, error, reload } = useRemote(load);
  const [action, setAction] = useState('role');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const user = data?.user;
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const reason = String(values.get('reason')).trim();
    const value = String(values.get('value') ?? '');
    const label = action === 'role' ? `change role to ${value}` : action === 'status' ? `change status to ${value}` : action === 'verify' ? 'force email verification' : 'revoke active sessions';
    if (!window.confirm(`Confirm ${label} for ${user.email}?`)) return;
    setBusy(true); setProblem(''); setMessage('');
    try {
      if (action === 'role') await directory.updateUserRole({ userId, role: value, reason });
      else if (action === 'status') await directory.updateUserStatus({ userId, status: value, reason });
      else if (action === 'verify') await operations.forceVerifyEmail({ userId, reason });
      else await operations.revokeUserSessions({ userId, reason });
      setMessage('Account updated.'); setAction('role'); form.reset(); reload(); onChange();
    } catch (reason) { setProblem(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <section ref={panel} tabIndex={-1} className="editor detail" aria-labelledby="account-details-title"><div className="section-heading"><h2 id="account-details-title">Account details</h2><button className="secondary" onClick={onClose}>Close</button></div>
    {message && <p className="notice success" role="status">{message}</p>}
    {!user ? <RemoteState error={error} retry={reload} /> : <>
      <h3>{user.displayName || user.email}</h3><p className="muted">{user.email}</p>
      <dl className="detail-grid"><div><dt>ID</dt><dd className="identifier">{user.userId}</dd></div><div><dt>Role</dt><dd><Status value={user.role}/></dd></div><div><dt>Status</dt><dd><Status value={user.status}/></dd></div><div><dt>Active sessions</dt><dd>{user.activeSessionCount}</dd></div><div><dt>Groups</dt><dd>{user.groupCount}</dd></div><div><dt>Date of birth</dt><dd>{user.dateOfBirth || '—'}</dd></div><div><dt>Region</dt><dd className="identifier">{user.regionId || '—'}</dd></div><div><dt>Organization</dt><dd className="identifier">{user.organizationId || '—'}</dd></div></dl>
      {canWrite && <form className="form-grid" onSubmit={apply}>
        <label>Account action<select value={action} onChange={event => setAction(event.target.value)}><option value="role">Change role</option><option value="status">Change status</option><option value="revoke">Revoke sessions</option>{user.status === 'PENDING' && <option value="verify">Force verify email</option>}</select></label>
        {action === 'role' && <label>New role<select name="value" key="role" defaultValue={user.role}><option>USER</option><option>ADMIN</option><option>MODERATOR</option></select></label>}
        {action === 'status' && <label>New status<select name="value" key="status" defaultValue={user.status}><option>ACTIVE</option><option>PENDING</option><option>SUSPENDED</option><option>DELETED</option></select></label>}
        <label className="full">Reason<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
        {problem && <p className="notice error full" role="alert">{problem}</p>}
        <button className="full" disabled={busy}>{busy ? 'Applying…' : 'Apply account change'}</button>
      </form>}
      <GuardianPreferences userId={userId} />
    </>}
  </section>;
}

export function GroupsPanel({ canWrite }: { canWrite: boolean }) {
  const page = usePage();
  const [selected, setSelected] = useState<string>();
  const [owner, setOwner] = useState('');
  const load = useCallback((signal: AbortSignal) => audit.listGroups({ ownerId: owner || undefined, page: { limit: 20, cursor: page.cursor } }, { signal }), [owner, page.cursor]);
  const { data, error, reload } = useRemote(load);
  return <><form className="filter-bar" onSubmit={event => { event.preventDefault(); setOwner(String(new FormData(event.currentTarget).get('owner')).trim()); page.reset(); }}><label>Owner ID<input name="owner" placeholder="All owners" /></label><button>Filter groups</button></form>
    {data ? <><Table headings={['Group', 'Owner ID', 'Members', 'Active invitations', 'Action']} rows={data.groups.map(group => ({ key: group.groupId, cells: [<><strong>{group.name}</strong><small className="identifier">{group.groupId}</small></>, <span className="identifier">{group.ownerId}</span>, group.memberCount, group.activeInvitationCount, <button className="secondary" onClick={() => setSelected(group.groupId)}>View</button>] }))} empty="No groups found." /><Pagination page={page.page} nextCursor={data.page?.nextCursor} back={page.back} next={page.next} /></> : <RemoteState error={error} retry={reload} />}
    {selected && <GroupDetail key={selected} groupId={selected} canWrite={canWrite} onClose={() => setSelected(undefined)} onChange={reload} />}</>;
}

function GroupDetail({ groupId, canWrite, onClose, onChange }: { groupId: string; canWrite: boolean; onClose: () => void; onChange: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  const load = useCallback(async (signal: AbortSignal) => {
    const [overview, membership] = await Promise.all([audit.getGroupOverview({ groupId }, { signal }), operations.getGroupMembers({ groupId }, { signal })]);
    return { group: overview.group, members: membership.members, ownerId: membership.ownerId };
  }, [groupId]);
  const { data, error, reload } = useRemote(load);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const userId = String(values.get('member'));
    const action = String(values.get('action'));
    const reason = String(values.get('reason')).trim();
    const member = data?.members.find(item => item.userId === userId);
    if (!window.confirm(`${action === 'remove' ? 'Remove' : 'Transfer ownership to'} ${member?.displayName || userId}?`)) return;
    setBusy(true); setProblem(''); setMessage('');
    try {
      if (action === 'remove') await operations.removeGroupMember({ groupId, userId, reason });
      else await operations.transferGroupOwnership({ groupId, newOwnerId: userId, reason });
      setMessage('Group updated.'); form.reset(); reload(); onChange();
    } catch (reason) { setProblem(errorMessage(reason)); }
    finally { setBusy(false); }
  }
  return <section ref={panel} tabIndex={-1} className="editor detail" aria-labelledby="group-details-title"><div className="section-heading"><h2 id="group-details-title">Group details</h2><button className="secondary" onClick={onClose}>Close</button></div>
    {message && <p className="notice success" role="status">{message}</p>}
    {data ? <><h3>{data.group?.name || 'Group'}</h3><p className="muted identifier">{groupId}</p><Table headings={['Member', 'Role', 'Joined']} rows={data.members.map(member => ({ key: member.userId, cells: [<><strong>{member.displayName || 'Unnamed member'}</strong><small className="identifier">{member.userId}</small></>, <Status value={member.role} />, formatDate(member.joinedAt)] }))} empty="No members found." />
      {canWrite && data.members.some(member => member.userId !== data.ownerId) && <form className="form-grid" onSubmit={apply}>
        <label>Group action<select name="action"><option value="remove">Remove member</option><option value="transfer">Transfer ownership</option></select></label>
        <label>Member<select name="member" required><option value="">Select member</option>{data.members.filter(member => member.userId !== data.ownerId).map(member => <option key={member.userId} value={member.userId}>{member.displayName || member.userId}</option>)}</select></label>
        <label className="full">Reason<textarea name="reason" required minLength={3} maxLength={500} rows={3} /></label>
        {problem && <p className="notice error full" role="alert">{problem}</p>}<button disabled={busy} className="full">{busy ? 'Applying…' : 'Apply group change'}</button>
      </form>}</> : <RemoteState error={error} retry={reload} />}
  </section>;
}

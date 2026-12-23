'use client';

import { useCallback, useState, type FormEvent } from 'react';
import type { AuditLogEntry } from '@circleup/generated/web/admin/v1/audit_pb';
import { audit } from './grpc';
import { formatDate, Pagination, RemoteState, Table, usePage, useRemote } from './ui';

function AuditTable({ entries }: { entries: AuditLogEntry[] }) {
  return <Table headings={['Action', 'Resource', 'Actor', 'Time', 'Details']} rows={entries.map(entry => ({ key: entry.id, cells: [<strong>{entry.action}</strong>, <>{entry.resourceType}<small className="identifier">{entry.resourceId}</small></>, <span className="identifier">{entry.actorId || 'System'}</span>, formatDate(entry.createdAt), <details><summary>View</summary><pre>{entry.detailsJson}</pre></details>] }))} empty="No audit activity recorded." />;
}

export function Dashboard() {
  const load = useCallback((signal: AbortSignal) => audit.getDashboardSummary({}, { signal }), []);
  const { data, error, reload } = useRemote(load);
  if (!data) return <RemoteState error={error} retry={reload} />;
  const metrics = [ ['Total users', data.totalUsers], ['Active users', data.activeUsers], ['Pending users', data.pendingUsers], ['Suspended users', data.suspendedUsers], ['Groups', data.totalGroups], ['Active sessions', data.activeSessions], ['Open reports', data.openReports], ['Reports in review', data.reviewingReports] ] as const;
  return <>
    <div className="summary-heading"><h2>Platform summary</h2><button className="secondary" onClick={reload}>Refresh</button></div>
    <div className="metric-grid">{metrics.map(([label, value]) => <div className="metric" key={label}><span>{label}</span><strong>{value.toLocaleString()}</strong></div>)}</div>
    <p className="muted timestamp">Updated {formatDate(data.generatedAt)}</p>
    <section className="section"><h2>Recent activity</h2><AuditTable entries={data.recentAuditLogs} /></section>
  </>;
}

export function AuditPanel() {
  const page = usePage();
  const [filter, setFilter] = useState({ action: '', resourceType: '', actorId: '', resourceId: '' });
  const load = useCallback((signal: AbortSignal) => audit.queryAuditLogs({ ...Object.fromEntries(Object.entries(filter).filter(([, value]) => value)), page: { limit: 20, cursor: page.cursor } }, { signal }), [filter, page.cursor]);
  const { data, error, reload } = useRemote(load);
  function filterLogs(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const values = new FormData(event.currentTarget);
    setFilter({ action: String(values.get('action')).trim(), resourceType: String(values.get('resourceType')).trim(), actorId: String(values.get('actorId')).trim(), resourceId: String(values.get('resourceId')).trim() }); page.reset();
  }
  return <><form className="filter-bar" onSubmit={filterLogs}><label>Action<input name="action" placeholder="Any action" /></label><label>Resource type<input name="resourceType" placeholder="Any type" /></label><label>Actor ID<input name="actorId" placeholder="Any actor" /></label><label>Resource ID<input name="resourceId" placeholder="Any resource" /></label><button>Search</button></form>
    {data ? <><AuditTable entries={data.entries} /><Pagination page={page.page} nextCursor={data.page?.nextCursor} back={page.back} next={page.next} /></> : <RemoteState error={error} retry={reload} />}</>;
}

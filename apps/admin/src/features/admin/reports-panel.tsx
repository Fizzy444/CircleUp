'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ModerationStatus } from '@circleup/generated/web/admin/v1/admin_pb';
import { admin, moderation } from './grpc';
import { errorMessage, formatDate, Pagination, RemoteState, Status, Table, usePage, useRemote } from './ui';

const states = [[ModerationStatus.UNSPECIFIED, 'All statuses'], [ModerationStatus.OPEN, 'OPEN'], [ModerationStatus.REVIEWING, 'REVIEWING'], [ModerationStatus.RESOLVED, 'RESOLVED'], [ModerationStatus.DISMISSED, 'DISMISSED']] as const;
const label = (value: ModerationStatus) => states.find(([status]) => status === value)?.[1] || 'Unknown';

export function ReportsPanel() {
  const page = usePage();
  const [status, setStatus] = useState(ModerationStatus.UNSPECIFIED);
  const [selected, setSelected] = useState<string>();
  const load = useCallback((signal: AbortSignal) => moderation.listReports({ status, page: { limit: 20, cursor: page.cursor } }, { signal }), [status, page.cursor]);
  const { data, error, reload } = useRemote(load);
  return <><div className="filter-bar"><label>Status<select value={status} onChange={event => { setStatus(Number(event.target.value) as ModerationStatus); page.reset(); }}>{states.map(([value, name]) => <option key={value} value={value}>{name}</option>)}</select></label></div>
    {data ? <><Table headings={['Reported target', 'Reason', 'Status', 'Reported at', 'Action']} rows={data.reports.map(report => ({ key: report.reportId, cells: [<><strong>{report.targetType}</strong><small className="identifier">{report.targetId}</small></>, report.reason, <Status value={label(report.status)} />, formatDate(report.createdAt), <button className="secondary" onClick={() => setSelected(report.reportId)}>Review</button>] }))} empty="No reports match this filter."/><Pagination page={page.page} nextCursor={data.page?.nextCursor} back={page.back} next={page.next} /></> : <RemoteState error={error} retry={reload} />}
    {selected && <ReportDetail key={selected} reportId={selected} onClose={() => setSelected(undefined)} onChange={reload} />}
  </>;
}

function ReportDetail({ reportId, onClose, onChange }: { reportId: string; onClose: () => void; onChange: () => void }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);
  const load = useCallback((signal: AbortSignal) => moderation.getReport({ reportId }, { signal }), [reportId]);
  const { data, error, reload } = useRemote(load);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState('');
  const [message, setMessage] = useState('');
  const report = data?.report;
  const allowed = report?.status === ModerationStatus.OPEN ? [ModerationStatus.REVIEWING, ModerationStatus.RESOLVED, ModerationStatus.DISMISSED] : report?.status === ModerationStatus.REVIEWING ? [ModerationStatus.RESOLVED, ModerationStatus.DISMISSED] : [];
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = event.currentTarget; const values = new FormData(form);
    const status = Number(values.get('status')) as ModerationStatus;
    if (!window.confirm(`Change this report to ${label(status).toLowerCase()}?`)) return;
    setPending(true); setProblem(''); setMessage('');
    try { await admin.moderateReport({ reportId, status, reason: String(values.get('reason')).trim() }); setMessage('Moderation decision recorded.'); form.reset(); reload(); onChange(); }
    catch (reason) { setProblem(errorMessage(reason)); }
    finally { setPending(false); }
  }
  return <section ref={panel} tabIndex={-1} className="editor detail" aria-labelledby="report-details-title"><div className="section-heading"><h2 id="report-details-title">Report details</h2><button className="secondary" onClick={onClose}>Close</button></div>
    {message && <p className="notice success" role="status">{message}</p>}
    {report && data ? <><dl className="detail-grid"><div><dt>Target type</dt><dd>{report.targetType}</dd></div><div><dt>Status</dt><dd><Status value={label(report.status)} /></dd></div><div><dt>Target ID</dt><dd className="identifier">{report.targetId}</dd></div><div><dt>Reporter ID</dt><dd className="identifier">{report.reporterId}</dd></div><div className="full"><dt>Reported reason</dt><dd>{report.reason}</dd></div></dl>
      {allowed.length > 0 && <form className="form-grid" onSubmit={submit}><label>New status<select name="status">{allowed.map(status => <option key={status} value={status}>{label(status)}</option>)}</select></label><label className="full">Decision reason<textarea name="reason" required minLength={5} maxLength={1000} rows={3} /></label>{problem && <p className="notice error full" role="alert">{problem}</p>}<button className="full" disabled={pending}>{pending ? 'Saving…' : 'Record decision'}</button></form>}
      <h3 className="section-heading">Moderation history</h3><Table headings={['Action', 'Reason', 'Moderator', 'Time']} rows={data.actions.map(action => ({ key: action.actionId, cells: [action.action, action.reason, <span className="identifier">{action.moderatorId}</span>, formatDate(action.createdAt)] }))} empty="No decisions recorded yet." />
    </> : <RemoteState error={error} retry={reload} />}
  </section>;
}

'use client';

import { useCallback, useState, type FormEvent } from 'react';
import { directory } from './grpc';
import { errorMessage, Pagination, RemoteState, Status, Table, usePage, useRemote } from './ui';

type Entry = { id: string; name: string; code: string; active: boolean; regionId?: string };

export function DirectoryPanel({ kind, canWrite }: { kind: 'regions' | 'organizations'; canWrite: boolean }) {
  const isRegion = kind === 'regions';
  const singular = isRegion ? 'region' : 'organization';
  const page = usePage();
  const [includeInactive, setIncludeInactive] = useState(false);
  const [regionId, setRegionId] = useState('');
  const [regionQuery, setRegionQuery] = useState('');
  const [selected, setSelected] = useState<Entry>();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problem, setProblem] = useState('');
  const load = useCallback(async (signal: AbortSignal) => {
    const query = { includeInactive, page: { limit: 20, cursor: page.cursor } };
    if (isRegion) { const result = await directory.listRegions(query, { signal }); return { entries: result.regions as Entry[], page: result.page }; }
    const result = await directory.listOrganizations({ ...query, regionId: regionId || undefined }, { signal });
    return { entries: result.organizations as Entry[], page: result.page };
  }, [isRegion, includeInactive, regionId, page.cursor]);
  const { data, error, reload } = useRemote(load);
  const loadRegions = useCallback(async (signal: AbortSignal) => isRegion ? [] : (await directory.listRegions({ includeInactive: false, page: { limit: 100 } }, { signal })).regions, [isRegion]);
  const regions = useRemote(loadRegions);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true); setProblem(''); setMessage('');
    try {
      const name = String(values.get('name')).trim();
      if (selected) {
        const active = values.get('active') === 'on';
        if (isRegion) await directory.updateRegion({ regionId: selected.id, name, active });
        else await directory.updateOrganization({ organizationId: selected.id, name, active });
      } else {
        const code = String(values.get('code')).trim().toUpperCase();
        if (isRegion) await directory.createRegion({ code, name });
        else await directory.createOrganization({ regionId: String(values.get('regionId')).trim(), code, name });
      }
      setMessage(`${isRegion ? 'Region' : 'Organization'} ${selected ? 'updated' : 'created'}.`); setEditing(false); setSelected(undefined); reload();
    } catch (reason) { setProblem(errorMessage(reason)); }
    finally { setBusy(false); }
  }

  function open(entry?: Entry) { setSelected(entry); setEditing(true); setProblem(''); setMessage(''); }
  return <>{!isRegion && <datalist id="region-options">{regions.data?.map(region => <option value={region.id} key={region.id}>{region.name} ({region.code})</option>)}</datalist>}
  <form className="filter-bar" onSubmit={event => { event.preventDefault(); setRegionId(regionQuery.trim()); page.reset(); }}>
    {!isRegion && <><label>Region ID<input list="region-options" value={regionQuery} onChange={event => setRegionQuery(event.target.value)} placeholder="All regions" /></label><button type="submit" className="secondary">Filter</button></>}
    <label className="check"><input type="checkbox" checked={includeInactive} onChange={event => { setIncludeInactive(event.target.checked); page.reset(); }} /> Include inactive</label>
    {canWrite && <button type="button" className="push-right" onClick={() => open()}>Add {singular}</button>}
  </form>
  {message && <p className="notice success" role="status">{message}</p>}
  {editing && <section className="editor"><h2>{selected ? 'Edit' : 'Add'} {singular}</h2><form key={selected?.id ?? 'new'} className="form-grid" onSubmit={save}>
    {!selected && <label>Code<input name="code" required minLength={2} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{1,31}" placeholder="REGION_01" /></label>}
    <label>Name<input name="name" defaultValue={selected?.name} required maxLength={120} /></label>
    {!isRegion && !selected && <label>Region ID<input name="regionId" list="region-options" defaultValue={regionId} required /></label>}
    {selected && <label className="check"><input type="checkbox" name="active" defaultChecked={selected.active} /> Active</label>}
    {problem && <p className="notice error full" role="alert">{problem}</p>}
    <div className="actions full"><button disabled={busy}>{busy ? 'Saving…' : 'Save'}</button><button type="button" className="secondary" disabled={busy} onClick={() => setEditing(false)}>Cancel</button></div>
  </form></section>}
  {data ? <><Table headings={['Name', 'Code', 'Status', 'Region ID', 'Action']} rows={data.entries.map(entry => ({ key: entry.id, cells: [<><strong>{entry.name}</strong>{!isRegion && <small className="identifier">{entry.id}</small>}</>, entry.code, <Status value={entry.active ? 'ACTIVE' : 'INACTIVE'} />, <span className="identifier">{isRegion ? entry.id : entry.regionId}</span>, canWrite ? <button className="secondary" onClick={() => open(entry)}>Edit</button> : '—'] }))} empty={`No ${kind} found.`} /><Pagination page={page.page} nextCursor={data.page?.nextCursor} back={page.back} next={page.next} /></> : <RemoteState error={error} retry={reload} />}</>;
}

'use client';
import { useState, type FormEvent } from 'react';
import { rules, places } from './grpc';
import { errorMessage } from './ui';

function useAction() {
  const [pending, busy] = useState(false),
    [message, set] = useState(''),
    [error, fail] = useState('');
  async function run(work: () => Promise<string>) {
    if (pending) return;
    busy(true);
    set('');
    fail('');
    try {
      set(await work());
    } catch (e) {
      fail(errorMessage(e) || 'This service is unavailable. Try again later.');
    } finally {
      busy(false);
    }
  }
  return {
    run,
    pending,
    notice: (
      <div aria-live="polite">
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        {message && <p>{message}</p>}
      </div>
    ),
  };
}
const mutation = () => ({
  headers: { 'idempotency-key': crypto.randomUUID() },
});
type Version = Awaited<
  ReturnType<typeof rules.listRuleVersions>
>['versions'][number];
export function RulesPanel() {
  const [scope, change] = useState(1),
    [id, setId] = useState(''),
    [key, select] = useState(''),
    [value, edit] = useState('');
  const [list, fill] = useState<{ key: string; valueJson: string }[]>([]),
    [versions, history] = useState<Version[]>([]);
  const [loaded, ready] = useState(false),
    [cursor, next] = useState('');
  const { pending, run, notice } = useAction();
  const base = { scope, scopeKey: scope === 1 ? 'global' : id.trim() };
  function reset() {
    fill([]);
    select('');
    history([]);
    ready(false);
    edit('');
    next('');
  }
  async function inspect(name: string, fallback: string, page = '') {
    if (!page) {
      ready(false);
      select(name);
      edit(fallback);
      history([]);
      next('');
    }
    const r = await rules.listRuleVersions({
      ...base,
      key: name,
      page: { limit: 20, cursor: page },
    });
    const rows = [...(page ? versions : []), ...r.versions].sort(
      (a, b) => b.version - a.version,
    );
    history(rows);
    next(r.page?.nextCursor || '');
    if (!page) edit(rows[0]?.valueJson ?? fallback);
    ready(true);
  }
  const load = () =>
    run(async () => {
      reset();
      if (scope !== 1 && !id.trim()) throw Error('Enter a scope ID.');
      const result = await rules.getEffectiveRules({
        regionId: scope === 2 ? id.trim() : '',
        organizationId: scope === 3 ? id.trim() : '',
      });
      fill(result.rules);
      return result.rules.length
        ? 'Choose a rule to inspect its history.'
        : 'No effective rules in this scope.';
    });
  function save(target?: number) {
    if (
      !window.confirm(
        target
          ? 'Restore version ' + target + ' for ' + key + '?'
          : 'Save ' + key + ' for ' + base.scopeKey + '?',
      )
    )
      return;
    void run(async () => {
      const request = {
        ...base,
        key,
        expectedVersion: versions[0]?.version ?? 0,
      };
      if (target)
        await rules.rollbackRule(
          { ...request, targetVersion: target },
          mutation(),
        );
      else
        await rules.updateRule(
          { ...request, valueJson: JSON.stringify(JSON.parse(value)) },
          mutation(),
        );
      ready(false);
      await inspect(key, value);
      fill([]);
      return 'Saved. Reload rules to refresh the effective values.';
    });
  }
  return (
    <fieldset disabled={pending} className="cu-tools">
      <div className="filter-bar">
        <label>
          Scope
          <select
            value={scope}
            onChange={(e) => {
              reset();
              change(Number(e.target.value));
              setId('');
            }}
          >
            <option value={1}>Global</option>
            <option value={2}>Region</option>
            <option value={3}>Organization</option>
          </select>
        </label>
        {scope !== 1 && (
          <label>
            Scope ID
            <input
              value={id}
              onChange={(e) => {
                reset();
                setId(e.target.value);
              }}
            />
          </label>
        )}
        <button onClick={load}>Load rules</button>
      </div>
      {notice}
      <div className="cu-grid">
        {list.map((r) => (
          <button
            className="secondary"
            key={r.key}
            onClick={() =>
              run(async () => {
                await inspect(r.key, r.valueJson);
                return '';
              })
            }
          >
            {r.key} · {r.valueJson}
          </button>
        ))}
      </div>
      {key && loaded && (
        <section className="cu-card">
          <h2>{key}</h2>
          {['true', 'false'].includes(value) ? (
            <label>
              <input
                type="checkbox"
                checked={value === 'true'}
                onChange={(e) => edit(String(e.target.checked))}
              />{' '}
              Feature enabled
            </label>
          ) : (
            <label>
              Value (JSON)
              <textarea
                rows={4}
                value={value}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
          )}
          <button onClick={() => save()}>Save changes</button>
          <h3>Version history</h3>
          {!versions.length && (
            <p>No changes at this scope. Saving creates an override.</p>
          )}
          {versions.map((v, i) => (
            <div className="cu-row" key={v.ruleVersionId}>
              <code>
                v{v.version} · {v.valueJson}
              </code>
              {i > 0 && (
                <button className="secondary" onClick={() => save(v.version)}>
                  Restore v{v.version}
                </button>
              )}
            </div>
          ))}
          {cursor && (
            <button
              onClick={() =>
                run(async () => {
                  await inspect(key, value, cursor);
                  return '';
                })
              }
            >
              Older versions
            </button>
          )}
        </section>
      )}
    </fieldset>
  );
}
const blank = {
  placeId: '',
  name: '',
  address: '',
  latitude: '',
  longitude: '',
};
function point(lat: string, lon: string) {
  if (
    !lat.trim() ||
    !lon.trim() ||
    !(Math.abs(+lat) <= 90 && Math.abs(+lon) <= 180)
  )
    throw Error('Enter a valid latitude and longitude.');
  return { latitude: +lat, longitude: +lon };
}
export function PlacesPanel({ canWrite }: { canWrite: boolean }) {
  const [form, set] = useState(blank),
    [rows, show] = useState<
      Awaited<ReturnType<typeof places.nearby>>['places']
    >([]);
  const { pending, run, notice } = useAction();
  function search(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    void run(async () => {
      const r = await places.nearby({
        ...point(String(data.get('lat')), String(data.get('lon'))),
        radiusMeters: Number(data.get('radius')),
        limit: 100,
      });
      show(r.places);
      return r.places.length + ' nearby places';
    });
  }
  function save(active: boolean) {
    if (!active && !window.confirm('Remove this place from recommendations?'))
      return;
    void run(async () => {
      if (!form.name.trim() || !form.address.trim())
        throw Error('Name and address are required.');
      const result = await places.savePlace(
        {
          ...form,
          ...point(form.latitude, form.longitude),
          placeId: form.placeId || undefined,
          active,
        },
        mutation(),
      );
      set(blank);
      show([]);
      return 'Place saved · ' + result.placeId + '. Search again to refresh.';
    });
  }
  return (
    <fieldset className="cu-tools" disabled={pending}>
      <form className="filter-bar" onSubmit={search}>
        <label>
          Latitude
          <input
            required
            name="lat"
            type="number"
            step="any"
            min="-90"
            max="90"
          />
        </label>
        <label>
          Longitude
          <input
            required
            name="lon"
            type="number"
            step="any"
            min="-180"
            max="180"
          />
        </label>
        <label>
          Radius in metres
          <input
            name="radius"
            required
            type="number"
            min="1"
            max="100000"
            defaultValue="5000"
          />
        </label>
        <button>Find nearby</button>
      </form>
      {notice}
      {rows.map((p) => (
        <div className="cu-row" key={p.placeId}>
          <div>
            <strong>{p.name}</strong>
            <p>
              {p.address} · {Math.round(p.distanceMeters)} m
            </p>
          </div>
          {canWrite && (
            <button
              className="secondary"
              onClick={() =>
                set({
                  ...p,
                  latitude: String(p.latitude),
                  longitude: String(p.longitude),
                })
              }
            >
              Edit
            </button>
          )}
        </div>
      ))}
      {canWrite && (
        <section className="cu-card">
          <h2>{form.placeId ? 'Edit place' : 'Add a recommendation'}</h2>
          <div className="cu-grid">
            {(['name', 'address', 'latitude', 'longitude'] as const).map(
              (k) => (
                <label key={k}>
                  {k}
                  <input
                    value={form[k]}
                    onChange={(e) => set({ ...form, [k]: e.target.value })}
                  />
                </label>
              ),
            )}
          </div>
          <div className="cu-row">
            <button onClick={() => save(true)}>Save place</button>
            {form.placeId && (
              <>
                <button className="secondary" onClick={() => set(blank)}>
                  Cancel
                </button>
                <button className="secondary" onClick={() => save(false)}>
                  Deactivate
                </button>
              </>
            )}
          </div>
        </section>
      )}
    </fieldset>
  );
}

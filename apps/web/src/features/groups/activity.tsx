'use client';
import { Circles, type Kit } from '@circleup/circles';
import { transport } from '../auth/grpc';
import s from './activity.module.css';
const uuid = () => crypto.randomUUID();
const icons: Record<string, string> = {
  Expenses: 'M3 7h16v14H3z M3 7V5l13-3v5 M21 12h-6v4h6z',
  Events: 'M3 5h18v16H3z M7 3v4 M17 3v4 M3 10h18 M8 15h2 M14 15h2',
  Polls: 'M4 20v-7h3v7z M11 20V4h3v16z M18 20V9h3v11z',
  Photos: 'M3 4h18v16H3z M3 17l6-6 4 4 3-3 5 5 M15 8h1',
  group:
    'M15 20v-2a6 5 0 0 0-12 0v2 M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M16 4a3 3 0 0 1 0 6 M17 13q5 1 5 7',
};
function Icon({ name }: { name: string }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={icons[name]} />
    </svg>
  );
}
const ui: Kit = {
  Avatar: ({ name, group }) => (
    <span
      aria-hidden="true"
      className={group ? s.group : s.avatar}
      style={
        group
          ? undefined
          : {
              background: ['#473957', '#234858', '#55412d', '#244b40'][
                name.length % 4
              ],
            }
      }
    >
      {group ? <Icon name="group" /> : name.slice(0, 1).toUpperCase()}
    </span>
  ),
  DateBadge: ({ day, month }) => (
    <span className={s.date}>
      <b>{month}</b>
      {day}
    </span>
  ),
  Choice: ({ label, count, percent, checked, disabled, on }) => (
    <button
      type="button"
      className={s.choice}
      aria-pressed={checked}
      disabled={disabled}
      onClick={on}
    >
      <span className={s.mark} aria-hidden="true">
        {checked ? '✓' : ''}
      </span>
      <span>{label}</span>
      <span className={s.stat}>
        {count} · {percent}%
      </span>
      <span className={s.track}>
        <span style={{ width: percent + '%' }} />
      </span>
    </button>
  ),
  Section: ({ visible, children }) => (
    <section className={s.section} hidden={!visible}>
      {children}
    </section>
  ),
  Box: ({ children, kind }) => (
    <div className={s[kind || 'stack']}>{children}</div>
  ),
  Label: ({ children, kind }) => (
    <div
      className={s[kind || 'label']}
      role={kind === 'error' ? 'alert' : kind === 'good' ? 'status' : undefined}
    >
      {children}
    </div>
  ),
  Field: ({ name, value, set, type, hint }) => (
    <label>
      {name}
      <input
        value={value}
        placeholder={hint}
        type={type === 'date' ? 'datetime-local' : 'text'}
        inputMode={type === 'decimal' ? 'decimal' : undefined}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  ),
  Button: ({ label, on, disabled, danger, selected, tab, primary }) => (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      className={
        tab ? s.tab : primary ? s.primary : danger ? s.danger : undefined
      }
      onClick={on}
    >
      {tab && <Icon name={label} />}
      {label}
    </button>
  ),
  Photo: ({ url, label, on, full }) => (
    <button
      type="button"
      aria-label={label}
      className={full ? s.full : s.photo}
      onClick={on}
    >
      <img src={url} alt="" referrerPolicy="no-referrer" />
      {full ? (
        'Close photo'
      ) : label.startsWith('Album') ? (
        <span>Cover</span>
      ) : null}
    </button>
  ),
  confirm: async (message) => window.confirm(message),
  pick: (camera) =>
    new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/jpeg,image/png,image/webp';
      if (camera) input.capture = 'environment';
      input.oncancel = () => resolve(undefined);
      input.onchange = () => {
        const f = input.files?.[0];
        resolve(
          f
            ? {
                name: f.name,
                size: f.size,
                mime: f.type,
                async put(url) {
                  const result = await fetch(url, {
                    method: 'PUT',
                    headers: { 'content-type': f.type },
                    body: f,
                    credentials: 'omit',
                    referrerPolicy: 'no-referrer',
                  });
                  if (!result.ok)
                    throw Error(
                      'Photo upload failed. Check the storage connection.',
                    );
                },
              }
            : undefined,
        );
      };
      input.click();
    }),
};
export function GroupActivity({ groupId, section }: { groupId?: string; section?: import('@circleup/circles').ActivitySection }) {
  return (
    <div className={s.frame}>
      <Circles key={groupId} ui={ui} transport={transport} uuid={uuid} groupId={groupId} section={section} />
    </div>
  );
}

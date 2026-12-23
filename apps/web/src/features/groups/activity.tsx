'use client';
import { Circles, type Kit } from '@circleup/circles';
import { transport } from '../auth/grpc';
import s from './activity.module.css';
const uuid = () => crypto.randomUUID();
const ui: Kit = {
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
  Button: ({ label, on, disabled, danger, selected }) => (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      className={danger ? s.danger : undefined}
      onClick={on}
    >
      {label}
    </button>
  ),
  Photo: ({ url, label, on }) => (
    <button type="button" className={s.photo} onClick={on}>
      <img src={url} alt="" referrerPolicy="no-referrer" />
      {label}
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
export function GroupActivity() {
  return (
    <div className={s.frame}>
      <Circles ui={ui} transport={transport} uuid={uuid} />
    </div>
  );
}

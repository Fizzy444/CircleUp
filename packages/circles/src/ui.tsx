import {
  createContext,
  useContext,
  useState,
  useRef,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { Api, Member, Group } from './api';
type Children = { children?: ReactNode };
export type Kit = {
  Section: ComponentType<Children & { visible: boolean }>;
  Box: ComponentType<
    Children & {
      kind?:
        | 'row'
        | 'card'
        | 'grid'
        | 'hero'
        | 'bar'
        | 'between'
        | 'gallery'
        | 'list'
        | 'entry'
        | 'body';
    }
  >;
  Label: ComponentType<
    Children & {
      kind?: 'title' | 'heading' | 'muted' | 'error' | 'good' | 'value';
    }
  >;
  Field: ComponentType<{
    name: string;
    value: string;
    set: (v: string) => void;
    type?: 'decimal' | 'date' | 'text';
    hint?: string;
  }>;
  Avatar: ComponentType<{ name: string; group?: boolean }>;
  DateBadge: ComponentType<{ day: string; month: string }>;
  Choice: ComponentType<{
    label: string;
    count: number;
    percent: number;
    checked: boolean;
    disabled: boolean;
    on: () => void;
  }>;
  Button: ComponentType<{
    tab?: boolean;
    primary?: boolean;
    label: string;
    on: () => void;
    selected?: boolean;
    disabled?: boolean;
    danger?: boolean;
  }>;
  Photo: ComponentType<{
    full?: boolean;
    url: string;
    label: string;
    on: () => void;
  }>;
  pick: (camera: boolean) => Promise<
    | {
        name: string;
        mime: string;
        size: number;
        put: (url: string) => Promise<void>;
      }
    | undefined
  >;
  confirm: (message: string) => Promise<boolean>;
};
export type Scope = {
  api: Api;
  ui: Kit;
  me: string;
  group: Group;
  members: Member[];
  demo: boolean;
};
export const Context = createContext<Scope | null>(null);
export function useCircle() {
  return useContext(Context)!;
}
export function useAction(ui: Kit) {
  const ref = useRef(false),
    [pending, busy] = useState(false),
    [note, info] = useState(''),
    [error, fail] = useState('');
  const { Label } = ui;
  async function run(job: () => Promise<string | void>) {
    if (ref.current) return;
    ref.current = true;
    busy(true);
    fail('');
    info('');
    try {
      info((await job()) || '');
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Request failed. Please retry.');
    } finally {
      busy(false);
      ref.current = false;
    }
  }
  return {
    pending,
    run,
    status: (
      <>
        {pending && <Label kind="muted">Working…</Label>}
        {!!note && <Label kind="good">{note}</Label>}
        {!!error && <Label kind="error">{error}</Label>}
      </>
    ),
  };
}

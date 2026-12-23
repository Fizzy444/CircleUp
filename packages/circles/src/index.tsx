import { useEffect, useMemo, useState } from 'react';
import type { Transport } from '@connectrpc/connect';
import { client, type Group, type Member } from './api';
import { Context, type Kit, useAction } from './ui';
import { Expenses } from './expenses';
import { Events } from './events';
import { Photos } from './photos';
import { Polls } from './polls';
export type { Kit } from './ui';
const tabs = { Expenses, Events, Polls, Photos };
type Props = {
  ui: Kit;
  transport: Transport;
  uuid: () => string;
  token?: string;
};
export function Circles(props: Props) {
  const [demo, preview] = useState(false);
  const { Box, Button, Label } = props.ui;
  return (
    <Box>
      <Box kind="row">
        <Label kind="title">Group activity</Label>
        <Button
          label={demo ? 'Return to live groups' : 'Try a preview'}
          selected={demo}
          on={() => preview(!demo)}
        />
      </Box>
      {demo && (
        <Label kind="muted">
          Practice group · Changes stay on this screen and are discarded when
          you leave.
        </Label>
      )}
      <Workspace {...props} key={String(demo)} demo={demo} />
    </Box>
  );
}
function Workspace({
  ui,
  transport,
  uuid,
  token,
  demo,
}: Props & { demo: boolean }) {
  const api = useMemo(
    () => client(transport, uuid, token),
    [transport, uuid, token],
  );
  const { Box, Button, Label } = ui,
    { run, status, pending } = useAction(ui);
  const [groups, show] = useState<Group[]>([]),
    [group, select] = useState<Group>(),
    [members, fill] = useState<Member[]>([]),
    [me, identify] = useState('');
  const [tab, pick] = useState('Expenses');
  async function choose(g: Group) {
    let cursor = '';
    const rows: Member[] = [];
    do {
      const r = await api.groups.listMembers(
        { groupId: g.groupId, page: { limit: 50, cursor } },
        api.read,
      );
      rows.push(...r.members);
      cursor = r.page?.nextCursor || '';
    } while (cursor);
    select(g);
    fill(rows);
  }
  async function load() {
    if (demo) {
      const g = { groupId: 'demo', name: 'Weekend trip', myRole: 1 };
      identify('0');
      show([g]);
      select(g);
      fill(
        ['You', 'Asha', 'Kiran'].map((displayName, i) => ({
          displayName,
          userId: String(i),
        })),
      );
      return;
    }
    select(undefined);
    show([]);
    const account = await api.identity.getMe({}, api.read);
    identify(account.userId);
    const rows: Group[] = [];
    let cursor = '';
    do {
      const r = await api.groups.listMyGroups(
        { status: 1, page: { cursor, limit: 50 } },
        api.read,
      );
      rows.push(...r.groups);
      cursor = r.page?.nextCursor || '';
    } while (cursor);
    show(rows);
    if (rows.length) await choose(rows[0]);
    else return 'Join an active group to share expenses and plans.';
  }
  useEffect(() => {
    void run(load);
  }, [api]);
  const [visited, visit] = useState(['Expenses']);
  return (
    <>
      {status}
      <Box kind="row">
        {groups.map((g) => (
          <Button
            key={g.groupId}
            label={g.name}
            disabled={pending || demo}
            selected={group?.groupId === g.groupId}
            on={() => run(() => choose(g))}
          />
        ))}
        {!demo && (
          <Button
            label="Reload groups"
            disabled={pending}
            on={() => run(load)}
          />
        )}
      </Box>
      {group && (
        <Context.Provider
          key={group.groupId}
          value={{ ui, api, me, members, group, demo }}
        >
          <Box kind="bar">
            {Object.keys(tabs).map((x) => (
              <Button
                key={x}
                label={x}
                selected={tab === x}
                on={() => {
                  pick(x);
                  if (!visited.includes(x)) visit([...visited, x]);
                }}
              />
            ))}
          </Box>
          {Object.entries(tabs).map(([x, Panel]) =>
            visited.includes(x) ? (
              <ui.Section key={x} visible={tab === x}>
                <Panel />
              </ui.Section>
            ) : null,
          )}
        </Context.Provider>
      )}
    </>
  );
}

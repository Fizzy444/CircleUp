import { createClient, type Client, type Transport } from '@connectrpc/connect';
import { GroupsService } from '@circleup/generated/web/groups/v1/groups_pb';
import { ExpensesService } from '@circleup/generated/web/expenses/v1/expenses_pb';
import { EventsService } from '@circleup/generated/web/events/v1/events_pb';
import { PollsService } from '@circleup/generated/web/polls/v1/polls_pb';
import { MediaService } from '@circleup/generated/web/media/v1/media_pb';
import { PlacesService } from '@circleup/generated/web/admin/v1/places_pb';
import { IdentityService } from '@circleup/generated/web/identity/v1/identity_pb';
export interface Api {
  read: { headers?: Record<string, string>; timeoutMs: number };
  write<T>(name: string, input: unknown, send: (opts: { headers: Record<string, string>; timeoutMs: number }) => Promise<T>): Promise<T>;
  groups: Client<typeof GroupsService>;
  identity: Client<typeof IdentityService>;
  expenses: Client<typeof ExpensesService>;
  events: Client<typeof EventsService>;
  polls: Client<typeof PollsService>;
  media: Client<typeof MediaService>;
  places: Client<typeof PlacesService>;
}
export function client(
  transport: Transport,
  uuid: () => string,
  token?: string,
): Api {
  const headers = token ? { authorization: 'Bearer ' + token } : undefined;
  const read = { headers, timeoutMs: 15000 };
  const keys = new Map<string, string>();
  // Reuse an idempotency key on an ambiguous failure until the same request succeeds.
  async function write<T>(
    name: string,
    input: unknown,
    send: (opts: {
      headers: Record<string, string>;
      timeoutMs: number;
    }) => Promise<T>,
  ) {
    const fingerprint =
      name +
      JSON.stringify(input, (_, v) => (typeof v === 'bigint' ? String(v) : v));
    const key = keys.get(fingerprint) ?? uuid();
    keys.set(fingerprint, key);
    const result = await send({
      headers: { ...headers, 'idempotency-key': key },
      timeoutMs: 45000,
    });
    keys.delete(fingerprint);
    return result;
  }
  return {
    read,
    write,
    groups: createClient(GroupsService, transport),
    identity: createClient(IdentityService, transport),
    expenses: createClient(ExpensesService, transport),
    events: createClient(EventsService, transport),
    polls: createClient(PollsService, transport),
    media: createClient(MediaService, transport),
    places: createClient(PlacesService, transport),
  };
}
export type Member = { userId: string; displayName: string };
export type Group = { groupId: string; name: string; myRole: number };
export function minor(value: string) {
  if (!/^\d{1,16}(\.\d{1,2})?$/.test(value.trim()))
    throw Error('Enter an amount with up to two decimal places.');
  const [whole, fraction = ''] = value.trim().split('.');
  return BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, '0'));
}
export function format(n: bigint) {
  const a = n < 0 ? -n : n;
  return (
    (n < 0 ? '−' : '') +
    '₹' +
    (a / BigInt(100)).toLocaleString('en-IN') +
    '.' +
    String(a % BigInt(100)).padStart(2, '0')
  );
}
export function allocate(
  ids: string[],
  values: Record<string, string>,
  mode: number,
  total: bigint,
) {
  if (!ids.length || total <= 0 || new Set(ids).size !== ids.length)
    throw Error('Select participants and enter a positive amount.');
  const parts = ids.map((id) =>
    mode === 1 ? BigInt(1) : minor(values[id] || '0'),
  );
  const sum = parts.reduce((a, b) => a + b, BigInt(0));
  if (mode === 2 && sum !== total)
    throw Error('Exact shares must equal the expense.');
  if (mode === 3 && sum !== BigInt(10000))
    throw Error('Percentages must total 100%.');
  const preview = parts.map((p) => (p * total) / sum);
  const remaining = Number(total - preview.reduce((a, b) => a + b, BigInt(0)));
  const ranked = parts
    .map((p, i) => ({ i, r: (p * total) % sum }))
    .sort((a, b) => Number(b.r - a.r));
  for (let i = 0; i < remaining; i++) preview[ranked[i].i] += BigInt(1);
  return {
    preview,
    shares: ids.map((userId, i) => ({
      userId,
      amountMinor: mode === 2 ? parts[i] : undefined,
      percentageBasisPoints: mode === 3 ? Number(parts[i]) : undefined,
    })),
  };
}
export function local(ms: number) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
export function time(value: string) {
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms) || local(ms) !== value)
    throw Error('Use a valid local time in YYYY-MM-DDTHH:mm format.');
  return { seconds: BigInt(ms / 1000), nanos: 0 };
}
export function safeLink(url: string) {
  if (
    !/^https:\/\//i.test(url) &&
    !/^http:\/\/(localhost|127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?\//i.test(url)
  )
    throw Error('An HTTPS storage URL is required.');
  return url;
}

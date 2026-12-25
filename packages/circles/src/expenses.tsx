import { useState, useEffect, useRef } from 'react';
import { allocate, format, minor } from './api';
import { useAction, useCircle } from './ui';
export function Expenses() {
  const {
    ui,
    api,
    group: { groupId },
    members,
    me,
    demo,
  } = useCircle();
  const { Box, Field, Button, Label } = ui,
    { run, status, pending } = useAction(ui);
  const [amount, setAmount] = useState(''),
    [description, describe] = useState(''),
    [payerId, payer] = useState(me);
  const [ids, select] = useState(members.map((m) => m.userId)),
    [mode, change] = useState(1),
    [values, fill] = useState<Record<string, string>>({});
  const [adding, add] = useState(false),
    [settling, settle] = useState(false);
  const [entries, log] = useState<
    { date?: string; title: string; by: string; amount: bigint }[]
  >(
    demo
      ? [
          { title: 'Lunch at the station', by: 'Asha', amount: 54000n },
          { title: 'Cab to the hotel', by: 'You', amount: 90000n },
        ]
      : [],
  );
  const [loaded, setLoaded] = useState(demo);
  const [net, update] = useState<Record<string, bigint>>(
      demo ? { '0': 42000n, '1': 6000n, '2': -48000n } : {},
    ),
    [cursor, next] = useState(''),
    [payments, setPayments] = useState<
      {
        settlementId: string;
        payerId: string;
        recipientId: string;
        amountMinor: bigint;
      }[]
    >([]),
    [recipientId, recipient] = useState(''),
    [payment, pay] = useState('');
  const [debts, setDebts] = useState<
    { payerId: string; recipientId: string; amountMinor: bigint }[]
  >([]);
  const name = (id: string) =>
    members.find((m) => m.userId === id)?.displayName || id;
  const paginated = useRef(false);
  async function refresh(beforeExpenseId = '') {
    if (demo) return;
    paginated.current = Boolean(beforeExpenseId);
    const data = await api.expenses.getBalances(
      { groupId, currency: 'INR', beforeExpenseId },
      api.read,
    );
    update(
      Object.fromEntries(data.balances.map((b) => [b.userId, b.amountMinor])),
    );
    const rows = data.entries.map((e) => ({
      title: e.description,
      by: name(e.payerId),
      amount: e.amountMinor,
      date: new Date(e.createdAt).toLocaleDateString(),
    }));
    log((old) => (beforeExpenseId ? [...old, ...rows] : rows));
    next(data.nextExpenseId);
    setPayments(data.pendingRepayments);
    setDebts(data.debts);
    setLoaded(true);
  }
  useEffect(() => {
    void run(refresh);
    if (demo) return;
    const timer = setInterval(() => {
      if (!paginated.current) void refresh().catch(() => {});
    }, 15_000);
    return () => clearInterval(timer);
  }, [demo, groupId, api]);
  let preview: bigint[] = [];
  try {
    preview = allocate(ids, values, mode, minor(amount)).preview;
  } catch {}
  async function save() {
    if (!description.trim() || !payerId)
      throw Error('Enter a description and payer.');
    const total = minor(amount),
      { shares, preview } = allocate(ids, values, mode, total);
    const data = {
      groupId,
      amount: { currency: 'INR', minorUnits: total },
      description: description.trim(),
      payerId,
      shares,
      splitType: mode,
    };
    if (demo) {
      const next = { ...net };
      next[payerId] = (next[payerId] ?? BigInt(0)) + total;
      ids.forEach((id, i) => (next[id] = (next[id] ?? BigInt(0)) - preview[i]));
      update(next);
    } else
      await api.write('expense', data, (o) =>
        api.expenses.createExpense(data, o),
      );
    if (demo)
      log((old) => [
        { title: data.description, by: name(payerId), amount: total },
        ...old,
      ]);
    add(false);
    describe('');
    setAmount('');
    fill({});
    await refresh();
    return 'Expense recorded.';
  }
  async function record() {
    const n = minor(payment);
    if (!recipientId || recipientId === me || n <= 0)
      throw Error('Select the recipient and enter a positive payment.');
    const data = {
      groupId,
      recipientId,
      amount: { minorUnits: n, currency: 'INR' },
    };
    await api.write('repay', data, (o) =>
      api.expenses.recordSettlement(data, o),
    );
    pay('');
    settle(false);
    await refresh();
    return 'Payment recorded. Waiting for the recipient to confirm.';
  }
  return (
    <>
      <Box kind="between">
        <Box kind="body">
          <Label kind="muted">
            {!loaded
              ? 'Your balance'
              : (net[me] ?? 0) < 0
                ? 'You owe'
                : (net[me] ?? 0) > 0
                  ? 'You’re owed'
                  : 'All settled'}
          </Label>
          <Label kind="value">
            {loaded
              ? format((net[me] ?? 0) < 0 ? -net[me] : (net[me] ?? 0n))
              : '—'}
          </Label>
        </Box>
        <Box kind="row">
          {!demo && (
            <Button
              label={settling ? 'Back' : 'Settle up'}
              on={() => {
                settle(!settling);
                add(false);
              }}
            />
          )}
          <Button
            primary
            label={adding ? 'Cancel' : '+ Add expense'}
            on={() => {
              add(!adding);
              settle(false);
            }}
          />
        </Box>
      </Box>
      {status}
      {!adding &&
        payments.map((p) => (
          <Box kind="card" key={p.settlementId}>
            <Label>
              {name(p.payerId)} → {name(p.recipientId)} ·{' '}
              {format(p.amountMinor)}
            </Label>
            {p.recipientId === me ? (
              <Button
                disabled={pending}
                label="Confirm money received"
                on={() =>
                  run(async () => {
                    if (
                      !(await ui.confirm(
                        'Received ' +
                          format(p.amountMinor) +
                          ' from ' +
                          name(p.payerId) +
                          '?',
                      ))
                    )
                      return;
                    const data = { settlementId: p.settlementId };
                    await api.write('confirm', data, (o) =>
                      api.expenses.confirmSettlement(data, o),
                    );
                    await refresh();
                    return 'Repayment confirmed.';
                  })
                }
              />
            ) : (
              <Label kind="muted">Waiting for confirmation</Label>
            )}
          </Box>
        ))}
      {adding ? (
        <Box kind="card">
          <Label kind="heading">New expense</Label>{' '}
          <Field
            name="Description"
            value={description}
            set={describe}
            hint="Dinner, tickets, fuel…"
          />
          <Field
            name="Amount (₹)"
            type="decimal"
            value={amount}
            set={setAmount}
          />
          <Label>Paid by</Label>
          <Box kind="row">
            {members.map((m) => (
              <Button
                key={m.userId}
                label={m.displayName}
                selected={payerId === m.userId}
                on={() => payer(m.userId)}
              />
            ))}
          </Box>
          <Label>Split method</Label>
          <Box kind="row">
            {['Equal', 'Exact', 'Percentage'].map((x, i) => (
              <Button
                key={x}
                label={x}
                selected={mode === i + 1}
                on={() => {
                  change(i + 1);
                  fill({});
                }}
              />
            ))}
          </Box>
          <Label kind="muted">Included in this split</Label>
          {members.map(({ userId: id, displayName: n }) => (
            <Box kind="row" key={id}>
              <Button
                label={n}
                selected={ids.includes(id)}
                on={() =>
                  select(
                    ids.includes(id)
                      ? ids.filter((v) => v !== id)
                      : [...ids, id],
                  )
                }
              />
              {ids.includes(id) && mode !== 1 && (
                <Field
                  name={n + (mode === 2 ? ' ₹' : ' %')}
                  value={values[id] || ''}
                  type="decimal"
                  set={(v) => fill({ ...values, [id]: v })}
                />
              )}
              {preview[ids.indexOf(id)] !== undefined && (
                <Label>{format(preview[ids.indexOf(id)])}</Label>
              )}
            </Box>
          ))}
          <Button
            label="Save expense"
            primary
            selected
            disabled={pending}
            on={() => run(save)}
          />
        </Box>
      ) : settling ? (
        <Box kind="card">
          {' '}
          <Label kind="heading">Record a repayment</Label>
          <Label kind="muted">
            Only record money already paid. The recipient confirms it.
          </Label>
          <Box kind="row">
            {members
              .filter((m) => m.userId !== me)
              .map((m) => (
                <Button
                  key={m.userId}
                  label={m.displayName}
                  selected={recipientId === m.userId}
                  on={() => recipient(m.userId)}
                />
              ))}
          </Box>
          <Field name="Paid (₹)" value={payment} set={pay} type="decimal" />
          <Button
            label="Record payment"
            disabled={pending}
            on={() => run(record)}
          />
        </Box>
      ) : (
        <Box kind="grid">
          <Box kind="list">
            <Label kind="heading">
              {demo ? 'Recent expenses' : 'Expense history'}
            </Label>
            {!entries.length && (
              <Label kind="muted">
                {loaded ? 'No expenses yet.' : 'Loading expenses…'}
              </Label>
            )}
            {entries.map((e, i) => (
              <Box kind="entry" key={i}>
                <ui.Avatar name={e.by} />
                <Box kind="body">
                  <Label>{e.title}</Label>
                  <Label kind="muted">
                    {e.by} paid{e.date ? ' · ' + e.date : ''}
                  </Label>
                </Box>
                <Label>{format(e.amount)}</Label>
              </Box>
            ))}
            {!!cursor && (
              <Button
                disabled={pending}
                label="Older expenses"
                on={() => run(() => refresh(cursor))}
              />
            )}
          </Box>
          <Box kind="list">
            <Box kind="between">
              <Label kind="heading">Member balances</Label>
            </Box>
            {members.map((m) => {
              const n = net[m.userId] ?? 0n;
              return (
                <Box kind="entry" key={m.userId}>
                  <ui.Avatar name={m.displayName} />
                  <Box kind="body">
                    <Label>{m.displayName}</Label>
                    <Label kind="muted">
                      {!loaded
                        ? 'Unavailable'
                        : n > 0
                          ? 'Gets back'
                          : n < 0
                            ? 'Owes'
                            : 'Settled'}
                    </Label>
                  </Box>
                  <Label kind={n > 0 ? 'good' : n < 0 ? 'error' : 'muted'}>
                    {loaded ? format(n < 0 ? -n : n) : '—'}
                  </Label>
                </Box>
              );
            })}
            {debts.map((d) => (
              <Label key={d.payerId + d.recipientId}>
                {name(d.payerId)} → {name(d.recipientId)} ·{' '}
                {format(d.amountMinor)}
              </Label>
            ))}
          </Box>
        </Box>
      )}
    </>
  );
}

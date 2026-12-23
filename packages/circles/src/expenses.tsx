import { useState, useEffect } from 'react';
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
  const [loaded, setLoaded] = useState(demo);
  const [net, update] = useState<Record<string, bigint>>({}),
    [settlementId, confirmId] = useState(''),
    [recipientId, recipient] = useState(''),
    [payment, pay] = useState('');
  const [debts, setDebts] = useState<
    { payerId: string; recipientId: string; amountMinor: bigint }[]
  >([]);
  const name = (id: string) =>
    members.find((m) => m.userId === id)?.displayName || id;
  async function refresh() {
    if (demo) return;
    setLoaded(false);
    setDebts([]);
    const data = await api.expenses.getBalances(
      { groupId, currency: 'INR' },
      api.read,
    );
    update(
      Object.fromEntries(data.balances.map((b) => [b.userId, b.amountMinor])),
    );
    setDebts(data.debts);
    setLoaded(true);
  }
  useEffect(() => {
    void run(refresh);
  }, []);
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
    const result = await api.write('repay', data, (o) =>
      api.expenses.recordSettlement(data, o),
    );
    pay('');
    return (
      'Share this confirmation ID with the recipient: ' + result.settlementId
    );
  }
  return (
    <>
      <Box kind="hero">
        <Label kind="muted">YOUR BALANCE · INR</Label>
        <Label kind="value">
          {loaded ? format(net[me] ?? BigInt(0)) : '—'}
        </Label>
        <Label>
          {!loaded
            ? 'Balance unavailable'
            : (net[me] ?? 0) < 0
              ? 'You owe the group'
              : (net[me] ?? 0) > 0
                ? 'The group owes you'
                : 'No outstanding balance shown'}
        </Label>
      </Box>
      {status}
      <Box kind="grid">
        <Box kind="card">
          <Label kind="heading">Add an expense</Label>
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
            selected
            disabled={pending}
            on={() => run(save)}
          />
        </Box>
        <Box kind="card">
          <Label kind="heading">Balances</Label>
          {members.map((m) => (
            <Box kind="row" key={m.userId}>
              <Label>{m.displayName}</Label>
              <Label kind="heading">
                {loaded ? format(net[m.userId] ?? BigInt(0)) : '—'}
              </Label>
            </Box>
          ))}
          {!demo && (
            <>
              <Button label="Refresh balances" on={() => run(refresh)} />
              {debts.map((d) => (
                <Label key={d.payerId + d.recipientId}>
                  {name(d.payerId)} → {name(d.recipientId)} ·{' '}
                  {format(d.amountMinor)}
                </Label>
              ))}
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
              <Field
                name="Confirmation ID"
                value={settlementId}
                set={confirmId}
              />
              <Button
                label="Confirm money received"
                on={() =>
                  run(async () => {
                    if (
                      !settlementId.trim() ||
                      !(await ui.confirm('Confirm you received this payment?'))
                    )
                      return;
                    const data = { settlementId: settlementId.trim() };
                    await api.write('confirm', data, (o) =>
                      api.expenses.confirmSettlement(data, o),
                    );
                    confirmId('');
                    await refresh();
                    return 'Repayment confirmed.';
                  })
                }
              />
            </>
          )}
        </Box>
      </Box>
    </>
  );
}

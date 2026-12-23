const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  allocate,
  minor,
  time,
  local,
  safeLink,
  client,
} = require('../dist/api');
test('minor units stay exact and invalid amounts are rejected', () => {
  assert.equal(minor('900719925474099.13'), 90071992547409913n);
  for (const input of ['-5', '0.222', '1e3', 'NaN', ''])
    assert.throws(() => minor(input));
});
test('split previews preserve every paisa across all modes', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(allocate(ids, {}, 1, 10000n).preview, [3334n, 3333n, 3333n]);
  assert.deepEqual(
    allocate(ids, { a: '1', b: '0.50', c: '1.25' }, 2, 275n).preview,
    [100n, 50n, 125n],
  );
  for (let n = 1n; n <= 1000n; n++) {
    const result = allocate(ids, { a: '33.33', b: '33.33', c: '33.34' }, 3, n);
    assert.equal(
      result.preview.reduce((a, b) => a + b),
      n,
    );
  }
  assert.throws(() => allocate(ids, { a: '40' }, 3, 1n));
  assert.throws(() => allocate(ids, { a: '1' }, 2, 1n));
});
test('date and storage inputs are validated', () => {
  const date = '2028-03-10T11:25';
  assert.equal(local(Number(time(date).seconds) * 1000), date);
  assert.throws(() => time('2028-02-31T12:00'));
  assert.throws(() => safeLink('javascript:alert(1)'));
  assert.equal(
    safeLink('https://example.com/image'),
    'https://example.com/image',
  );
});
test('ambiguous retries use the same key and successful submits get a fresh key', async () => {
  let seq = 0;
  const api = client({}, () => String(++seq));
  const keys = [];
  async function send({ headers }) {
    keys.push(headers['idempotency-key']);
    if (keys.length === 1) throw Error('Timeout');
  }
  await assert.rejects(api.write('expense', { n: 1n }, send));
  await api.write('expense', { n: 1n }, send);
  await api.write('expense', { n: 1n }, send);
  assert.deepEqual(keys, ['1', '1', '2']);
});

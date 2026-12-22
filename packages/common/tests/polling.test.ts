import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_POLL_INTERVALS_MS,
  ETAG_HEADER,
  IF_MODIFIED_SINCE_HEADER,
  IF_NONE_MATCH_HEADER,
  IF_RESOURCE_VERSION_HEADER,
  InMemoryVersionTracker,
  LAST_MODIFIED_HEADER,
  POLL_INTERVAL_HEADER,
  RESOURCE_VERSION_HEADER,
  applyPollingResponseHeaders,
  buildResourceVersionKey,
  clampPollIntervalMs,
  createResourceVersion,
  evaluateConditionalRequest,
  formatStrongEtag,
  formatWeakEtag,
  isEtagMatch,
  parseIfNoneMatch,
  readConditionalRequestHeaders,
} from '../src';

test('etag formatting, parsing, and matching handle strong, weak, lists, and wildcard', () => {
  assert.equal(formatStrongEtag('v1-100'), '"v1-100"');
  assert.equal(formatStrongEtag('W/"v1-100"'), '"v1-100"');
  assert.equal(formatWeakEtag('v1-100'), 'W/"v1-100"');
  assert.throws(() => formatStrongEtag('bad\r\nheader'));

  assert.deepEqual(parseIfNoneMatch('W/"a", "b", c'), ['"a"', '"b"', '"c"']);
  assert.equal(isEtagMatch('"a", W/"v1-100"', '"v1-100"'), true);
  assert.equal(isEtagMatch('*', '"anything"'), true);
  assert.equal(isEtagMatch('"other"', '"v1-100"'), false);
});

test('evaluateConditionalRequest supports If-None-Match, version token, and If-Modified-Since', () => {
  const updatedAt = '2026-12-22T03:00:00.000Z';
  const meta = createResourceVersion({ revision: 3, updatedAt, pollIntervalMs: 500 });

  assert.equal(meta.pollIntervalMs, 1000);
  assert.equal(evaluateConditionalRequest({ ifNoneMatch: meta.etag }, meta).reason, 'etag_match');
  assert.equal(evaluateConditionalRequest({ ifNoneMatch: `W/${meta.etag}` }, meta).notModified, true);
  assert.equal(evaluateConditionalRequest({ ifVersion: meta.version }, meta).reason, 'version_match');
  assert.equal(
    evaluateConditionalRequest({ ifModifiedSince: '2026-12-22T03:00:01.000Z' }, meta).reason,
    'not_modified_since',
  );
  assert.equal(
    evaluateConditionalRequest({ ifModifiedSince: '2026-12-22T02:59:59.000Z' }, meta).reason,
    'modified',
  );
  assert.equal(
    evaluateConditionalRequest({ ifNoneMatch: '"stale"', ifVersion: 'old' }, meta).notModified,
    false,
  );
});

test('polling headers and InMemoryVersionTracker manage revisions cleanly', () => {
  const reqHeaders = new Headers({
    [IF_NONE_MATCH_HEADER]: '"1-100"',
    [IF_RESOURCE_VERSION_HEADER]: '1-100',
    [IF_MODIFIED_SINCE_HEADER]: 'Tue, 22 Dec 2026 03:00:00 GMT',
  });
  assert.deepEqual(readConditionalRequestHeaders(reqHeaders), {
    ifNoneMatch: '"1-100"',
    ifVersion: '1-100',
    ifModifiedSince: 'Tue, 22 Dec 2026 03:00:00 GMT',
  });

  const tracker = new InMemoryVersionTracker();
  assert.equal(tracker.get('Group', 'ABC'), null);
  const v1 = tracker.bump('Group', 'ABC', '2026-12-22T03:00:00.000Z');
  const v2 = tracker.bump('group', 'abc', '2026-12-22T03:05:00.000Z');
  assert.notEqual(v1.version, v2.version);
  assert.equal(tracker.get('group', 'abc')?.etag, v2.etag);

  const resHeaders = new Headers();
  applyPollingResponseHeaders(resHeaders, { ...v2, pollIntervalMs: DEFAULT_POLL_INTERVALS_MS.rules });
  assert.equal(resHeaders.get(ETAG_HEADER), v2.etag);
  assert.equal(resHeaders.get(RESOURCE_VERSION_HEADER), v2.version);
  assert.equal(resHeaders.get(POLL_INTERVAL_HEADER), String(DEFAULT_POLL_INTERVALS_MS.rules));
  assert.ok(resHeaders.get(LAST_MODIFIED_HEADER));

  assert.equal(buildResourceVersionKey('Rules', 'Global'), 'rules:global');
  assert.throws(() => buildResourceVersionKey('bad type!', 'id'));
  assert.equal(clampPollIntervalMs(999_999), 300_000);
  assert.equal(clampPollIntervalMs(Number.NaN, { fallbackMs: 12_000 }), 12_000);
  assert.equal(tracker.delete('group', 'abc'), true);
  assert.equal(tracker.get('group', 'abc'), null);
});

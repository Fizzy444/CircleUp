import assert from 'node:assert/strict';
import * as d from '../src/events/domain';
const s={seconds:123,nanos:123000000};
assert.deepEqual(d.stamp(d.instant(s)),s);
assert(!d.valid(d.instant(s),d.instant(s)));
assert(!d.valid(d.instant({nanos:-1}),new Date()));
assert(d.valid(d.instant(s),new Date()));

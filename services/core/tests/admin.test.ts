import assert from 'node:assert/strict';
import * as d from '../src/admin/domain';
assert(d.coordinates(0,0));
assert(d.coordinates(-90,180));
assert(!d.coordinates(91,0));
assert(!d.coordinates(NaN,0));
assert(!d.radius(0));
assert(d.radius(100000));

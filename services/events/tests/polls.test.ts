import assert from 'node:assert/strict';
import * as d from '../src/polls/domain';
assert(d.tally(['a','b'],{x:0,y:1},true).tie);
assert.equal(d.tally(['a','b'],{x:1},true).winner,'b');
assert.equal(d.tally(['a','b'],{},true).winner,'');
assert.equal(d.tally(['a','b'],{x:0},false).winner,'');

import assert from 'node:assert/strict';
import * as d from '../src/expenses/domain';
for(let i=1n;i<=1000n;i++) {
  for(const mode of [1,3]){
    const rows=d.split(i,mode,[3333,3333,3334].map((p,j)=>({userId:String(j),percentageBasisPoints:mode===3?p:undefined})));
    assert.equal(rows.reduce((n,s)=>n+s.amountMinor,0n),i);
  }
}
assert.throws(()=>d.split(1n,2,[{userId:'a',amountMinor:'2'}]));
assert.equal(d.split(5n,2,[{userId:'x',amountMinor:'5'}])[0].amountMinor,5n);
assert.equal(d.simplify(new Map([['a',5n],['b',-3n],['c',-2n]])).length,2);

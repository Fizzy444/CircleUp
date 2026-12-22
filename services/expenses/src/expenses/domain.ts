export type Allocation = { userId:string; amountMinor?:unknown; percentageBasisPoints?:number };
export function minor(raw: unknown) {
  const value = String(raw);
  if (!/^\d{1,19}$/.test(value) || BigInt(value)>9223372036854775807n) throw Error('Invalid minor units');
  return BigInt(value);
}
export function split(total: bigint, mode:number, list:Allocation[]) {
  if (total<=0n || !list.length || new Set(list.map(s=>s.userId)).size!==list.length) throw Error('Invalid shares');
  const divisor = mode===1 ? BigInt(list.length) : 10000n;
  let sum = 0n;
  const rows = list.map(({userId,amountMinor,percentageBasisPoints:p})=>{
    if ((mode===2)!=(amountMinor!=null) || (mode===3)!=(p!=null)) throw Error('Wrong allocation fields');
    if (mode===2) return {userId,amountMinor:minor(amountMinor),fraction:0n};
    if (mode!==1 && (mode!==3 || !Number.isInteger(p) || p!<0 || p!>10000)) throw Error('Bad percentage');
    const weight = mode===1 ? 1n : BigInt(p!);
    sum+=weight;
    return {userId,amountMinor:total*weight/divisor,percentageBasisPoints:p,fraction:total*weight%divisor};
  });
  const left = total-rows.reduce((n,s)=>n+s.amountMinor,0n);
  if (mode===2 ? left!==0n : sum!==divisor) throw Error('Allocations do not match total');
  const ranked = [...rows].sort((a,b)=>Number(b.fraction-a.fraction));
  for(let i=0;i<Number(left);i++) ranked[i].amountMinor++;
  return rows.map(({fraction,...rest})=>rest);
}
export function simplify(net:Map<string,bigint>) {
  const rows = [...net].map(([userId,value])=>({userId,value})).sort((a,b)=>Number(b.value-a.value));
  const debts = [];
  let i=0,j=rows.length-1;
  while(i<j && rows[i].value>0n && rows[j].value<0n){
    const amount=rows[i].value < -rows[j].value ? rows[i].value : -rows[j].value;
    debts.push({payerId:rows[j].userId,recipientId:rows[i].userId,amountMinor:String(amount)});
    rows[i].value-=amount;
    rows[j].value+=amount;
    if(!rows[i].value)i++;
    if(!rows[j].value)j--;
  }
  return debts;
}

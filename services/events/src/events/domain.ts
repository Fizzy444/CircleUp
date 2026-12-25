export type Stamp={seconds?:unknown;nanos?:number};
export function instant(value:Stamp){
  const n=value?.nanos??0;
  if(!value || !Number.isInteger(n)||n<0||n>=1e9)return new Date(NaN);
  return new Date(Number(String(value.seconds??0))*1000+Math.floor(n/1e6));
}
export function valid(start:Date,end:Date){return start.getTime()>0 && end>start && end.getUTCFullYear()<=9999;}
export function stamp(date:Date){return {seconds:Math.floor(date.getTime()/1000),nanos:date.getUTCMilliseconds()*1e6};}
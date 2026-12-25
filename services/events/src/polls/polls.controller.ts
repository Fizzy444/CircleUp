import { Controller } from '@nestjs/common';
import { GrpcMethod } from '@nestjs/microservices';
import { Metadata,status } from '@grpc/grpc-js';
import { randomUUID } from 'node:crypto';
import { Observable,exhaustMap,interval,startWith,takeWhile } from 'rxjs';
import { actor,check,db,member,mutate,uuid,Tx } from '../events/support';
import { enqueue,flush } from '../events/outbox';
import { tally } from './domain';

type Poll={id:string; group_id:string; owner_id:string; question:string; options:string[]; votes:Record<string,number>; deadline:Date; closed:boolean};
type Id={pollId:string};
async function get(tx:Tx,id:string,lock=false){
  const [p]=lock ? await tx.$queryRaw<Poll[]>`SELECT * FROM poll WHERE id=${id}::uuid FOR UPDATE`
    :await tx.$queryRaw<Poll[]>`SELECT * FROM poll WHERE id=${id}::uuid`;
  check(p,'Unknown poll',status.NOT_FOUND);
  return p;
}
async function finish(tx:Tx,p:Poll){
  if(p.closed)return;
  const result=tally(p.options,p.votes,true);
  await tx.$executeRaw`UPDATE poll SET closed=true,winner=${result.winner} WHERE id=${p.id}::uuid`;
  for(const userId of new Set([p.owner_id,...Object.keys(p.votes)]))
    await enqueue(tx,'notification.requested',{userId,templateKey:'poll.closed',deduplicationKey:p.id+'-'+userId});
}
let sweeping=false;
async function due(){
  if(sweeping)return;
  sweeping=true;
  try{
    const pending=await db.$queryRaw<{id:string}[]>`SELECT id FROM poll WHERE NOT closed AND deadline<=now() LIMIT 1`;
    if(!pending.length)return;
    await db.$transaction(async tx=>{
      const rows=await tx.$queryRaw<Poll[]>`SELECT * FROM poll WHERE NOT closed AND deadline<=now() LIMIT 10 FOR UPDATE SKIP LOCKED`;
      for(const p of rows)await finish(tx,p);
    },{maxWait:10_000,timeout:15_000});
    await flush();
  }finally{sweeping=false;}
}
@Controller()
export class PollsController {
  private timer?: NodeJS.Timeout;
  onModuleInit(){ this.timer=setInterval(()=>void due().catch(err=>console.error('Poll sweep failed:',err instanceof Error?err.message:err)),5000); }
  onModuleDestroy(){clearInterval(this.timer);}
  @GrpcMethod('PollsService','CreatePoll')
  async create(r:{groupId:string;question:string;options:string[];closesAt:string},md:Metadata){
    const group=uuid(r.groupId),owner=actor(md);
    await member(md,group);
    const options=(r.options??[]).map(s=>s.trim());
    check(r.question?.trim()&&options.length>=2&&options.length<=20&&options.every(s=>s&&s.length<=200)&&new Set(options).size===options.length,'Invalid options');
    return mutate(md,'createPoll',r,async tx=>{
      const id=randomUUID(),end=new Date(r.closesAt);
      check(end.getTime()>Date.now(),'Future deadline required');
      await tx.$executeRaw`INSERT INTO poll(id,group_id,owner_id,question,options,deadline) VALUES (${id}::uuid,${group}::uuid,${owner}::uuid,${r.question},${JSON.stringify(options)}::jsonb,${end})`;
      return {pollId:id};
    });
  }
  @GrpcMethod('PollsService','Vote')
  async vote(r:Id & {option:number},md:Metadata){
    const id=uuid(r.pollId);
    await member(md,(await get(db,id)).group_id);
    return mutate(md,'vote',r,async tx=>{
      const p=await get(tx,id,true);
      check(!p.closed&&p.deadline.getTime()>Date.now(),'Voting ended',status.FAILED_PRECONDITION);
      check(Number.isInteger(r.option)&&r.option>=0&&r.option<p.options.length,'Invalid option');
      p.votes[actor(md)]=r.option;
      await tx.$executeRaw`UPDATE poll SET votes=${JSON.stringify(p.votes)}::jsonb WHERE id=${id}::uuid`;
      return {pollId:id};
    });
  }
  @GrpcMethod('PollsService','ClosePoll')
  async close(r:Id,md:Metadata){
    const p=await get(db,uuid(r.pollId));
    const role=await member(md,p.group_id);
    check(p.owner_id===actor(md)||['ADMIN','OWNER'].includes(role),'Owner required',status.PERMISSION_DENIED);
    return mutate(md,'closePoll',r,async tx=>{
      await finish(tx,await get(tx,p.id,true));
      return {pollId:p.id};
    });
  }
  @GrpcMethod('PollsService','GetResults')
  async results(r:Id,md:Metadata){
    const p=await get(db,uuid(r.pollId));
    await member(md,p.group_id);
    return {question:p.question,...tally(p.options,p.votes,p.closed)};
  }
  @GrpcMethod('PollsService','WatchResults')
  watch(r:Id,md:Metadata):Observable<unknown>{
    return interval(2000).pipe(startWith(0),exhaustMap(()=>this.results(r,md)),takeWhile(x=>!x.closed,true));
  }
}

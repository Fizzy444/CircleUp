import { Controller } from '@nestjs/common';
import { GrpcMethod,RpcException } from '@nestjs/microservices';
import { Metadata,status } from '@grpc/grpc-js';
import { actor,check,client,db,member,mutate,uuid,Tx } from './support';
import { enqueue,flush } from './outbox';
import { instant,stamp,valid,Stamp } from './domain';

type Details={title:string;description?:string;location?:string;startsAt:Stamp;endsAt:Stamp};
type Id={eventId:string};
function fields(r:Details){
  const startsAt=instant(r.startsAt),endsAt=instant(r.endsAt);
  check(valid(startsAt,endsAt)&&r.title?.trim()&&r.title.length<=200,'Invalid title or time range');
  return {title:r.title.trim(),description:r.description??null,location:r.location??null,startsAt,endsAt};
}
const calls=client('calls','CallsService',process.env.CALLS_GRPC_ADDRESS??'localhost:50055');
async function access(r:Id,md:Metadata,manage=false){
  const e=await db.event.findUnique({where:{id:uuid(r.eventId)}});
  check(e,'Unknown event',status.NOT_FOUND);
  const role=await member(md,e.groupId);
  check(!manage||actor(md)===e.creatorId||['OWNER','ADMIN'].includes(role),'Event owner required',status.PERMISSION_DENIED);
  return e;
}
async function lock(tx:Tx,id:string){
  const rows=await tx.$queryRaw<unknown[]>`SELECT id FROM "Event" WHERE id=${id}::uuid AND status='SCHEDULED' FOR UPDATE`;
  check(rows.length,'Event cancelled',status.FAILED_PRECONDITION);
}
async function create(tx:Tx,groupId:string,creatorId:string,r:Details){
  const e=await tx.event.create({data:{groupId,creatorId,...fields(r)}});
  await enqueue(tx,'event.created',{groupId,eventId:e.id});
  return {eventId:e.id};
}
@Controller()
export class EventsController {
  private timer?:NodeJS.Timeout;
  onModuleInit(){this.timer=setInterval(()=>void flush().catch(()=>console.error('Outbox retry pending')),2000);}
  onModuleDestroy(){clearInterval(this.timer);}
  @GrpcMethod('EventsService','CreateEvent')
  async createEvent(r:Details & {groupId:string},md:Metadata){
    await member(md,r.groupId);
    return mutate(md,'createEvent',r,tx=>create(tx,r.groupId,actor(md),r));
  }
  @GrpcMethod('EventsService','CreateFromPoll')
  async fromPoll(r: {pollId:string;groupId:string;startsAt:Stamp;endsAt:Stamp},md:Metadata){
    const role=await member(md,r.groupId);
    return mutate(md,'fromPoll',r,async tx=>{
      const [table]=await tx.$queryRaw<{ready:boolean}[]>`SELECT to_regclass('poll') IS NOT NULL AS ready`;
      check(table.ready,'Poll migration required',status.FAILED_PRECONDITION);
      const [poll]=await tx.$queryRaw<{owner_id:string;winner:string}[]>`SELECT owner_id,winner FROM poll WHERE id=${uuid(r.pollId)}::uuid AND group_id=${r.groupId}::uuid AND closed FOR UPDATE`;
      check(poll?.winner,'Closed poll with unique winner required');
      check(poll.owner_id===actor(md)||['OWNER','ADMIN'].includes(role),'Poll owner required',status.PERMISSION_DENIED);
      const [old]=await tx.$queryRaw<{event_id:string}[]>`SELECT event_id FROM poll_event WHERE poll_id=${r.pollId}::uuid`;
      if(old)return {eventId:old.event_id};
      const result=await create(tx,r.groupId,actor(md),{...r,title:poll.winner});
      await tx.$executeRaw`INSERT INTO poll_event VALUES (${r.pollId}::uuid,${result.eventId}::uuid)`;
      return result;
    });
  }
  @GrpcMethod('EventsService','EditEvent')
  async edit(r:Details & Id,md:Metadata){
    const {id}=await access(r,md,true);
    return mutate(md,'editEvent',r,async tx=>{
      await lock(tx,id);
      await tx.event.update({where:{id},data:fields(r)});
      return {eventId:id};
    });
  }
  @GrpcMethod('EventsService','CancelEvent')
  async cancelEvent(r:Id,md:Metadata){
    const e=await access(r,md,true);
    return mutate(md,'cancelEvent',r,async tx=>{
      await lock(tx,e.id);
      await tx.event.update({where:{id:e.id},data:{status:'CANCELLED',cancelledAt:new Date()}});
      await tx.eventReminder.updateMany({where:{eventId:e.id,status:'PENDING'},data:{status:'CANCELLED'}});
      await enqueue(tx,'event.cancelled',{groupId:e.groupId,eventId:e.id});
      return {eventId:e.id};
    });
  }
  @GrpcMethod('EventsService','SetRSVP')
  async setRSVP(r:Id & {response:number},md:Metadata){
    const {id:eventId}=await access(r,md),userId=actor(md);
    const response=([null,'GOING','DECLINED','MAYBE'] as const)[r.response];
    check(response,'Invalid response');
    return mutate(md,'rsvp',r,async tx=>{
      await lock(tx,eventId);
      const row=await tx.eventRSVP.upsert({where:{eventId_userId:{eventId,userId}},create:{eventId,userId,response},update:{response}});
      return {rsvpId:row.id};
    });
  }
  @GrpcMethod('EventsService','ListEvents')
  async list(r:{groupId:string;cursor?:string},md:Metadata){
    await member(md,r.groupId);
    const rows=await db.event.findMany({where:{groupId:r.groupId,id:r.cursor?{gt:uuid(r.cursor)}:undefined},orderBy:{id:'asc'},take:51});
    return {events:rows.slice(0,50).map(e=>({...e,eventId:e.id,startsAt:stamp(e.startsAt),endsAt:stamp(e.endsAt)})),cursor:rows.length>50?rows[49].id:''};
  }
  @GrpcMethod('EventsService','StartEventCall')
  async start(r:Id,md:Metadata){
    const e=await access(r,md,true);
    check(e.status==='SCHEDULED' && e.endsAt>new Date(),'Event inactive');
    return mutate(md,'eventCall',r,()=>new Promise<{callId:string}>((ok,reject)=>{
      calls.startCall({groupId:e.groupId,eventId:e.id,type:1},md,{deadline:Date.now()+2500},
        (err:Error|null,data:{callId:string})=>err?reject(new RpcException({code:status.UNAVAILABLE,message:'Call unavailable'})):ok({callId:data.callId}));
    }));
  }
}

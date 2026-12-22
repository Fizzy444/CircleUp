import { randomUUID } from 'node:crypto';
import { Queue } from 'bullmq';
import { db,Tx } from './support';

export async function enqueue(tx:Tx,name:string,payload:object){
  const id=randomUUID();
  const body={eventId:id,requestId:randomUUID(),occurredAt:new Date().toISOString(),name,version:1,payload};
  await tx.$executeRaw`INSERT INTO event_outbox VALUES (${id}::uuid,${JSON.stringify(body)}::jsonb)`;
}
const queues=new Map<string,Queue>();
let running=false;
export async function flush(){
  if(running || process.env.EVENT_BUS_ENABLED!=='true')return;
  running=true;
  try{
    const rows=await db.$queryRaw<{id:string;body:{name:string}}[]>`SELECT * FROM event_outbox LIMIT 50`;
    for(const row of rows){
      const targets=row.body.name==='event.cancelled'?['notifications','calls']:['notifications'];
      for(const target of targets){
        const name=(process.env.EVENT_BUS_PREFIX||'circleup-events')+'.'+target;
        let queue=queues.get(name);
        if(!queue){
          const url=new URL(process.env.REDIS_URL||'redis://localhost:6379');
          queue=new Queue(name,{connection:{host:url.hostname,port:Number(url.port||6379),password:decodeURIComponent(url.password)||undefined,
            username:decodeURIComponent(url.username)||undefined,tls:url.protocol==='rediss:'?{}:undefined}});
          queues.set(name,queue);
        }
        await queue.add(row.body.name,row.body,{jobId:row.id,attempts:5,backoff:{type:'exponential',delay:1000},removeOnComplete:1000});
      }
      await db.$executeRaw`DELETE FROM event_outbox WHERE id=${row.id}::uuid`;
    }
  }finally{running=false;}
}

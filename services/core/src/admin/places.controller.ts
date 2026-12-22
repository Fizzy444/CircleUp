import { Controller, Inject } from '@nestjs/common';
import { GrpcMethod, RpcException } from '@nestjs/microservices';
import { Metadata, status } from '@grpc/grpc-js';
import { createHash,randomUUID } from 'node:crypto';
import { isUuid } from '@circleup/common';
import { PrismaClient } from '../../generated/prisma';
import { getActorContext, Roles } from '../auth/grpc-auth.guard';
import { coordinates,radius } from './domain';

type Point={latitude:number;longitude:number};
type Place=Point & {placeId?:string;name:string;address:string;active?:boolean};
type Result=Place & {distanceMeters:number};
function invalid(message:string):never{
  throw new RpcException({code:status.INVALID_ARGUMENT,message});
}

@Controller()
export class PlacesController {
  constructor(@Inject(PrismaClient) private readonly db:PrismaClient){}

  @Roles('ADMIN')
  @GrpcMethod('PlacesService','SavePlace')
  async save(r:Place,md:Metadata){
    const actor=getActorContext(md);
    if(!actor.roles.includes('ADMIN'))throw new RpcException({code:status.PERMISSION_DENIED,message:'Admin required'});
    const key=String(md.get('idempotency-key')[0]??'');
    if(!key.trim()||key.length>128)invalid('Expected idempotency-key');
    if(!coordinates(r.latitude,r.longitude)||!r.name?.trim()||r.name.length>200||!r.address?.trim()||r.address.length>500)invalid('Invalid place');
    if(r.placeId!==undefined&&!isUuid(r.placeId))invalid('Invalid place ID');
    const scope=actor.userId+':place:'+key;
    const hash=createHash('sha256').update(JSON.stringify(r)).digest('hex');
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope},0))::text`;
      const [prior]=await tx.$queryRaw<{hash:string;id:string}[]>`SELECT hash,id FROM place_request WHERE scope=${scope}`;
      if(prior){
        if(prior.hash!==hash)throw new RpcException({code:status.ALREADY_EXISTS,message:'Key already used'});
        return {placeId:prior.id};
      }
      const id=r.placeId??randomUUID();
      if(r.placeId){
        const count=await tx.$executeRaw`UPDATE recommended_place SET name=${r.name.trim()},address=${r.address.trim()},
          latitude=${r.latitude},longitude=${r.longitude},active=COALESCE(${r.active??null}::boolean,active) WHERE id=${id}::uuid`;
        if(!count)throw new RpcException({code:status.NOT_FOUND,message:'Unknown place'});
      }else{
        await tx.$executeRaw`INSERT INTO recommended_place(id,name,address,latitude,longitude,active)
          VALUES (${id}::uuid,${r.name.trim()},${r.address.trim()},${r.latitude},${r.longitude},${r.active??true})`;
      }
      await tx.auditLog.create({data:{actorId:actor.userId,action:r.placeId?'place.updated':'place.created',
        resourceType:'recommended_place',resourceId:id,details:{requestId:actor.requestId}}});
      await tx.$executeRaw`INSERT INTO place_request VALUES (${scope},${hash},${id}::uuid)`;
      return {placeId:id};
    });
  }

  @Roles('ADMIN','USER','MODERATOR')
  @GrpcMethod('PlacesService','Nearby')
  async nearby(r:Point & {radiusMeters:number;limit?:number},md:Metadata){
    getActorContext(md);
    if(!coordinates(r.latitude,r.longitude)||!radius(r.radiusMeters))invalid('Invalid coordinates or radius');
    const limit=Math.min(r.limit||20,100);
    // Haversine in metres, including the antimeridian. Clamp floating point drift.
    const places=await this.db.$queryRaw<Result[]>`
      WITH distances AS (
        SELECT id AS "placeId",name,address,latitude,longitude,
         12742000*asin(sqrt(least(1.0,
           power(sin(radians(latitude-${r.latitude}::float8)/2),2)
           +cos(radians(latitude))*cos(radians(${r.latitude}::float8))
           *power(sin(radians(longitude-${r.longitude}::float8)/2),2)
         ))) AS "distanceMeters"
        FROM recommended_place WHERE active
        AND latitude BETWEEN ${r.latitude}::float8-${r.radiusMeters}/110000.0 AND ${r.latitude}::float8+${r.radiusMeters}/110000.0
      ) SELECT * FROM distances WHERE "distanceMeters"<=${r.radiusMeters} ORDER BY "distanceMeters","placeId" LIMIT ${limit}`;
    return {places};
  }
}

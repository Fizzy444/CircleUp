import { Metadata, credentials, loadPackageDefinition, status } from '@grpc/grpc-js';
import { loadSync } from '@grpc/proto-loader';
import { RpcException } from '@nestjs/microservices';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { PrismaClient, Prisma } from '../../generated/prisma';

export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export function check(value: unknown, message: string, code: status = status.INVALID_ARGUMENT): asserts value {
  if (!value) throw new RpcException({ code, message });
}
export function uuid(id: string) {
  check(typeof id === 'string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id), 'Invalid UUID');
  return id.toLowerCase();
}
export function actor(md: Metadata) {
  const ids = md.get('x-actor-id');
  check(ids.length === 1, 'Authenticated actor required', status.UNAUTHENTICATED);
  return uuid(String(ids[0]));
}
const root = resolve(__dirname, '../../../../packages/proto');
export function client(domain: string, service: string, address: string) {
  const pkg = loadPackageDefinition(loadSync(resolve(root, domain + '/v1/' + domain + '.proto'), { includeDirs: [root] })) as any;
  return new pkg[domain].v1[service](address, credentials.createInsecure());
}
const groups = client('groups', 'GroupsService', process.env.CORE_GRPC_ADDRESS ?? 'localhost:50051');
export async function member(md: Metadata, groupId: string, userId = actor(md)): Promise<string> {
  uuid(groupId);
  uuid(userId);
  const result = await new Promise<{ membershipId: string; groupRole: string }>((ok, reject) =>
    groups.getMembership({ groupId, userId }, md, { deadline: Date.now() + 2500 },
      (err: Error | null, data: { membershipId: string; groupRole: string }) =>
        err ? reject(new RpcException({code: status.UNAVAILABLE, message: 'Membership verification failed'})) : ok(data)));
  check(result?.membershipId, 'Membership required', status.PERMISSION_DENIED);
  return result.groupRole;
}

// Serialize identical retries and persist the response alongside the domain write.
export async function mutate<T>(md: Metadata, method: string, input: unknown, write: (tx: Tx, key: string) => Promise<T>): Promise<T> {
  const id = actor(md);
  const keys = md.get('idempotency-key');
  const key = String(keys[0] ?? '');
  check(keys.length === 1 && key.trim() && key.length <= 128, 'Expected idempotency-key');
  const scope = id + ':' + method + ':' + key;
  const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${scope},0))::text`;
    const [old] = await tx.$queryRaw<{hash:string; result:T}[]>`SELECT hash,result FROM "expensesRequest" WHERE scope=${scope}`;
    if (old) {
      check(old.hash === hash, 'Key reused with different payload', status.ALREADY_EXISTS);
      return old.result;
    }
    const result = await write(tx,key);
    await tx.$executeRaw`INSERT INTO "expensesRequest" VALUES (${scope},${hash},${JSON.stringify(result)}::jsonb)`;
    return result;
  }, { timeout: 15000 });
}

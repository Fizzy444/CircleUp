// Run against the local Core PostgreSQL database with the compiled services.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createServer } = require('node:net');
const { randomUUID, createHash } = require('node:crypto');
const { resolve } = require('node:path');
const { PrismaClient } = require('../generated/prisma');
require('../node_modules/dotenv').config({ path: resolve(__dirname, '../.env') });
const root = resolve(__dirname, '../../..');
const db = new PrismaClient();
const email = `verify-${randomUUID()}@example.invalid`;
const fullFlow = process.argv.includes('--full-flow');
const password = 'integration fixture password';
const children = [];
const logs = [];
const messages = [];
const smtp = createServer(socket => {
  let buffer = '', data = null;
  socket.write('220 localhost ESMTP\r\n');
  socket.on('data', chunk => {
    buffer += chunk.toString();
    while (buffer.includes('\r\n')) {
      const end = buffer.indexOf('\r\n');
      const line = buffer.slice(0,end);
      buffer = buffer.slice(end+2);
      if (data !== null) {
        if (line === '.') { messages.push(data); data = null; socket.write('250 queued\r\n'); }
        else data += line+'\r\n';
      } else if (line === 'DATA') { data = ''; socket.write('354 send data\r\n'); }
      else if (line === 'QUIT') { socket.end('221 bye\r\n'); }
      else socket.write('250 localhost\r\n');
    }
  });
});
function start(dir, env) {
  const child = spawn(process.execPath, ['dist/main.js'], { cwd: resolve(root,dir), env: { ...process.env, ...env }, windowsHide: true });
  children.push(child);
  for (const stream of [child.stdout,child.stderr]) stream.on('data', data => logs.push(data.toString()));
}
async function ready() {
  for (let i=0;i<120;i++) {
    try { if ((await fetch('http://127.0.0.1:53000/api/v1/health/core')).ok) return; } catch {}
    await new Promise(resolve=>setTimeout(resolve,250));
  }
  throw new Error('Gateway not ready');
}
async function post(action,payload) {
  const response=await fetch(`http://127.0.0.1:53000/api/v1/auth/${action}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
  return { status:response.status, body:await response.json() };
}
async function run() {
  await new Promise((resolve,reject)=>{ smtp.once('error',reject); smtp.listen(0,'127.0.0.1',resolve); });
  let user;
  if (!fullFlow) user=await db.user.create({data:{email,passwordHash:'integration-fixture',dateOfBirth:new Date('1990-01-01'),status:'PENDING'}});
  start('services/notifications',{GRPC_ADDRESS:'127.0.0.1:55053',SMTP_HOST:'127.0.0.1',SMTP_PORT:String(smtp.address().port),SMTP_FROM:'verify@example.invalid',SMTP_SECURE:'false',SMTP_REQUIRE_TLS:'false'});
  start('services/core',{GRPC_ADDRESS:'127.0.0.1:55051',NOTIFICATIONS_GRPC_ADDRESS:'127.0.0.1:55053',EMAIL_VERIFICATION_URL:'http://localhost:3001/verify-email',JWT_SECRET:randomUUID()+randomUUID()});
  start('apps/gateway',{PORT:'53000',CORE_GRPC_ADDRESS:'127.0.0.1:55051'});
  await ready();
  if (fullFlow) {
    const registration=await post('register',{email,password,dateOfBirth:'1990-01-01',regionId:'00000000-0000-4000-8000-000000000001',displayName:'Authentication integration fixture'});
    assert.equal(registration.status,201,JSON.stringify(registration.body));
    assert.equal(registration.body.accountStatus,'PENDING');
    user=await db.user.findUniqueOrThrow({where:{email}});
    assert.equal((await post('login',{email,password})).status,401);
  }
  assert.deepEqual(await post('request-verification',{email}),{status:202,body:{accepted:true}});
  assert.equal(messages.length,1);
  const token=messages[0].replace(/=\r\n/g,'').replace(/=3D/g,'=').match(/token=([A-Za-z0-9_-]{43})/)[1];
  const record=await db.verificationToken.findFirstOrThrow({where:{userId:user.id}});
  assert.equal(record.tokenHash,createHash('sha256').update(token).digest('hex'));
  assert.notEqual(record.tokenHash,token);
  assert.equal(record.usedAt,null);
  assert.deepEqual(await post('request-verification',{email}),{status:202,body:{accepted:true}});
  assert.equal(messages.length,1);
  assert.equal((await post('verify-email',{token:'x'})).status,400);
  assert.deepEqual(await post('verify-email',{token}),{status:200,body:{userId:user.id,accountStatus:'ACTIVE'}});
  assert.equal((await post('verify-email',{token})).status,400);
  assert.equal((await db.user.findUniqueOrThrow({where:{id:user.id}})).status,'ACTIVE');
  assert((await db.verificationToken.findUniqueOrThrow({where:{id:record.id}})).usedAt);
  assert.deepEqual(await post('request-verification',{email:'unknown@example.invalid'}),{status:202,body:{accepted:true}});
  if (fullFlow) {
    const login=await post('login',{email,password});
    assert.equal(login.status,200,JSON.stringify(login.body));
    assert.equal(typeof login.body.accessToken,'string');
    assert.equal(typeof login.body.refreshToken,'string');
    console.log('Full authentication integration passed (sign-up → verification email → confirmation → sign-in).');
  }
  console.log('Email verification integration passed (SMTP delivery, hashed token, cooldown, activation, single use).');
}
run().catch(error=>{console.error(error);console.error(logs.join(''));process.exitCode=1;}).finally(async()=>{
  for(const child of children) child.kill();
  smtp.close();
  await db.user.deleteMany({where:{email}});
  await db.$disconnect();
});

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { createHash, randomBytes, randomUUID, scryptSync } = require('node:crypto');
const { resolve } = require('node:path');
const jwt = require('../node_modules/jsonwebtoken');
const { PrismaClient } = require('../generated/prisma');
require('../node_modules/dotenv').config({ path: resolve(__dirname, '../.env') });
const root=resolve(__dirname,'../../..');
const db=new PrismaClient();
const secret=randomBytes(32).toString('hex');
const email=`login-${randomUUID()}@example.invalid`;
const pendingEmail=`login-${randomUUID()}@example.invalid`;
const password='integration fixture password';
const salt=randomBytes(16);
const hash=`scrypt$32768$8$3$${salt.toString('hex')}$${scryptSync(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024}).toString('hex')}`;
const children=[],logs=[];
function start(dir,args,env){ const child=spawn(process.execPath,args,{cwd:resolve(root,dir),env:{...process.env,...env},windowsHide:true});children.push(child);for(const stream of [child.stdout,child.stderr])stream.on('data',data=>logs.push(data.toString())); }
async function ready(url){for(let i=0;i<120;i++){try{if((await fetch(url)).ok)return;}catch{}await new Promise(resolve=>setTimeout(resolve,250));}throw Error(`Server unavailable: ${url}`);}
async function post(url,input){const response=await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input)});return {status:response.status,body:await response.json(),response};}
async function run(){
  const user=await db.user.create({data:{email,passwordHash:hash,dateOfBirth:new Date('1990-01-01'),status:'ACTIVE'}});
  await db.user.create({data:{email:pendingEmail,passwordHash:hash,dateOfBirth:new Date('1990-01-01'),status:'PENDING'}});
  start('services/core',['dist/main.js'],{GRPC_ADDRESS:'127.0.0.1:55051',JWT_SECRET:secret,JWT_ISSUER:'test-core',JWT_AUDIENCE:'test-api'});
  start('apps/gateway',['dist/main.js'],{PORT:'53000',CORE_GRPC_ADDRESS:'127.0.0.1:55051'});
  await ready('http://127.0.0.1:53000/api/v1/health/core');
  const url='http://127.0.0.1:53000/api/v1/auth/login';
  const success=await post(url,{email:email.toUpperCase(),password});
  assert.equal(success.status,200,JSON.stringify(success.body));
  assert.equal(success.body.expiresIn,900);
  const claims=jwt.verify(success.body.accessToken,secret,{algorithms:['HS256'],issuer:'test-core',audience:'test-api'});
  assert.equal(claims.sub,user.id);assert.deepEqual(claims.roles,['USER']);assert(claims.jti);assert.equal(claims.exp-claims.iat,900);
  const session=await db.userSession.findFirstOrThrow({where:{userId:user.id}});
  assert.equal(session.refreshTokenHash,createHash('sha256').update(success.body.refreshToken).digest('hex'));
  assert.notEqual(session.refreshTokenHash,success.body.refreshToken);
  const wrong=await post(url,{email,password:'wrong password'});
  const pending=await post(url,{email:pendingEmail,password});
  const unknown=await post(url,{email:'unknown@example.invalid',password});
  assert.equal(wrong.status,401);assert.equal(pending.status,401);assert.equal(unknown.status,401);
  assert.equal(wrong.body.message,pending.body.message);assert.equal(wrong.body.message,unknown.body.message);
  assert.equal(await db.userSession.count({where:{userId:user.id}}),1);
  start('apps/web',['node_modules/next/dist/bin/next','start','-p','53001'],{GATEWAY_API_URL:'http://127.0.0.1:53000/api/v1',AUTH_COOKIE_SECURE:'false'});
  await ready('http://127.0.0.1:53001/login');
  const crossOrigin=await fetch('http://127.0.0.1:53001/api/login',{method:'POST',headers:{'content-type':'application/json',origin:'https://example.invalid'},body:JSON.stringify({email,password})});
  assert.equal(crossOrigin.status,400);
  const web=await post('http://127.0.0.1:53001/api/login',{email,password});
  assert.equal(web.status,200,JSON.stringify(web.body));assert.deepEqual(web.body,{signedIn:true});
  const cookies=web.response.headers.getSetCookie();assert.equal(cookies.length,2);assert(cookies.every(cookie=>cookie.includes('HttpOnly')));
  console.log('Login integration passed (password verification, JWT, hashed refresh token, inactive account rejection, HttpOnly web cookies).');
}
run().catch(error=>{console.error(error);console.error(logs.join(''));process.exitCode=1;}).finally(async()=>{for(const child of children)child.kill();await db.user.deleteMany({where:{email:{in:[email,pendingEmail]}}});await db.$disconnect();});

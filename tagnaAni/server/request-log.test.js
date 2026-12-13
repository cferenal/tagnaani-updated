import test from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { begin, finish, requestRows, batchRow } from "./request-log.js";
import { createTagnaApi } from "./api.js";

test("linked account, bounded retention, duplicates and stale status",()=>{
 const now=Date.now();
 const s={users:{user:{username:"farmer",phone:"123"}},smsQueries:[{id:"old",at:now,status:"accepted"},{id:"expired",at:now-31*86400000}]};
 begin(s,"old","123",{kind:"help"},now);
 begin(s,"old","123",{kind:"verify",code:"88888888"},now);
 assert.equal(requestRows(s).length,1);
 assert.equal(requestRows(s)[0].username,"farmer");
 assert.equal(requestRows(s)[0].attempts,2);
 assert.equal(requestRows(s,now+16*60000)[0].status,"unknown");
 finish(s,"old","accepted");
 assert.equal(requestRows(s)[0].status,"accepted");
 assert.equal(requestRows(s,now+31*86400000).length,0);
});
test("daily queue follows retries and skips",()=>{
 const now=Date.now(),s={subscriptions:{}},job={id:"daily",kind:"daily",createdAt:now},entry={phone:"123",attempts:1,retryAt:now+30000};
 batchRow(s,job,entry,now);
 assert.equal(requestRows(s)[0].retryAt,entry.retryAt);
 entry.status="skipped";
 batchRow(s,job,entry,now);
 assert.equal(requestRows(s)[0].status,"skipped");
 assert.equal(requestRows(s).length,1);
});
test("admin-only, owner deploy visibility, relay outcomes and redaction",async t=>{
 const env={...process.env};
 const orig=global.fetch;
 t.after(()=>{process.env=env;global.fetch=orig});
 process.env={TAGNA_LOCAL_DB:":memory:",TAGNA_ADMIN_USERNAME:"precesion",TAGNA_ADMIN_PASSWORD:"example-for-test",RENDER_DEPLOY_HOOK_URL:"https://api.render.com/deploy/example",MACRODROID_REPLY_URL:"https://trigger.macrodroid.com/test",SMS_INBOUND_SECRET:"mock"};
 let status=200, calls=0;
 global.fetch=async()=>{calls++;return new Response("",{status})};
 const api=createTagnaApi();
 let cookie="";
 async function call(path,body){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);
  Object.assign(req,{method:body?"POST":"GET",headers:{cookie,authorization:"Bearer mock","content-type":"application/json"},socket:{}});
  const res={setHeader(k,v){if(k.toLowerCase()==="set-cookie")cookie=String(v).split(";")[0]},writeHead(n){this.status=n},end(v){this.body=JSON.parse(v)}};
  await api(req,res,path);
  return res;
 }
 assert.equal((await call("/admin/requests")).status,401);
 await call("/register",{username:"testuser",password:"example-for-test"});
 assert.equal((await call("/admin/requests")).status,403);
 await call("/login",{username:"precesion",password:"example-for-test"});
 assert.equal((await call("/admin/users")).body.canDeploy,true);
 const sms=(id,message)=>call("/sms/inbound",{from:"09123456789",message,id});
 await sms("a","ANI HELP");await sms("a","ANI HELP");
 assert.equal(calls,1);
 status=400;await sms("b","ANI VERIFY 88888888");
 status=503;await sms("c","ANI ALERTS OFF");
 const {rows}= (await call("/admin/requests")).body;
 assert.equal(rows.length,3);
 assert.deepEqual(rows.map(r=>r.status).sort(),["accepted","failed","unknown"]);
 assert.ok(!JSON.stringify(rows).includes("88888888"));
});

test("phone callback requires its own secret, correct attempt and stable result",async t=>{
 const env={...process.env}, orig=global.fetch;
 t.after(()=>{process.env=env;global.fetch=orig});
 process.env={TAGNA_LOCAL_DB:":memory:",TAGNA_ADMIN_USERNAME:"precesion",TAGNA_ADMIN_PASSWORD:"example-for-test",MACRODROID_REPLY_URL:"https://trigger.macrodroid.com/test",SMS_INBOUND_SECRET:"inbound",SMS_STATUS_SECRET:"status"};
 let receipt,cookie="";
 global.fetch=async url=>{receipt=new URL(url).searchParams.get("reply_id");return new Response("",{status:200})};
 const api=createTagnaApi();
 async function call(path,body,secret="status"){
  const req=Readable.from(body?[JSON.stringify(body)]:[]);
  Object.assign(req,{method:body?"POST":"GET",headers:{cookie,authorization:"Bearer "+secret,"content-type":"application/json"},socket:{}});
  const res={setHeader(k,v){if(k.toLowerCase()==="set-cookie")cookie=String(v).split(";")[0]},writeHead(n){this.status=n},end(v){this.body=JSON.parse(v)}};
  await api(req,res,path);
  return res;
 }
 await call("/login",{username:"precesion",password:"example-for-test"});
 const latest=async()=> (await call("/admin/requests")).body.rows;
 for(const result of ["sent","failed"]){
  await call("/sms/inbound",{id:result,from:"09123456789",message:"ANI HELP"},"inbound");
  assert.ok(receipt);
  const row=()=>latest().then(rows=>rows.find(r=>r.receiptId===receipt));
  assert.equal((await row()).phone,"+639123456789");
  assert.equal((await row()).status,"accepted");
  const data={reply_id:receipt,status:result};
  assert.equal((await call("/sms/status",data,"inbound")).status,403);
  assert.equal((await call("/sms/status",{...data,status:"delivered"})).status,400);
  assert.equal((await call("/sms/status",{...data,reply_id:"0".repeat(36)})).status,404);
  assert.equal((await call("/sms/status",data)).status,200);
  assert.equal((await call("/sms/status",data)).status,200);
  assert.equal((await call("/sms/status",{...data,status:result==="sent"?"failed":"sent"})).status,409);
  assert.equal((await row()).status,result);
 }
 assert.deepEqual((await latest()).map(r=>r.status).sort(),["failed","sent"]);
});

test("old attempts expire and early confirmations survive queue updates",async()=>{
 const {recordResult}=await import("./request-log.js");
 const now=Date.now(),entry={phone:"123",attempts:1,receiptId:"first"},job={id:"x",createdAt:now,kind:"broadcast",recipients:[entry]};
 const state={smsJobs:[job]};
 batchRow(state,job,entry,now);
 entry.receiptId="next";entry.attempts++;
 batchRow(state,job,entry,now);
 assert.equal(recordResult(state,"first","sent",now),"missing");
 assert.equal(recordResult(state,"next","sent",now),"saved");
 batchRow(state,job,entry,now);
 assert.equal(requestRows(state)[0].status,"sent");
 assert.equal(recordResult(state,"next","sent",now+31*86400000),"missing");
});

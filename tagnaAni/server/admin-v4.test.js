import test from "node:test";
import assert from "node:assert/strict";
import {Readable} from "node:stream";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createTagnaApi} from "./api.js";
import {overdueJob,drainSms,enqueue} from "./reminders.js";
import {runCommand} from "./terminal.js";
import {parseCommand} from "../src/lib/terminal-commands.js";
const hour=3600000;
test("only today's overdue daily reminders, no broadcasts or double sends",async t=>{
 let n=Date.parse("2026-12-13T06:14:59+08:00");
 t.mock.method(Date,"now",()=>n);
 let count=0;
 const old=process.env;
 process.env={MACRODROID_REPLY_URL:"https://trigger.macrodroid.com/mock"};
 t.after(()=>{process.env=old});
 t.mock.method(globalThis,"fetch",async url=>{
   assert.equal(new URL(url).hostname,"trigger.macrodroid.com");count++;
   return new Response("ok");
 });
 const state={subscriptions:{"+639123456789":{subscribed:true,city:"Example",crop:"Rice",problem:"Drought"}},users:{},sessions:{}};
 enqueue(state,"broadcast","test",n);
 enqueue(state,"daily","",n-23*hour);
 assert.equal(overdueJob(state,n),null);
 n+=1000;
 const report=await runCommand("sms daily",state,[]);
 assert.match(report,/sms send overdue/);
 const job=overdueJob(state,n);
 assert.equal(job.id,"daily:2026-12-13");
 assert.equal(overdueJob(state,n),job);
 const change=f=>f(state);
 await Promise.all([drainSms(change,false,job.id),drainSms(change,false,job.id)]);
 assert.equal(count,1);
 assert.equal(job.recipients[0].status,"accepted");
 assert.equal(state.smsJobs[0].recipients[0].attempts,0);
 assert.equal(overdueJob(state,n),null);
 assert.equal(state.lastSchedulerCall,undefined);
});
test("NASA ZIP probes use different coordinates and status retrieves the tracked build",async t=>{
 const original=process.env;
 process.env={RENDER_API_KEY:"mock",RENDER_SERVICE_ID:"srv-example"};
 t.after(()=>{process.env=original});
 const locations=[];
 t.mock.method(globalThis,"fetch",async url=>{
   const u=new URL(url);
   if(u.hostname==="api.render.com"){
     assert.equal(u.pathname,"/v1/services/srv-example/deploys/dep-abc");
     return Response.json({status:"live",id:"dep-abc",createdAt:new Date()});
   }
   locations.push(u.searchParams.get("latitude"));
   const months=Object.fromEntries("JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ").map(m=>[m,1]));
   return Response.json({properties:{parameter:{PRECTOTCORR:months,T2M_MAX:months,GWETROOT:months}}});
 });
 const s={users:{},subscriptions:{},deployment:{id:"dep-abc",at:Date.now(),status:"Accepted"}};
 assert.match(await runCommand("nasa status",s),/Iligan City/);
 assert.match(await runCommand("nasa status 8000",s),/Davao City.*12\/12/s);
 assert.notEqual(locations[0],locations[1]);
 assert.match(await runCommand("render deploy status",s),/Requested deployment • live/);
 assert.equal(parseCommand("passwd someone secret"),"");
});
test("owner password survives restart, temporary resets invalidate sessions, rolling timeout and edit",async t=>{
 const orig=process.env,dir=mkdtempSync(join(tmpdir(),"tagna-"));
 const owner="precesion",password="first-example-password",next="second-example-password",temp="example-temporary-password";
 process.env={TAGNA_LOCAL_DB:join(dir,"test.sqlite"),TAGNA_ADMIN_USERNAME:owner,TAGNA_ADMIN_PASSWORD:password};
 t.after(()=>{process.env=orig;rmSync(dir,{recursive:true,force:true})});
 let now=Date.now();
 t.mock.method(Date,"now",()=>now);
 let api=createTagnaApi(),cookie="";
 async function call(path,body){
   const req=Readable.from(body?[JSON.stringify(body)]:[]);
   Object.assign(req,{method:body?"POST":"GET",headers:{cookie,"content-type":"application/json"},socket:{}});
   const res={setHeader(k,v){if(k.toLowerCase()==="set-cookie")cookie=String(v).split(";")[0]},writeHead(n){this.status=n},end(v){this.body=JSON.parse(v)}};
   await api(req,res,path);
   return res;
 }
 const login=(username,password)=>call("/login",{username,password}),term=body=>call("/admin/terminal",body);
 await call("/register",{username:"testfarm",password:next});
 const userCookie=cookie;
 await login(owner,password);
 await term({unlock:true,password});
 const edit=await term({command:"user edit testfarm"});
 assert.equal((await term({command:"user edit testfarm",id:edit.body.id,edit:{crop:"Rice",problem:"Drought",zip:"9200"}})).status,200);
 assert.equal((await call("/admin/users")).body.users.find(x=>x.username==="testfarm").city,"Iligan City");
 for(const name of ["testfarm","otheradmin",owner]){
   if(name==="otheradmin")await call("/admin/create",{username:name});
   const command="passwd "+name;
   const {body}=await term({command});
   assert.equal(body.form,"password");
   const r=await term({command,id:body.id,credentials:{current:password,next:name===owner?next:temp}});
   assert.equal(r.status,200);
 }
 cookie=userCookie;
 assert.equal((await call("/me")).status,401);
 api=createTagnaApi();
 assert.equal((await login(owner,password)).status,401);
 assert.equal((await login(owner,next)).status,200);
 for(const name of ["testfarm","otheradmin"]){
   assert.equal((await login(name,temp)).body.user.mustChangePassword,true);
   assert.equal((await call("/admin/users")).status,403);
   assert.equal((await call("/password/first-login",{password:"changed-secret-value"})).status,200);
 }
 await login(owner,next);
 now+=23*hour;
 assert.equal((await call("/activity",{})).status,200);
 now+=23*hour;
 assert.equal((await call("/me")).status,200);
 now+=hour;
 assert.equal((await call("/me")).status,401);
});

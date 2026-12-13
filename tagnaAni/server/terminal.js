import {Pool} from "pg";
import {runSystemCheck} from "./system-checks.js";
import {systemChecks} from "../src/lib/system-checks.js";
import {requestRows} from "./request-log.js";
import {localLocations} from "../src/lib/locations.js";
import {normalizePhone,parseSms,advisory} from "./sms.js";
import {forecast,readMonthlyClimate} from "./sms-weather.js";
import {resolveSmsLocation} from "./sms-location.js";
import {commands} from "../src/lib/terminal-commands.js";

const time=ms=>ms?new Date(ms).toLocaleString("en-PH",{timeZone:"Asia/Manila"})+" PHT":"Never";
const labels={accepted:"Sent to SMS service",sent:"Text sent",failed:"Not sent",pending:"Pending",skipped:"Skipped",unknown:"Send status unknown"};
const notes={
 dailyRun:"Check the daily workflow and its authenticated calls after 6 AM PHT.",
 queue:"Check for stalled jobs. Resume broadcasts under Messages and deployment.",
 schedule:"Check the workflow schedule, endpoint and SMS_DAILY_SECRET on both sides.",
 relay:"Check the sending phone, mobile load, network and MacroDroid webhook.",
 inbound:"Check the incoming ANI rule and SMS_INBOUND_SECRET.",
 database:"Check DATABASE_URL and the Neon compute in the provider dashboard.",
 open:"Check MET Norway as the fallback and retry Open-Meteo later.",
 met:"Check Open-Meteo before relying on fallback forecasts.",
 climate:"NASA POWER monthly data may be incomplete. Retry the climate check later.",
 replyTiming:"Review failed and delayed requests in Request log.",
 zip:"Check the deployed ZIP directory and parser.",
 town:"Try a known ZIP code while town search is unavailable.",
 reverse:"Use a known location while coordinate lookup is unavailable.",
};
const uptime=()=>Math.floor(process.uptime())+" seconds since this process started";
const version=()=>process.env.RENDER_GIT_COMMIT?.slice(0,12)||"Commit unavailable";
const envKeys=["DATABASE_URL","TAGNA_ADMIN_USERNAME","MACRODROID_REPLY_URL","SMS_STATUS_SECRET","SMS_DAILY_SECRET","SMS_INBOUND_SECRET","RENDER_DEPLOY_HOOK_URL","RENDER_API_KEY","RENDER_SERVICE_ID"];
const smsRows=s=>requestRows(s).filter(r=>Object.hasOwn(labels,r.status)&&r.phone&&!r.kind.startsWith("web "));
const health=async(state,ids)=>{
 const checks=await Promise.all(ids.map(async id=>{
   const r=await runSystemCheck(id,fn=>fn(state));
   return [id,r];
 }));
 const rows=checks.map(([id,r])=>systemChecks[id]+" — "+r.status+"\n"+r.detail);
 const issues=checks.filter(([,r])=>["Overdue","Partial","Failed","Last send failed","Missing setup"].includes(r.status))
   .map(([id])=>notes[id]||"Review "+systemChecks[id]+" under System health.");
 return {rows,issues};
};
function integrity(s){
 const problems=[];
 for(const k of ["users","sessions","subscriptions","messages"])
   if(!s[k]||typeof s[k]!=="object"||Array.isArray(s[k])) problems.push("Invalid "+k+" collection");
 if(s.users?.precesion?.role!=="admin") problems.push("Primary admin record missing");
 const ids=new Set(Object.values(s.users||{}).map(u=>u.id));
 if(Object.values(s.sessions||{}).some(x=>x.until>Date.now()&&!ids.has(x.id))) problems.push("An active session has no matching account");
 return problems;
}
async function db(cmd){
 if(!process.env.DATABASE_URL) return "Local SQLite mode. PostgreSQL metrics require DATABASE_URL.";
 const pool=new Pool({connectionString:process.env.DATABASE_URL,max:1,connectionTimeoutMillis:5000,query_timeout:6000});
 try{
   const start=performance.now();
   if(cmd==="db tables") return (await pool.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1 LIMIT 100")).rows.map(r=>r.tablename).join("\n")||"No public tables";
   if(cmd==="db size") return "Current PostgreSQL database size: "+(await pool.query("SELECT pg_size_pretty(pg_database_size(current_database())) AS size")).rows[0].size;
   const {rows}=await pool.query("SELECT current_database() AS db, current_setting('server_version') AS version");
   return "PostgreSQL "+rows[0].version+" / "+rows[0].db+" / "+Math.round(performance.now()-start)+" ms including connection";
 }catch{return "Database probe failed. Check Neon availability and the Render DATABASE_URL."}
 finally{await pool.end()}
}
async function deployments(latest=false,request){
 const summary=request?"Last admin request • "+time(request.at)+" • "+request.status+"\n":"";
 const tracked=latest && request?.id;

 const {RENDER_API_KEY:key,RENDER_SERVICE_ID:id}=process.env;
 if(!key||!/^srv-[a-z0-9]+$/i.test(id||"")) return summary+"Currently running: "+version()+"\nDeployment history needs RENDER_SERVICE_ID and a read-only RENDER_API_KEY. See Render → Deploys.";
 const res=await fetch("https://api.render.com/v1/services/"+id+"/deploys"+(tracked?"/"+encodeURIComponent(tracked):"?limit=8"),{headers:{Authorization:"Bearer "+key},redirect:"error",signal:AbortSignal.timeout(6000)});
 if(!res.ok) return "Render returned HTTP "+res.status+". Check read permissions.";
 const records=await res.json();
 if(latest){
   const item=tracked?(records.deploy||records):records[0]?.deploy;
   if(!item) return "No deployment found.";
   return summary+(tracked?"Requested deployment • ":"Latest Render deployment • ")+item.status.replaceAll("_"," ")+" • "+(item.commit?.id?.slice(0,12)||item.id)+" • "+time(item.createdAt)+"\nCurrently running: "+version();
 }
 return records.map(({deploy:d})=>[time(d.createdAt),d.status,d.commit?.id?.slice(0,10)].join("  ")).join("\n")||"No deployments found";
}
async function weather(zip,onlyLocation){
 const places=localLocations(zip);
 if(onlyLocation||places.length!==1||places[0].postalIssue) return zip+"  "+(places.map(p=>p.name+" "+(p.postalIssue||"")).join(", ")||"Unknown ZIP");
 const p=places[0],wx=await forecast(p);
 return zip+"  "+p.name+"  "+(wx?[(wx.temp??"—")+" °C",(wx.humidity??"—")+"% RH",wx.source].join("  "):"Forecast unavailable");
}
export async function runCommand(cmd,s,events){
 const now=Date.now(),users=Object.values(s.users),sub=Object.values(s.subscriptions).filter(x=>x.subscribed).length;
 const args=cmd.split(" "),last=args.at(-1);
 const info=["Web process reachable • "+uptime(),"Build "+version(),process.env.DATABASE_URL?"PostgreSQL connected":"Local SQLite",users.length+" accounts • "+sub+" active SMS subscriptions"];
 if(cmd==="user list")return users.map(u=>u.username+"  "+u.role+(u.mustChangePassword?"  temporary password":"")).join("\n");
 if(cmd==="render deploy status")return deployments(true,s.deployment);
 if(cmd==="nasa status"||cmd.startsWith("nasa status ")){
   const zip=args[2]||"9200", places=localLocations(zip);
   if(places.length!==1||places[0].postalIssue) return zip+" • Cannot identify a single location with coordinates. Try location "+zip;
   const p=places[0];
   const data=await readMonthlyClimate(p).catch(()=>null);
   const counts=["rainBase","tempBase","gwetBase"].map(k=>data?.[k]?.filter(Number.isFinite).length||0);
   return "NASA POWER • "+p.name+" ("+zip+")"+(args[2]?"":" • default test location")+"\n"+
    (counts.every(n=>n===12)?"Working":counts.some(Boolean)?"Partial coverage":"No usable data. Retry later.")+
    " • Historical monthly climate values, January through December\nRainfall "+counts[0]+"/12   Maximum temperature "+counts[1]+"/12   Root-zone wetness "+counts[2]+"/12\nTest another location with nasa status <ZIP>.";
 }
 if(cmd==="help") return "sms send overdue sends pending reminders for today after 6:15 AM PHT. SMS charges may apply.\npasswd [username] opens a password form. Never type a password in a command.\nuser edit <username> opens the farmer editor.\n"+commands.join("\n")+"\nsms retry <attempt ID>  (confirm with RETRY)\nUse sms search followed by a mobile number. Logs accept 1–100 rows. Simulation never sends texts.";
 if(cmd==="history") return s.terminalHistory.map(x=>time(x.at)+"  "+x.command).join("\n");
 if(cmd==="whoami") return "precesion / primary administrator";
 if(cmd==="version") return version();
 if(cmd==="uptime") return uptime();
 if(["status","render status"].includes(cmd)) return info.join("\n");
 if(cmd==="render metrics") return uptime()+"\nNode process memory "+(process.memoryUsage().rss/1048576).toFixed(1)+" MiB";
 if(cmd==="render env") return envKeys.map(k=>k+"  "+(process.env[k]?"configured":"unset")).join("\n");
 if(cmd==="render deployments") return deployments();
 if(cmd.startsWith("render logs ")||cmd==="render errors"){
   return "This process only • recent API responses\n"+(events.filter(e=>cmd!=="render errors"||e.status>=400).slice(0,Number(last)||50).map(e=>time(e.at)+"  "+e.path+"  HTTP "+e.status).join("\n")||"No matching events since startup.");
 }
 if(cmd==="db users") return users.filter(u=>u.role==="admin").length+" administrators / "+users.filter(u=>u.role==="user").length+" user accounts";
 if(cmd==="db subscribers") return sub+" active subscriptions";
 if(cmd==="db sessions") return Object.values(s.sessions).filter(v=>v.until>now).length+" unexpired sessions";
 if(cmd==="db integrity") return integrity(s).join("\n")||"Core collections and active account references OK";
 if(cmd==="db export") return {accounts:users.map(u=>({role:u.role,city:u.farm?.city,crop:u.farm?.crop})),activeSubscriptions:sub,exportedAt:new Date().toISOString()};
 if(cmd.startsWith("db ")) return db(cmd);
 if(cmd.startsWith("simulate ")){
   let parsed=parseSms(cmd.slice(9),true);
   if(parsed?.kind==="lookup") parsed=await resolveSmsLocation(parsed);
   return "Preview only • no SMS sent\n"+(parsed?.kind==="advisory"?await advisory(parsed):"Try simulate ANI 9200 Rice Drought");
 }
 if(cmd.startsWith("location ")||cmd.startsWith("weather ")) return (await Promise.all(args.filter(x=>/^\d{4}$/.test(x)).map(zip=>weather(zip,args[0]==="location")))).join("\n");
 const checks={"sms status":["inbound","relay","queue"],"sms daily":["dailyRun"],"sms queue":["queue"],"sms latency":["replyTiming"],"sms scheduler":["schedule"],"met status":["met"],"nasa status":["climate"],"openmeteo status":["open"]};
 if(cmd==="diagnose"||cmd==="health --all"||checks[cmd]){
   const full=!checks[cmd];
   const {rows,issues}=await health(s,checks[cmd]||Object.keys(systemChecks));
   if(full){
     issues.push(...integrity(s));
     if(!process.env.RENDER_DEPLOY_HOOK_URL) issues.push("Redeploy hook is missing. Check Render environment settings.");
     const recent=smsRows(s).filter(r=>now-r.at<86400000);
     const bad=recent.filter(r=>["failed","unknown"].includes(r.status));
     if(bad.length) issues.push(bad.length+" failed or uncertain SMS requests in 24 hours. Check Request log before resending.");
     if(!process.env.SMS_STATUS_SECRET) issues.push("Phone confirmations are off. Configure SMS_STATUS_SECRET and a compatible sender to confirm sending.");
     else if(recent.some(r=>r.status==="accepted"&&now-r.at>900000)) issues.push("Some texts have no phone confirmation after 15 minutes. Check the phone callback.");
     const probe=await db("db ping");
     if(probe.startsWith("Database probe failed")) issues.push(probe);
     rows.unshift(...info,"Database read verified by the authenticated request.",probe);
   }
   if((full||cmd==="sms daily") && rows.some(x=>x.includes("daily SMS batch — Overdue"))){
     issues.unshift("Run sms send overdue to send today's missing reminders. SMS charges may apply.");
     const cutoff = Math.floor((now+8*3600000)/86400000)*86400000-2*3600000;
     if(!s.lastSchedulerCall||s.lastSchedulerCall<cutoff) issues.unshift("No authenticated scheduler call since 6 AM PHT. Check the external schedule and workflow runs.");
   }
   return [issues.length?"CHECK NEXT\n"+issues.map((m,i)=>(i+1)+". "+m).join("\n"):(full?"No flagged issues in these checks. Phone delivery is unverified.":"No flagged issues in these checks."),...rows].join("\n\n");
 }
 if(cmd.startsWith("sms ")){
   let list=smsRows(s);
   if(args[1]==="search")list=list.filter(r=>r.phone===normalizePhone(last));
   if(["pending","failed"].includes(last))list=list.filter(r=>r.status===last);
   return list.slice(0,args[1]==="logs"?Number(last):50).map(r=>[time(r.at),r.username,r.phone,r.kind,r.city,r.crop,r.problem,labels[r.status],r.reason,r.receiptId?.slice(0,10)].filter(Boolean).join("  ")).join("\n")||"No matching SMS records.";
 }
 return "Use help to see commands.";
}

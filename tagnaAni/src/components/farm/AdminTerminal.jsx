import {useEffect,useRef,useState} from "react";
import {tagnaRequest,setSessionUser} from "@/api/base44Client";
import {commands,parseCommand} from "@/lib/terminal-commands";

const stamp=()=>new Date().toLocaleTimeString("en-PH",{timeZone:"Asia/Manila"})+" PHT";
const chip="rounded-lg border border-teal-200/40 px-3 py-2 text-sm hover:bg-white/10 disabled:opacity-50";
export function AdminTerminal({canDeploy}){
 const [form,setForm]=useState(null);
 const field=useRef(null),poll=useRef();
 useEffect(()=>()=>clearTimeout(poll.current),[]);
 const [locked,lock]=useState(true),[busy,setBusy]=useState(false),[input,setInput]=useState("");
 const [lines,setLines]=useState([]),[confirm,setConfirm]=useState(false);
 const [error,setError]=useState("");
 const history=useRef([]),cursor=useRef(0),bottom=useRef(null),timer=useRef(),epoch=useRef(0);
 function reset(){
   clearTimeout(poll.current);setForm(null);clearTimeout(timer.current);epoch.current++;history.current=[];cursor.current=0;
   lock(true);setBusy(false);setLines([]);setInput("");setError("");setConfirm(false);
 }
 function renew(){clearTimeout(timer.current);timer.current=setTimeout(reset,300000)}
 useEffect(()=>()=>{clearTimeout(timer.current);epoch.current++},[]);
 useEffect(()=>{if(!locked)bottom.current?.scrollIntoView({block:"nearest"})},[lines,locked]);
 useEffect(()=>{if(!locked&&!busy&&!form)field.current?.focus({preventScroll:true})},[locked,busy,form,confirm,lines]);
 function watchDeploy(id,round=0){
   clearTimeout(poll.current);
   if(round>=10||id!==epoch.current)return;
   poll.current=setTimeout(async()=>{
     if(id!==epoch.current)return;
     try{
       const result=await tagnaRequest("/admin/terminal",{command:"render deploy status"});
       if(id!==epoch.current)return;
       print("render deploy status",result.text);
       if(/Requested deployment • (live|[a-z ]*failed|canceled|deactivated)/i.test(result.text))return;
     }catch{if(id!==epoch.current)return;}
     watchDeploy(id,round+1);
   },12000);
 }
 async function saveForm(event){
   event.preventDefault();
   const values=Object.fromEntries(new FormData(event.currentTarget));
   if(form.form==="password" && values.next!==values.repeat){setError("Passwords do not match.");return}
   const id=epoch.current;
   setBusy(true);setError("");
   try{
     const payload=form.form==="password"?{credentials:{current:values.current,next:values.next}}:{edit:values};
     const result=await tagnaRequest("/admin/terminal",{command:form.command,id:form.id,...payload});
     if(id!==epoch.current)return;
     if(result.signedOut){setSessionUser(null);window.location.replace("/login");return}
     setForm(null);print(form.command,result.text);renew();
   }catch(err){
     if(err.status===423||err.status===401)reset();
     setError(err.message);
   }finally{setBusy(false)}
 }
 function print(command,text,bad=false){setLines(old=>[...old.slice(-29),{command,text,bad,at:stamp()}])}
 async function unlock(e){
   e.preventDefault();
   const password=e.currentTarget.elements.password.value;
   e.currentTarget.reset();setBusy(true);setError("");
   try{
     const result=await tagnaRequest("/admin/terminal",{unlock:true,password});
     lock(false);renew();print("whoami","precesion / primary administrator\n"+result.text);
   }catch(err){setError(err.message)}finally{setBusy(false)}
 }
 async function run(raw){
   if(busy||locked)return;
   const cmd=parseCommand(raw);
   setInput("");
   if(!cmd){print("Invalid command","Type help to see available commands.",true);return}
   if(cmd==="clear"){setLines([]);return}
   if(cmd.startsWith("sms retry ")&&!confirm){setConfirm(cmd);return}
   if(cmd==="render deploy"&&!confirm){
     if(!canDeploy)return print(cmd,"Check the Render deployment hook.",true);
     setConfirm(cmd);return;
   }
   history.current=[...history.current.slice(-49),cmd];cursor.current=history.current.length;
   setBusy(true);setConfirm(false);renew();
   const eid=epoch.current;
   try{
     const out=cmd==="render deploy"?await tagnaRequest("/admin/redeploy",{confirm:"REDEPLOY"}):await tagnaRequest("/admin/terminal",{command:cmd,confirm:confirm?"RETRY":undefined});
     if(eid!==epoch.current)return;
     if(out.form){setError("");setForm({...out,command:cmd});return}
     if(out.watch)watchDeploy(eid);
     if(out.report){
       const a=document.createElement("a");
       a.href=URL.createObjectURL(new Blob([JSON.stringify(out.report,null,2)],{type:"application/json"}));
       a.download="tagna-ani-summary.json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
     }
     print(cmd,out.text||(out.report?"Downloaded account and subscription summary.":"Deployment requested. Check Render for completion."));
   } catch(err){
     if(eid!==epoch.current)return;
     if([401,403,423].includes(err.status)){reset();setError(err.message)}
     else print(cmd,err.message,true);
   } finally{if(eid===epoch.current)setBusy(false)}
 }
 function keys(e){
   if(e.key==="Tab"&&input&&!e.shiftKey){
     const match=commands.find(c=>c.startsWith(input.toLowerCase())&&c!==input);
     if(match){e.preventDefault();setInput(match)}
   }
   if(["ArrowUp","ArrowDown"].includes(e.key)){
     e.preventDefault();cursor.current=Math.min(history.current.length,Math.max(0,cursor.current+(e.key==="ArrowUp"?-1:1)));
     setInput(history.current[cursor.current]||"");
   }
 }
 const word=confirm==="render deploy"?"REDEPLOY":"RETRY";
 return <section className="space-y-4 rounded-2xl bg-[#102620] p-4 text-[#eef9f4] sm:p-6">
   <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-bold">Tagna-Ani Terminal</h2>
   {!locked&&<button className={chip} onClick={()=>{reset();tagnaRequest("/admin/terminal",{lock:true}).catch(()=>setError("Server lock unconfirmed. Sign out to end the session."))}}>Lock</button>}</div>
   {locked?<form className="space-y-3" onSubmit={unlock}>
     <p>Enter your precesion account password. Locks after five minutes without a command.</p>
     <input className={chip+" mr-2 max-w-full bg-transparent text-white"} aria-label="Account password" required name="password" type="password" autoComplete="current-password"/>
     <button className={chip} disabled={busy}>Unlock</button>
     {error&&<p role="alert">{error}</p>}
   </form>:<>
     <div className="flex flex-wrap gap-2">{["diagnose","sms daily","sms failed","db ping","version","help"].map(c=>
       <button key={c} className={chip} disabled={busy||!!confirm||!!form} onClick={()=>run(c)}>{c}</button>)}</div>
     <div role="log" aria-label="Command output" className="max-h-[55vh] space-y-4 overflow-auto rounded-xl bg-black/25 p-3 font-mono text-sm">
       {lines.map((l,i)=><div key={i}><p className="text-teal-200">{l.at} $ {l.command}</p>
       <pre className={"whitespace-pre-wrap break-words "+(l.bad||l.text.startsWith("CHECK NEXT")?"text-amber-200":"text-white")}>{l.text}</pre></div>)}
       <div ref={bottom}>{busy?"Running…":""}</div>
     </div>
     {form?<form key={form.id} className="grid gap-3" onSubmit={saveForm}>
       <b>{form.form==="password"?(form.self?"Change your password":"Set a temporary password"):"Edit farmer"} — {form.username}</b>
       {form.form==="password"?<>
         <p>{form.self?"All your sessions will end. Sign in again.":"This account will be signed out and must change the temporary password at sign-in."}</p>
         {["current","next","repeat"].map((name,i)=><label key={name}>{["Your current owner password","New password (12–128 characters)","Repeat new password"][i]}
           <input className={chip+" block w-full bg-transparent text-white"} type="password" autoFocus={i===0} required minLength={12} maxLength={128} autoComplete={i===0?"current-password":"new-password"} name={name}/></label>)}
       </>:<>
         <p>Enter only the fields you want to change. A new number requires verification and disables reminders to the old number.</p>
         {["crop","problem","zip","phone"].map((name,i)=><label key={name}>{["Crop","Farm problem","ZIP code","New mobile number"][i]}
           <input className={chip+" block w-full bg-transparent text-white"} name={name} placeholder={name==="zip"?form.city:form[name]} maxLength={100} autoFocus={i===0}/></label>)}
       </>}
       {error&&<p role="alert" className="text-amber-200">{error}</p>}
       <div className="flex gap-3"><button className={chip} disabled={busy}>Save changes</button>
       <button className={chip} disabled={busy} type="button" onClick={()=>{setForm(null);setError("")}}>Cancel</button></div>
     </form>:<form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();if(!confirm||input===word)run(confirm||input)}}>
       <label htmlFor="terminal-input">{confirm?"Type "+word+" to confirm "+confirm:"precesion $"}</label>
       <input ref={field} id="terminal-input" className="min-w-0 flex-1 rounded-lg border border-white/40 bg-transparent p-2 font-mono text-white" value={input} maxLength={240} autoComplete="off" spellCheck={false} readOnly={busy} onKeyDown={confirm?undefined:keys} onChange={e=>setInput(e.target.value)}/>
       <button className={chip} disabled={busy||!input.trim()||(confirm&&input!==word)}>{confirm?"Confirm":"Run"}</button>
       {confirm&&<button type="button" className={chip} onClick={()=>{setConfirm(false);setInput("")}}>Cancel</button>}
     </form>}
     <p className="text-xs text-teal-100">Tab completes commands. ↑ and ↓ recall commands. Use clear to clear the screen.</p>
   </>}
 </section>;
}

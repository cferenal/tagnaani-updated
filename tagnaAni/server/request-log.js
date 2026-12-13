const keepMs = 30 * 86400000;
const limit = 1000;
const clean = v => typeof v === "string" ? v.replace(/\b(?:verify|password|otp|token|reset)\b.*/ig, "[redacted]").replace(/\d{6,}/g, "…").slice(0,100) : "";
const fields = c => ({
  city: clean(c.locality || c.city || c.place), crop: clean(c.crop),
  problem: clean(c.problem), lang: clean(c.lang), reason: clean(c.reason)
});

export function begin(state, id, phone, command, at, username = "") {
  const old = state.requestLog?.find(r => r.id === id);
  const kind = command.kind === "alerts" ? (command.on ? "alerts on" : "alerts off") : command.kind;
  const row = { id, at: old?.at ?? at, phone, username: username ||
    Object.values(state.users || {}).find(u => phone && u.phone === phone)?.username || "",
    kind, ...fields(command), attempts: (old?.attempts || 0) + 1, status: "pending" };
  state.requestLog = [row, ...(state.requestLog || []).filter(r => r.id !== id && r.at > at - keepMs).slice(0,limit-1)];
}

export function finish(state,id,status,reason="",now=Date.now()){
  const row = state.requestLog?.find(r => r.id === id);
  if(row && !row.phoneResult) Object.assign(row,{status,finishedAt:now,...(reason && {reason})});
}

export function failure(error,stage){
  if(stage==="relay" && !/^SMS_HTTP_4\d\d$/.test(error?.code || "") && !["No outbound SMS transport configured.","Invalid SMS relay configuration."].includes(error?.message))
    return ["unknown", "No response from the SMS service"];
  return ["failed", stage==="relay" ? "SMS service rejected the request or is unavailable" : "Request processing failed"];
}

export function batchRow(state,job,entry,now){
  const id = job.id + ":" + entry.phone;
  const prev = state.requestLog?.find(r=>r.id===id);
  if(prev?.phoneResult && entry.receiptId===prev.receiptId) return;
  const sub = job.kind === "daily" ? state.subscriptions[entry.phone] : {};
  begin(state,id,entry.phone,{...sub,kind:job.kind},job.createdAt);
  const row=state.requestLog[0];
  row.attempts=entry.attempts;
  row.receiptId=entry.receiptId;
  row.retryAt=entry.status ? undefined : entry.retryAt;
  if(entry.status) finish(state,id,entry.status,entry.status==="skipped"?"Unsubscribed":entry.reason,now);
  else if(entry.retryAt) row.reason=entry.reason;
}

export function requestRows(state,now=Date.now()){
  const list = (state.requestLog || []).filter(r=>r.at > now-keepMs);
  const seen=new Set(list.map(r=>r.id));
  for(const q of state.smsQueries || []){
    if(q.at<=now-keepMs || seen.has(q.id)) continue;
    list.push({id:q.id,phone:q.phone,at:q.receivedAt||q.at,kind:"advisory",...fields(q),
      finishedAt:q.finishedAt,status:q.status==="failed"?"unknown":q.status,legacy:true});
  }
  return list.sort((a,b)=>b.at-a.at).slice(0,limit).map(r=>{
    if(r.status==="pending" && now-Math.max(r.retryAt||0,r.at)>15*60000)
      return {...r,status:"unknown",reason:"No final update"};
    return r;
  });
}

// A receipt is tied to one dispatch attempt and never matched by phone alone.
export function recordResult(state,id,status,now=Date.now()){
  const row=state.requestLog?.find(r=>r.receiptId===id && now-r.at<keepMs);
  if(!row) return "missing";
  if(row.phoneResult) return row.phoneResult===status?"duplicate":"conflict";
  row.phoneResult=status;
  row.status=status;
  row.finishedAt=now;
  delete row.retryAt;
  if(status==="failed") row.reason="Phone could not send the text";
  else if(row.reason && !["feedback","help"].includes(row.kind)) delete row.reason;
  const q=state.smsQueries?.find(q=>q.id===row.id);
  if(q) q.phoneResult=status;
  const msg=state.messages?.[row.id];
  if(msg && status==="sent") {msg.sent=true; delete msg.reply;}
  for(const job of state.smsJobs||[]){
    const entry=job.recipients.find(r=>r.receiptId===id);
    if(!entry) continue;
    entry.phoneResult=status;
    entry.status=status==="sent"?"accepted":"failed";
    delete entry.retryAt;
    job.lastProgressAt=now;
    break;
  }
  return "saved";
}

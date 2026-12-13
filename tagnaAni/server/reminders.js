import { batchRow, failure } from "./request-log.js";
import { randomUUID } from "node:crypto";
import { advisory, sendSms } from "./sms.js";

const pacingMs = 6500;
const leaseMs = 45_000;
const ttl = 24 * 60 * 60_000;
const stamp = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
});

export function enqueue(state, kind, message = "", now = Date.now()) {
  state.smsJobs = (state.smsJobs || []).filter((job) => job.createdAt > now - ttl);
  const id = kind === "daily" ? `daily:${stamp.format(now).split(",")[0]}` : randomUUID();
  if (state.smsJobs.some((job) => job.id === id)) return null;
  const recipients = Object.entries(state.subscriptions)
    .filter(([, info]) => info.subscribed)
    .map(([phone]) => ({ phone, attempts: 0 }));
  const job = { id, kind, message, createdAt: now, recipients };
  state.smsJobs.push(job);
  for(const entry of recipients) batchRow(state,job,entry,now);
  return job;
}

export function summaries(state) {
  return (state.smsJobs || []).filter((job) => job.createdAt > Date.now() - ttl).map(({ id, kind, recipients }) => ({
    id, kind, total: recipients.length,
    pending: recipients.filter((entry) => !entry.status).length,
    sent: recipients.filter(r=>r.phoneResult==="sent").length,
    accepted: recipients.filter(r=>r.status==="accepted" && !r.phoneResult).length,
    failed: recipients.filter(({ status }) => status === "failed").length,
    skipped: recipients.filter(({ status }) => status === "skipped").length,
  }));
}

export function todayKey(now){
  return "daily:"+stamp.format(now).split(",")[0];
}
export function overdueJob(state,now){
  const key=todayKey(now);
  if(now<Date.parse(key.slice(6)+"T06:15:00+08:00")) return null;
  const existing=(state.smsJobs||[]).find(j=>j.kind==="daily" && todayKey(j.createdAt)===key);
  if(existing) return existing.recipients.some(r=>!r.status)?existing:null;
  if(!Object.values(state.subscriptions).some(s=>s.subscribed)) return null;
  return enqueue(state,"daily","",now);
}
export async function drainSms(change, schedule = false, onlyJob = null) {
  const claim = await change((state) => {
    const now = Date.now();
    if (schedule) state.lastSchedulerCall = now;
    if (schedule && Number(stamp.formatToParts(now).find(({ type }) => type === "hour").value) >= 6) {
      enqueue(state, "daily", "", now);
    }
    const pending = [];
    for (const job of state.smsJobs || []) {
      if (job.createdAt <= now - ttl || (job.kind==="daily" && todayKey(job.createdAt)!==todayKey(now))) continue;
      if(onlyJob ? job.id!==onlyJob : (!schedule && job.kind==="daily")) continue;
      for (const entry of job.recipients) {
        // A process restart during a send leaves an uncertain outcome. Never repeat it blindly.
        if(job.kind==="daily" && !entry.status && (entry.uncertain || (entry.attempts && !entry.retryAt && !(state.smsLease?.until>now)))){
          entry.status="failed";entry.uncertain=true;
          const row=state.requestLog?.find(r=>r.id===job.id+":"+entry.phone);
          if(row) Object.assign(row,{status:"unknown",reason:"No final update"});
        }
        if (!entry.status && !state.subscriptions[entry.phone]?.subscribed) { entry.status = "skipped"; batchRow(state,job,entry,now); }
        if (!entry.status) pending.push({ job, entry });
      }
    }
    if (!pending.length) return { pending: 0 };
    const lockedUntil = Math.max(state.smsPacingUntil || 0, state.smsLease?.until || 0);
    if (lockedUntil > now) return { pending: pending.length, retryAfterMs: lockedUntil - now };
    const next = pending.find(({ entry }) => !entry.retryAt || entry.retryAt <= now);
    if (!next) return { pending: pending.length, retryAfterMs: 10_000 };
    const { job, entry } = next;
    const token = randomUUID();
    state.smsLease = { token, until: now + leaseMs };
    entry.receiptId = randomUUID();
    entry.attempts++;
    delete entry.retryAt;
    delete entry.reason;
    batchRow(state,job,entry,now);
    return { token, receiptId:entry.receiptId, jobId: job.id, phone: entry.phone, kind: job.kind, message: job.message,
      subscription: state.subscriptions[entry.phone], pending: pending.length };
  });
  if (!claim.token) return claim;

  let accepted = false;
  let stage = "prepare", failed;
  try {
    const body = claim.kind === "daily" ? await advisory(claim.subscription) : claim.message;
    stage = "relay";
    await sendSms(claim.phone, body + "\nANI ALERTS OFF to stop.",claim.receiptId);
    accepted = true;
  } catch (error) {
    failed = failure(error,stage);
    console.warn("Tagna-Ani SMS", claim.receiptId, failed[1]);
  }
  return change((state) => {
    if (state.smsLease?.token !== claim.token) return { pending: claim.pending, retryAfterMs: pacingMs };
    delete state.smsLease;
    const now = Date.now();
    state.smsPacingUntil = now + pacingMs;
    const job = state.smsJobs?.find(({ id }) => id === claim.jobId);
    const entry = job?.recipients.find(({ phone }) => phone === claim.phone);
    if (entry) {
      job.lastProgressAt = now;
      if (entry.phoneResult) {
        entry.status = entry.phoneResult === "sent" ? "accepted" : "failed";
        return {pending:claim.pending-1,retryAfterMs:pacingMs,accepted:entry.status==="accepted"};
      }
      if (accepted) entry.status = "accepted";
      else {
        entry.reason = failed[1];
        if (failed[0] === "unknown") entry.uncertain = true;
        if (entry.attempts >= 3 || (entry.uncertain && job.kind==="daily")) entry.status = "failed";
        else entry.retryAt = now + 30_000;
      }
      batchRow(state,job,entry,now);
      if(entry.status==="failed" && entry.uncertain) {
        state.requestLog[0].status="unknown";
        state.requestLog[0].reason="Relay result unknown";
      }
    }
    return { pending: summaries(state).filter(({ id,kind }) => onlyJob ? id===onlyJob : kind==="daily" ? schedule && id===todayKey(now) : true)
      .reduce((total, job) => total + job.pending, 0), retryAfterMs: pacingMs, accepted };
  });
}

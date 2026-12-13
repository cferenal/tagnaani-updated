const minute = 60_000;
const day = 24 * 60 * minute;
const datePH = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
});
const result = (status, detail) => ({ status, detail });

export function recordLocationFeedback(state, command, now) {
  if (command.kind !== "feedback") return;
  const today = datePH.format(now);
  if (state.locationFeedback?.date !== today) state.locationFeedback = { date: today, counts: {} };
  const counts = state.locationFeedback.counts;
  counts[command.reason] = (counts[command.reason] || 0) + 1;
}

export const operationsChecks = {
  queue(state, now) {
    const jobs = (state.smsJobs || []).filter(j => now - j.createdAt < day);
    let pending = 0, failed = 0, retrying = 0, stalled = 0;
    for (const job of jobs) {
      const waiting = job.recipients.filter(r => !r.status);
      pending += waiting.length;
      failed += job.recipients.filter(r => r.status === "failed").length;
      retrying += waiting.filter(r => r.retryAt > now).length;
      if (waiting.length && now - (job.lastProgressAt ?? job.createdAt) >= 15 * minute) {
        const previouslyAttempted = job.recipients.some(r => r.attempts > 0);
        if (job.lastProgressAt || !previouslyAttempted) stalled++;
      }
    }
    const detail = `Last 24h · ${pending} pending, ${retrying} awaiting retry, ${failed} failed, ${stalled} jobs with 15 min without recorded progress.`;
    return result(stalled ? "Overdue" : failed ? "Partial" : pending ? "In progress" : "Clear",
      detail + (stalled ? " Check the scheduler for daily jobs or resume a pending broadcast in Messages and deployment." : ""));
  },
  dailyRun(state, now) {
    const today = datePH.format(now);
    const due = Date.parse(today + "T06:00:00+08:00");
    const job = (state.smsJobs || []).find(j => j.kind === "daily" && datePH.format(j.createdAt) === today);
    if (!job) {
      if (now < due) return result("Scheduled", "Today's batch is due at 6:00 AM PHT.");
      if (!Object.values(state.subscriptions || {}).some(s => s.subscribed)) return result("Idle", "No subscribed recipients and no batch recorded today.");
      return result(now >= due + 15 * minute ? "Overdue" : "Awaiting activity",
        "No daily batch recorded for today. Check the external scheduler and its last authenticated call.");
    }
    const count = status => job.recipients.filter(r => r.status === status).length;
    const pending = job.recipients.filter(r => !r.status).length;
    const failed = count("failed");
    return result(failed ? "Partial" : pending ? "In progress" : job.recipients.length ? "Completed" : "Idle",
      `Today's batch created ${new Date(job.createdAt).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila" })} PHT · ${job.recipients.length} recipients, ${job.recipients.filter(r=>r.phoneResult==="sent").length} confirmed sent, ${job.recipients.filter(r=>r.status==="accepted"&&!r.phoneResult).length} sent to SMS service, ${pending} pending, ${count("skipped")} skipped, ${failed} failed.`);
  },
  replyTiming(state, now) {
    const rows = (state.smsQueries || []).filter(q => now - q.at < day);
    const times = rows.filter(q => q.status === "accepted" && Number.isFinite(q.receivedAt) && q.finishedAt >= q.receivedAt)
      .map(q => (q.finishedAt - q.receivedAt) / 1000).sort((a,b) => a-b);
    const stale = rows.filter(q => q.status === "pending" && now - q.at > 2 * minute).length;
    const failed = rows.filter(q => q.status === "failed").length;
    const percentile = p => times[Math.ceil(times.length * p) - 1].toFixed(1);
    return result(stale || failed ? "Partial" : times.length ? "Activity recorded" : "Awaiting activity",
      `Last 24h of retained advisories · ${failed} failed, ${stale} pending over 2 min. ` +
      (times.length ? `Time until SMS service accepted the request (${times.length} timed): median ${percentile(0.5)} s, 95th percentile ${percentile(0.95)} s.` : "No completed timing samples yet."));
  },
  advisoryWeather(state, now) {
    const rows = (state.smsQueries || []).filter(q => now - q.at < day && q.status === "accepted" && q.diagnostics);
    if (!rows.length) return result("Awaiting activity", "No advisory sent to the SMS service with a weather snapshot in the last 24h.");
    const incomplete = rows.filter(q => !Number.isFinite(q.diagnostics.smsTemp) || !Number.isFinite(q.diagnostics.smsHeat)).length;
    const fallback = rows.filter(q => q.diagnostics.source === "MET Norway").length;
    return result(incomplete ? "Partial" : "Working", `Last 24h of retained advisories · ${rows.length} sent to SMS service, ${incomplete} missing temperature or heat index, ${fallback} used MET Norway fallback.` +
      (incomplete ? " Open SMS history to inspect the affected weather snapshots." : ""));
  },
  inputIssues(state, now) {
    const c = state.locationFeedback?.date === datePH.format(now) ? state.locationFeedback.counts : {};
    const total = Object.values(c).reduce((sum, count) => sum + count, 0);
    return result(c.unavailable ? "Partial" : total ? "Activity recorded" : "Clear",
      `Recorded today (PHT): ${c.incomplete || 0} incomplete ZIP queries, ${c.unmatched || 0} unmatched locations, ${c.ambiguous || 0} ambiguous, ${c.mailing || 0} mailing-only, ${c.unlocated || 0} without coordinates, ${c.unavailable || 0} lookup outages.`);
  },
};

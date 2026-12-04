import test from "node:test";
import assert from "node:assert/strict";
import { operationsChecks as checks, recordLocationFeedback } from "./operations-checks.js";

const now = Date.parse("2026-12-03T06:15:00+08:00");
const state = { subscriptions: { sample: { subscribed: true } } };
test("daily batch uses Manila date and a 15-minute start allowance", () => {
  assert.equal(checks.dailyRun(state, now-16*60000).status, "Scheduled");
  assert.equal(checks.dailyRun(state, now-1).status, "Awaiting activity");
  assert.equal(checks.dailyRun(state, now).status, "Overdue");
  assert.equal(checks.dailyRun({smsJobs:[{kind:"daily",createdAt:now,recipients:[{status:"accepted"}]}]},now).status, "Completed");
});
test("busy queues are distinguished from stalled jobs", () => {
  const job = { createdAt:now-20*60000,recipients:[{}] };
  assert.equal(checks.queue({smsJobs:[job]},now).status,"Overdue");
  assert.equal(checks.queue({smsJobs:[{...job,lastProgressAt:now}]},now).status,"In progress");
});
test("latency excludes legacy records, weather checks count missing fields", () => {
  const q={at:now-3000,status:"accepted",diagnostics:{smsTemp:25,smsHeat:null}};
  const data={smsQueries:[q,{...q,receivedAt:now-3000,finishedAt:now}]};
  assert.match(checks.replyTiming(data,now).detail,/1 timed.*3.0 s/);
  assert.equal(checks.advisoryWeather(data,now).status,"Partial");
});
test("input issues roll over at Philippine midnight", () => {
  const s={};recordLocationFeedback(s,{kind:"feedback",reason:"unavailable"},now);
  assert.equal(checks.inputIssues(s,now).status,"Partial");
  assert.equal(checks.inputIssues(s,now+86400000).status,"Clear");
});

import assert from "node:assert/strict";
import test from "node:test";
import { runSystemCheck } from "./system-checks.js";

test("individual weather probes bypass caches and report upstream response codes", async t => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return calls === 1 ? Response.json({ current: { temperature_2m: 25 } }) : new Response(null, { status: 429 });
  });
  assert.equal((await runSystemCheck("open")).status, "Partial");
  const again = await runSystemCheck("open");
  assert.equal(again.status, "Failed");
  assert.equal(again.detail, "HTTP 429");
  assert.equal(calls, 2);
});

test("local, relay, and scheduler checks preserve queue and never send", async t => {
  const calls = t.mock.method(globalThis, "fetch", () => assert.fail("unexpected external request"));
  const store = { users: {}, sessions: {}, lastSchedulerCall: Date.now(), smsQueries: [{ status: "failed", at: Date.now() }] };
  const change = callback => callback(store);
  const before = JSON.stringify(store);
  t.mock.method(Date, "now", () => store.lastSchedulerCall);
  process.env.SMS_DAILY_SECRET = "unit-test";
  process.env.MACRODROID_REPLY_URL = "https://trigger.macrodroid.com/test";
  for (const [id, status] of [["zip","Working"],["database","Working"],["relay","Last send failed"],["schedule","Activity recorded"]]) {
    assert.equal((await runSystemCheck(id, change)).status, status);
  }
  assert.equal(JSON.stringify(store), before);
  assert.equal(calls.mock.callCount(), 0);
});

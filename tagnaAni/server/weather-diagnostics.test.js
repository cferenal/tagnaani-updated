import assert from "node:assert/strict";
import test from "node:test";
import { heatEstimate } from "../src/lib/heat.js";
import { advisoryReport, weatherSnapshot } from "./sms-advisory.js";
import { forecast } from "./sms-weather.js";

test("mild and hot estimates use humidity and missing inputs stay unavailable", () => {
  assert.ok(heatEstimate(25, 80).value > heatEstimate(25, 40).value);
  assert.equal(heatEstimate(25, 80).method, "NWS simple estimate");
  assert.equal(heatEstimate(32, 70).method, "Rothfusz regression");
  assert.equal(Math.round(heatEstimate(32, 70).value), 40);
  assert.equal(heatEstimate(25, null), null);
  assert.equal(weatherSnapshot(null, null).smsTemp, null);
});

test("two ZIP locations keep separate readings and the SMS snapshot matches its message", async t => {
  const reads = [];
  t.mock.method(globalThis, "fetch", async input => {
    const url = new URL(input);
    if (url.hostname !== "api.open-meteo.com") return new Response(null, { status: 503 });
    const lat = Number(url.searchParams.get("latitude"));
    reads.push(lat);
    return Response.json({ latitude: lat + 0.01, longitude: 123.75,
      current: { time: "2026-12-03T18:00", temperature_2m: lat > 7 ? 25.2 : 25.4, relative_humidity_2m: 85 } });
  });
  const command = { city: "Tangub City", crop: "Corn", problem: "drought", lang: "ENG" };
  const { message, diagnostics: d } = await advisoryReport(command);
  const second = await advisoryReport({ ...command, city: "Jolo" });
  assert.deepEqual(reads, [8.061, 6.0522]);
  assert.equal(d.smsTemp, second.diagnostics.smsTemp);
  assert.notEqual(d.temperature, second.diagnostics.temperature);
  assert.equal(d.source, "Open-Meteo");
  assert.equal(d.validAt, "2026-12-03T18:00+08:00");
  assert.ok(message.includes(`Temperature: ${d.smsTemp} C\nHeat index: ${d.smsHeat} C`));
  assert.equal((await forecast(d)).fetchedAt, d.fetchedAt);
  assert.equal(reads.length, 2);
});

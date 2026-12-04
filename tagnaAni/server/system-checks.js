import { readOpenMeteo, readMetNorway, readMonthlyClimate } from "./sms-weather.js";
import { reverseLocation } from "./reverse-location.js";
import { localLocations, lookupLocationsByTown } from "../src/lib/locations.js";
import { operationsChecks } from "./operations-checks.js";
import { parseSms } from "./sms.js";

const pht = ms => new Date(ms).toLocaleString("en-PH", { timeZone: "Asia/Manila" }) + " PHT";
const result = (status, detail) => ({ status, detail });

export async function runSystemCheck(id, change) {
  const started = Date.now();
  let outcome;
  try {
    outcome = await measure(id, change);
  } catch (error) {
    const reason = /^HTTP_\d{3}$/.test(error.code) ? error.code.replace("_", " ")
      : ["TimeoutError", "AbortError"].includes(error.name) ? "Request timed out" : "Request or response failed";
    outcome = result("Failed", reason);
  }
  return { ...outcome, checkedAt: new Date().toISOString(), durationMs: Date.now() - started };
}

async function measure(id, change) {
  if (Object.hasOwn(operationsChecks, id)) return change(state => operationsChecks[id](state, Date.now()));
  const [point] = localLocations("9200");
  if (id === "open" || id === "met") {
    const wx = await (id === "open" ? readOpenMeteo : readMetNorway)(point);
    const metrics = [];
    if (Number.isFinite(wx?.temp)) metrics.push(wx.temp + " °C");
    if (Number.isFinite(wx?.humidity)) metrics.push(wx.humidity + "% RH");
    const age = Date.now() - Date.parse(wx?.validAt);
    const current = Number.isFinite(age) && age > -3600000 && age < 3 * 3600000;
    return result(!metrics.length ? "Failed" : metrics.length === 2 && current ? "Working" : "Partial",
      ["Iligan (9200)", ...metrics, Number.isFinite(age) ? "Forecast valid " + pht(Date.parse(wx.validAt)) : "Forecast time unavailable"].join(" · "));
  }
  if (id === "climate") {
    const data = await readMonthlyClimate(point);
    const counts = ["rainBase", "tempBase", "gwetBase"].map(key => data?.[key]?.filter(Number.isFinite).length || 0);
    return result(counts.every(n => n === 12) ? "Working" : counts.some(Boolean) ? "Partial" : "Failed",
      `Iligan (9200) · months returned out of 12: rainfall ${counts[0]}, temperature ${counts[1]}, root-zone wetness ${counts[2]}.`);
  }
  if (id === "town") {
    const rows = await lookupLocationsByTown("Iligan", AbortSignal.timeout(4500));
    const found = rows.find(row => /^(city of )?iligan( city)?$/i.test(row.name));
    return found ? result("Working", `Online Philippine town search returned ${found.name} (${found.lat}, ${found.lon}).`)
      : result("Failed", "Online search returned no matching Philippine town for Iligan.");
  }
  if (id === "reverse") {
    const place = await reverseLocation(point.lat, point.lon, true);
    if (place?.source === "OpenStreetMap") return result("Working", "OpenStreetMap returned " + place.name + " for the Iligan test point.");
    return result(place ? "Partial" : "Failed", "No live place name returned. " + (place ? "Local fallback: " + place.name + "." : "No local match."));
  }
  if (id === "zip") {
    for (const [zip, city] of [["7214", "Tangub City"], ["7400", "Jolo"]]) {
      const [place] = localLocations(zip);
      const cmd = parseSms(`ANI ${zip} CORN drought TAG`, true);
      if (place?.name !== city || cmd.city !== city || cmd.lang !== "TAG") return result("Failed", "Lookup or parsing failed for " + zip);
    }
    return result("Working", "7214 → Tangub City · 7400 → Jolo · Tagalog advisory commands recognized locally.");
  }
  if (id === "database") {
    await change(state => { if (!state.users || !state.sessions) throw Error("Invalid state"); });
    return result("Working", (process.env.DATABASE_URL ? "PostgreSQL" : "SQLite") + " · application state read and transaction committed.");
  }
  if (id === "inbound") {
    const routes = [];
    if (process.env.SMS_INBOUND_SECRET) routes.push("MacroDroid");
    if (process.env.TWILIO_WEBHOOK_URL && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_ACCOUNT_SID) routes.push("Twilio");
    if (!routes.length) return result("Missing setup", "No inbound SMS webhook authentication configured.");
    const last = await change(state => state.lastInboundCommand);
    return result(last ? "Activity recorded" : "Configured", routes.join(" / ") + " · " +
      (last ? "Last authenticated ANI command received: " + pht(last) + "." : "Awaiting first authenticated ANI command since this update."));
  }
  if (id === "relay") {
    const env = process.env;
    const twilio = Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER);
    let macro = false;
    try {
      const url = new URL(env.MACRODROID_REPLY_URL);
      macro = url.protocol === "https:" && url.hostname === "trigger.macrodroid.com";
    } catch { /* Missing or invalid relay URL. */ }
    if (!twilio && !macro) return result("Missing setup", "No usable outbound SMS relay configuration.");
    const latest = await change(state => state.smsQueries?.find(q => q.status === "accepted" || q.status === "failed"));
    const evidence = latest ? `Last advisory request: ${pht(latest.at)} · relay ${latest.status}.` : "No completed advisory request in history.";
    return result(latest?.status === "failed" ? "Last send failed" : "Configured", (twilio ? "Twilio" : "MacroDroid") + " · " + evidence + " Handset delivery and prepaid balance require a phone check.");
  }
  if (id === "schedule") {
    if (!process.env.SMS_DAILY_SECRET) return result("Missing setup", "Daily reminder endpoint secret is missing.");
    const ping = await change(state => state.lastSchedulerCall);
    if (!ping) return result("Awaiting activity", "Endpoint configured. No authenticated scheduler call recorded since this update.");
    return result(Date.now() - ping > 25 * 3600000 ? "Overdue" : "Activity recorded", "Last authenticated scheduler call: " + pht(ping) + ".");
  }
  throw Error("Unknown check");
}

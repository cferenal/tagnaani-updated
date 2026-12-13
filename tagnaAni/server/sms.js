import { createHmac, timingSafeEqual } from "node:crypto";
import { CROPS, PROBLEMS, MINDANAO_LOCATIONS, MINDANAO_POSTAL_CODES } from "../src/lib/farmData.js";

export { advisory } from "./sms-advisory.js";

const languageCodes = { ENG: "ENG", ENGLISH: "ENG", BIS: "BIS", BISAYA: "BIS", TAG: "TAG", TAGALOG: "TAG" };
export const SMS_LANGUAGE_SUFFIX = /\s+(BISAYA|BIS|TAGALOG|TAG|ENGLISH|ENG)$/i;

const helpCopy = {
  ENG: ["Text ANI <ZIP/CITY> <CROP> <PROBLEM>.", "Example", "For names with spaces", "Crop presets", "Common farm problems", "You can describe other problems in your own words."],
  BIS: ["I-text ang ANI <ZIP/SYUDAD> <TANOM> <PROBLEMA>.", "Pananglitan", "Para sa ngalan nga adunay espasyo", "Mga tanom", "Kasagarang problema sa uma", "Pwede nimong ihulagway ang ubang problema sa kaugalingong mga pulong."],
  TAG: ["I-text ang ANI <ZIP/LUNGSOD> <PANANIM> <PROBLEMA>.", "Halimbawa", "Kung may espasyo sa pangalan", "Mga pananim", "Karaniwang problema sa bukid", "Puwede mong ilarawan ang iba pang problema sa sarili mong salita."],
};
const problemLabels = {
  BIS: ["Peste", "Ubos nga ani", "Dili matag-an nga panahon", "Katambok sa yuta", "Tubig / irigasyon", "Taas nga gasto sa mga gamit sa uma"],
  TAG: ["Peste", "Mababang ani", "Pabago-bagong panahon", "Taba ng lupa", "Tubig / irigasyon", "Mataas na gastos sa pagsasaka"],
};

const languageHelp = {
  ENG: "Optional: Add TAG or TAGALOG for Tagalog, or BIS or BISAYA for Bisaya. Example: ANI 9200 RICE DROUGHT BIS. For help in your language, text ANI HELP BIS or ANI HELP TAG.",
  BIS: "Opsyonal: Idugang ang BIS o BISAYA para sa Bisaya, o TAG o TAGALOG para sa Tagalog. Pananglitan: ANI 9200 RICE DROUGHT BIS o ANI HELP BIS.",
  TAG: "Opsyonal: Idagdag ang TAG o TAGALOG para sa Tagalog, o BIS o BISAYA para sa Bisaya. Halimbawa: ANI 9200 RICE DROUGHT TAG o ANI HELP TAG.",
};

const feedbackCopy = {
  ENG: {
    incomplete: "Include your crop and problem. Example",
    mailing: "Mailing ZIP; send your farm town and province for",
    unlocated: "No saved farm coordinates for ZIP",
    unmatched: "No location match for",
    ambiguous: "Multiple locations match",
    unavailable: "Location lookup temporarily unavailable for",
    retry: "Try the town and province instead.",
    later: "Please try again later.",
  },
  BIS: {
    incomplete: "Iapil ang tanom ug problema. Pananglitan",
    mailing: "ZIP sa koreo; ipadala ang lungsod ug probinsya sa uma para sa",
    unlocated: "Walay naka-save nga koordinado para sa ZIP",
    unmatched: "Walay nakitang lugar para sa",
    ambiguous: "Daghang lugar ang nitakdo sa",
    unavailable: "Dili pa magamit ang pagpangita sa lugar para sa",
    retry: "Gamita ang lungsod ug probinsya.",
    later: "Sulayi pag-usab unya.",
  },
  TAG: {
    incomplete: "Isama ang pananim at problema. Halimbawa",
    mailing: "ZIP para sa koreo; ipadala ang bayan at lalawigan ng bukid para sa",
    unlocated: "Walang naka-save na coordinate para sa ZIP",
    unmatched: "Walang nahanap na lugar para sa",
    ambiguous: "Maraming lugar ang tumugma sa",
    unavailable: "Pansamantalang hindi magamit ang paghahanap para sa",
    retry: "Gamitin ang bayan at lalawigan.",
    later: "Subukan ulit mamaya.",
  },
};

export function smsFeedback({ reason, place, lang }) {
  const copy = feedbackCopy[lang] || feedbackCopy.ENG;
  if (reason === "incomplete") {
    return `Tagna-Ani: ${copy.incomplete}: ANI ${place} | Rice | Drought${lang === "ENG" ? "" : " " + lang}`;
  }
  if (reason === "mailing") return `Tagna-Ani: ${copy.mailing} "${place}".`;
  return `Tagna-Ani: ${copy[reason]} "${place}". ${reason === "unavailable" ? copy.later : copy.retry}`;
}

export function smsHelp(lang = "ENG") {
  const [format, example, spaces, crops, problems, other] = helpCopy[lang] || helpCopy.ENG;
  return [
    format,
    `${example}: ANI 9200 RICE DROUGHT`,
    `${spaces}: ANI Iligan City | Sweet potato | Pest infestation`,
    `${{ ENG: "Barangay + city/municipality", BIS: "Barangay ug siyudad/munisipyo", TAG: "Barangay at lungsod/munisipalidad" }[lang] || "Barangay + city/municipality"}: ANI Burnay Gitagum | rice drought`,
    "",
    `${crops}: ${CROPS.join(", ")}`,
    "",
    `${problems}: ${(problemLabels[lang] || PROBLEMS).join(", ")}`,
    "",
    other,
    "",
    languageHelp[lang] || languageHelp.ENG,
  ].join("\n");
}

export function normalizePhone(value) {
  let number = String(value ?? "").trim().replace(/[\s()-]/g, "");
  if (/^09\d{9}$/.test(number)) number = "+63" + number.slice(1);
  if (/^639\d{9}$/.test(number)) number = "+" + number;
  return /^\+639\d{9}$/.test(number) ? number : null;
}

export function parseSms(message, allowLookup = false) {
  const match = String(message ?? "").trim().match(/^ANI(?:\s+([\s\S]*))?$/i);
  if (!match) return null;
  let body = match[1]?.trim() || "";
  const lang = languageCodes[body.match(SMS_LANGUAGE_SUFFIX)?.[1].toUpperCase()] || "ENG";
  body = body.replace(SMS_LANGUAGE_SUFFIX, "").trim();
  if (/^HELP$/i.test(body)) return { kind: "help", lang };
  if (/^ALERTS (ON|OFF)$/i.test(body)) return { kind: "alerts", on: /ON$/i.test(body), lang };
  if (/^VERIFY \d{8}$/i.test(body)) return { kind: "verify", code: body.slice(-8) };

  const pipe = body.split("|").map((part) => part.trim());
  if (pipe.length > 3 || pipe.some((part) => !part) || message.length > 480) return { kind: "help", lang };
  const words = body.split(/\s+/);
  const place = pipe.length > 1 ? pipe[0] : words[0];
  const remainder = pipe.length === 2 ? pipe[1] : words.slice(1).join(" ");
  const preset = [...CROPS, "palay"].sort((a, b) => b.length - a.length).find((name) =>
    remainder.toLowerCase().startsWith(name.toLowerCase() + " "));
  const [rawCrop, problem] = pipe.length === 3 ? pipe.slice(1)
    : preset ? [preset, remainder.slice(preset.length).trim()]
    : [remainder.split(/\s+/, 1)[0], remainder.replace(/^\S+\s*/, "")];
  const placeLabel = place.replaceAll("_", " ").replace(/\s+/g, " ").trim();
  const city = (Object.hasOwn(MINDANAO_POSTAL_CODES, placeLabel) ? MINDANAO_POSTAL_CODES[placeLabel] : placeLabel).toLowerCase();
  const location = MINDANAO_LOCATIONS.find(({ name }) => {
    const full = name.toLowerCase();
    const short = full.replace(/ city$/, "");
    return city === full || city === short || (pipe.length > 1 && city.endsWith(` ${full}`));
  });
  if (!rawCrop || !problem) {
    if (allowLookup && /^\d{4}$/.test(placeLabel)) return { kind: "feedback", reason: "incomplete", place: placeLabel, lang };
    return { kind: "help", lang };
  }
  const locality = location && (city !== placeLabel.toLowerCase() || [location.name.toLowerCase(), location.name.toLowerCase().replace(/ city$/, "")].includes(city)
    ? null : placeLabel);
  const cropKey = rawCrop.replaceAll("_", " ").toLowerCase();
  const crop = /^rice$|^palay$/i.test(cropKey) ? "Rice (palay)"
    : CROPS.find((name) => name.toLowerCase() === cropKey) || rawCrop.replaceAll("_", " ");
  if (!location) return allowLookup && placeLabel.length <= 100
    ? { kind: "lookup", place: placeLabel, crop, problem, lang }
    : { kind: "help", lang };
  return { kind: "advisory", city: location.name, crop, problem, lang, ...(locality && { locality }) };
}

export function equalSecret(value, expected) {
  if (!value || !expected) return false;
  const a = Buffer.from(String(value));
  const b = Buffer.from(String(expected));
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyTwilio(signature, publicUrl, data, authToken) {
  if (!authToken || !publicUrl) return false;
  const value = Object.keys(data).sort().reduce((all, key) => all + key + data[key], publicUrl);
  return equalSecret(signature, createHmac("sha1", authToken).update(value).digest("base64"));
}

export async function sendSms(phone, message, receiptId) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: token, TWILIO_FROM_NUMBER: from,
    MACRODROID_REPLY_URL: macro } = process.env;
  let response;
  const signal = AbortSignal.timeout(7000);
  if (sid && token && from) {
    response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: { Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64") },
      body: new URLSearchParams({ To: phone, From: from, Body: message }),
      signal,
    });
  } else if (macro) {
    const url = new URL(macro);
    if (url.protocol !== "https:" || url.hostname !== "trigger.macrodroid.com") throw new Error("Invalid SMS relay configuration.");
    if (receiptId) url.searchParams.set("reply_id",receiptId);
    url.searchParams.set("reply_number", phone);
    url.searchParams.set("reply_text", message);
    response = await fetch(url, { signal, redirect: "error" });
  } else {
    throw new Error("No outbound SMS transport configured.");
  }
  if (receiptId) console.info("Tagna-Ani SMS", receiptId, response.ok ? "Sent to SMS service. Phone confirmation pending." : "SMS service returned HTTP " + response.status);
  if (!response.ok) {
    throw Object.assign(new Error("SMS provider rejected the request."), { code: `SMS_HTTP_${response.status}` });
  }
}

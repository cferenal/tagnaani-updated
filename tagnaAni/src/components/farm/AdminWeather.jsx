import { useState } from "react";
import { tagnaRequest } from "@/api/base44Client";
import { useSiteLanguage } from "@/lib/siteLanguage";

function point(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) ? `${lat.toFixed(4)}, ${lon.toFixed(4)}` : "—";
}

export function WeatherReading({ data }) {
  const { t, locale } = useSiteLanguage();
  const time = value => value ? new Date(value).toLocaleString(locale, { timeZone: "Asia/Manila" }) : "—";
  const reading = (value, unit) => Number.isFinite(value) ? `${value} ${unit}` : "—";
  const rows = [
    ["Location", [data.city, data.province].filter(Boolean).join(", ") || "—"],
    ["Requested coordinates", point(data.lat, data.lon)],
    ["Provider coordinates", point(data.gridLat, data.gridLon)],
    ["Weather source", data.source || t("Weather unavailable")],
    ["Forecast valid at (PHT)", time(data.validAt)],
    ["Fetched at (PHT)", time(data.fetchedAt)],
    ["Checked at (PHT)", time(data.checkedAt)],
    ["Air temperature", reading(data.temperature, "°C")],
    ["Relative humidity", reading(data.humidity, "%")],
    ["Calculated heat index", reading(Number.isFinite(data.heatIndex) ? Number(data.heatIndex.toFixed(2)) : null, "°C")],
    ["Calculation", data.method || "—"],
    ["SMS temperature / heat index", `${reading(data.smsTemp, "°C")} / ${reading(data.smsHeat, "°C")}`],
  ];
  return <dl className="mt-2 space-y-1 text-sm">{rows.map(([label, value]) =>
    <div key={label} className="grid grid-cols-2 gap-2"><dt>{t(label)}</dt><dd className="font-medium">{value}</dd></div>)}</dl>;
}

export function AdminWeather() {
  const { t } = useSiteLanguage();
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function check(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResults([]);
    try {
      const response = await tagnaRequest("/admin/weather-check", { zips: [first.trim(), second.trim()].filter(Boolean) });
      setResults(response.results);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-4">
    <form onSubmit={check} className="flex flex-wrap items-end gap-3">
      {[[first, setFirst, "ZIP code"], [second, setSecond, "Compare with ZIP (optional)"]].map(([value, set, label], i) =>
        <label key={label} className="text-sm">{t(label)}
          <input className="mt-1 block rounded border px-2 py-1" inputMode="numeric" pattern="[0-9]{4}"
            maxLength={4} required={i === 0} value={value} onChange={e => set(e.target.value)} />
        </label>)}
      <button className="rounded border px-3 py-1 disabled:opacity-50" disabled={busy}>{t(busy ? "Checking weather…" : "Check weather")}</button>
    </form>
    {error && <p role="alert">{error}</p>}
    <div className="grid gap-4 md:grid-cols-2" aria-live="polite">
      {results.map(row => <article key={row.zip} className="rounded-xl border p-4">
        <h2 className="font-semibold">ZIP {row.zip}</h2>
        {row.diagnostics ? <WeatherReading data={row.diagnostics} /> : <p>{t(row.error)} {row.places?.join(", ")}</p>}
      </article>)}
    </div>
  </section>;
}

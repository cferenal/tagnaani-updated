import { useRef, useState } from "react";
import { tagnaRequest } from "@/api/base44Client";
import { systemChecks } from "@/lib/system-checks";
import { useSiteLanguage } from "@/lib/siteLanguage";

const colors = { Working: "text-green-800", Failed: "text-red-800", "Last send failed": "text-red-800",
  Partial: "text-amber-800", Overdue: "text-red-800", "Missing setup": "text-amber-800" };

export function AdminSystemHealth({ readings, onReading }) {
  const { t, locale } = useSiteLanguage();
  const active = useRef(new Set());
  const [pending, setPending] = useState([]);
  const [errors, setErrors] = useState({});
  const button = "rounded-lg border border-[#643100]/40 px-3 py-1.5 disabled:opacity-50";
  async function check(id) {
    if (active.current.has(id)) return;
    active.current.add(id);
    setPending([...active.current]);
    setErrors(previous => ({ ...previous, [id]: "" }));
    try {
      onReading(id, await tagnaRequest("/admin/system-check", { id }));
    } catch (error) {
      setErrors(previous => ({ ...previous, [id]: error.message }));
    } finally {
      active.current.delete(id);
      setPending([...active.current]);
    }
  }
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-2xl font-bold">{t("System health")}</h2>
      <button type="button" className={button} disabled={pending.length > 0}
        onClick={() => Promise.all(Object.keys(systemChecks).map(check))}>{t("Check all")}</button>
    </div>
    <p className="text-sm">{t("Refresh runs a new check. Weather and location checks use Iligan. SMS checks do not send a text.")}</p>
    <div className="grid gap-3 md:grid-cols-2">{Object.entries(systemChecks).map(([id, name]) => {
      const reading = readings[id];
      const busy = pending.includes(id);
      return <article key={id} className="space-y-2 rounded-xl border border-[#643100]/25 p-4">
        <div className="flex items-center justify-between gap-2"><h3 className="font-semibold">{t(name)}</h3>
          <button type="button" className={button} disabled={busy} aria-label={t("Refresh") + " " + t(name)}
            onClick={() => check(id)}>{t(busy ? "Checking…" : "Refresh")}</button></div>
        <div aria-live="polite">
          {errors[id] && <p className="text-sm text-red-800">{t("Check could not finish")} · {errors[id]}</p>}
          {reading ? <>
            <strong className={colors[reading.status]}>{t(reading.status)}</strong>
            <p className="text-sm">{reading.detail}</p>
            <small>{new Date(reading.checkedAt).toLocaleString(locale, { timeZone: "Asia/Manila" })} PHT · {reading.durationMs} ms</small>
          </> : <p className="text-sm">{t("No saved check yet")}</p>}
        </div>
      </article>;
    })}</div>
  </section>;
}

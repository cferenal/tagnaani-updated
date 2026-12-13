import { useEffect, useState } from "react";
import { tagnaRequest } from "@/api/base44Client";
import { useSiteLanguage } from "@/lib/siteLanguage";

export const labels = {sent:"Text sent",accepted:"Sent to SMS service",pending:"Pending",failed:"Not sent",skipped:"Skipped",unknown:"Send status unknown",completed:"Completed",requested:"Deployment requested"};
const kinds = {advisory:"Advisory", feedback:"Location feedback", help:"Help / format",verify:"Verification",daily:"Daily reminder",broadcast:"Broadcast",climate:"Web climate",redeploy:"Redeploy","alerts on":"SMS alerts on","alerts off":"SMS alerts off","web alerts on":"Web alerts on","web alerts off":"Web alerts off"};
const style = "rounded-lg border border-[#643100]/40 px-3 py-2 text-sm min-w-0";
const day = new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit"});
export function AdminRequests(){
  const {t,locale}=useSiteLanguage();
  const [rows,setRows]=useState([]);
  const [status,setStatus]=useState("");
  const [kind,setKind]=useState("");
  const [search,setSearch]=useState("");
  const [date,setDate]=useState("");

  const [load,setLoad]=useState(0);
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState(false);
  const [limit,setLimit]=useState(25);
  useEffect(()=>{
    let active=true;
    setBusy(true);
    setError(false);
    tagnaRequest("/admin/requests").then(data=>{if(active)setRows(data.rows)})
      .catch(()=>{if(active)setError(true)}).finally(()=>{if(active)setBusy(false)});
    return ()=>{active=false};
  },[load]);
  const stamp=ms=>new Date(ms).toLocaleString(locale,{timeZone:"Asia/Manila",dateStyle:"medium",timeStyle:"medium"});
  const query=search.trim().toLowerCase();
  const matches=rows.filter(r=>(!date||day.format(r.at)===date)&&(!kind||kind===r.kind)&&
    [r.username,r.phone,r.phone ? "0"+r.phone.slice(-10) : "",r.city,r.crop,r.problem,r.lang,r.id].join(" ").toLowerCase().includes(query));
  const filtered=matches.filter(r=>!status||status===r.status);
  return <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-2xl font-bold">{t("Request log")}</h2>
      <button className={style} disabled={busy} onClick={()=>setLoad(n=>n+1)}>{t(busy?"Loading…":"Refresh")}</button></div>
    <p className="text-sm">{t("Text sent means the phone confirmed sending. The recipient may still be waiting.")} {t("Latest 1,000 entries within 30 days. Times in PHT.")}</p>
    <div className="flex flex-wrap gap-2">
      <input className={style+" flex-1"} type="search" aria-label={t("Search requests")} placeholder={t("Username, number, crop or city")} value={search} onChange={e=>setSearch(e.target.value)}/>
      <input className={style} type="date" aria-label={t("Date")} value={date} onChange={e=>setDate(e.target.value)}/>
      <select className={style} aria-label={t("Request type")} value={kind} onChange={e=>setKind(e.target.value)}>
        <option value="">{t("All requests")}</option>{Object.entries(kinds).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select>
      <button className={style} onClick={()=>{setSearch("");setDate("");setKind("");setStatus("");setLimit(25)}}>{t("Clear")}</button>
    </div>
    <div className="flex flex-wrap gap-2">{Object.entries({"":"All",...labels}).map(([k,v])=>
      <button key={k} className={style+" aria-pressed:bg-[#643100] aria-pressed:text-white"} aria-pressed={status===k} onClick={()=>setStatus(k)}>{t(v)} ({k?matches.filter(r=>r.status===k).length:matches.length})</button>)}</div>
    {error && <p role="alert">{t("Refresh failed. Displayed records may be outdated.")}</p>}
    {!error&&!busy&&!filtered.length&&<p>{t("No matching requests")}</p>}
    {filtered.slice(0,limit).map(r=><article key={r.id} className="space-y-2 rounded-xl border border-[#643100]/25 bg-white/60 p-4 text-sm break-words">
      <div className="flex flex-wrap justify-between gap-2"><strong>{[r.username,r.phone].filter(Boolean).join(" / ")}</strong>
        <span className={["failed","unknown"].includes(r.status)?"text-red-800 font-bold":["accepted","pending"].includes(r.status)?"text-amber-800 font-bold":"text-green-900 font-bold"}>{t(labels[r.status]||"Unconfirmed")}</span></div>
      <p><b>{t(kinds[r.kind]||r.kind)}</b> {[r.city,r.crop,r.problem,r.lang].filter(Boolean).join(" / ")}</p>
      {r.reason&&<p>{t(r.reason)}</p>}
      <p>{stamp(r.at)} PHT {r.finishedAt&&" → "+stamp(r.finishedAt)+" ("+((r.finishedAt-r.at)/1000).toFixed(1)+" s)"}</p>
      <p className="text-xs">{r.legacy?t("Previous SMS history"):t("Attempts")+" "+r.attempts} {r.retryAt&&r.status==="pending"&&t("Retry after")+" "+stamp(r.retryAt)} {r.receiptId?" #"+r.receiptId.slice(0,10):r.kind!=="daily"&&r.kind!=="broadcast"&&" #"+r.id.slice(0,10)}</p>
    </article>)}
    {filtered.length>limit&&<button className={style} onClick={()=>setLimit(n=>n+25)}>{t("Show more")}</button>}
  </section>;
}

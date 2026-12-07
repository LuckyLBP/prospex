"use client";

import { useState, useTransition } from "react";
import { scheduleCallbackAction } from "@/app/app/actions";
import { KEEP_DATE_MESSAGE } from "@/lib/calls/schedule-message";
import { quickCallbackDates } from "@/lib/dialer/quickdates";
import { formatDateTime } from "@/lib/format";

const FIELD = "mt-1 w-full rounded-xl border border-gray-200 bg-white px-3 py-2 text-[14px] outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/20";

/**
 * "Schemalägg återkomst" på företagskortet: när säljaren ska ringa upp företaget, utan att ett samtal loggas. Samma val som
 * "Ring igen" i samtalsformuläret (snabbval, datum, valfri tid). Företaget blir säljarens att ringa den dagen.
 */
export default function ScheduleCallback({ companyId, nextCallbackAt, hasTime, mustKeepDate, onChanged }: { companyId: string; nextCallbackAt: string | null; hasTime: boolean; mustKeepDate: boolean; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const quick = quickCallbackDates();

  function save(d: string | null, t: string | null) {
    setError(null);
    start(async () => {
      const res = await scheduleCallbackAction({ companyId, date: d, time: t });
      if (!res.ok) { setError(res.error); return; }
      setOpen(false); setDate(""); setTime("");
      onChanged();
    });
  }

  // "Ring igen" utan datum försvinner ur ringkön, så då ber vi om ett nytt datum i stället för att ta bort (servern vägrar också).
  function remove() {
    if (!mustKeepDate) return save(null, null);
    setOpen(true);
    setError(KEEP_DATE_MESSAGE);
  }

  const label = nextCallbackAt
    ? (hasTime ? formatDateTime(nextCallbackAt) : new Date(nextCallbackAt).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm", day: "numeric", month: "long", year: "numeric" }))
    : null;

  return (
    <section className="rounded-2xl bg-canvas p-4" aria-label="Schemalägg återkomst">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[12px] font-medium text-gray-500">Återkomst</p>
          <p className="truncate text-[15px] font-semibold text-ink">{label ?? "Ingen schemalagd"}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {label && <button type="button" disabled={pending} onClick={remove} className="rounded-full px-3 py-2 text-[13px] font-medium text-gray-600 hover:bg-white">Ta bort</button>}
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="rounded-full px-3 py-2 text-[13px] font-medium text-accent-text hover:bg-white">{label ? "Ändra" : "Schemalägg"}</button>
        </div>
      </div>
      {open && (
        <form className="mt-3 rounded-2xl bg-white p-3.5" onSubmit={(e) => { e.preventDefault(); if (date) save(date, time || null); }}>
          <div className="flex flex-wrap gap-1.5">
            {quick.map((q) => (
              <button key={q.key} type="button" onClick={() => setDate(date === q.date ? "" : q.date)} className={`rounded-full px-3 py-2 text-[13px] font-medium ${date === q.date ? "bg-ink text-white" : "bg-canvas text-gray-800 hover:bg-gray-200"}`}>{q.label}</button>
            ))}
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <label className="text-[11px] font-medium text-gray-500">Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} /></label>
            <label className="text-[11px] font-medium text-gray-500">Klockslag (valfritt)<input type="time" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} className={`${FIELD} disabled:opacity-40`} /></label>
          </div>
          <p className="mt-2 text-[12px] leading-snug text-gray-500">Företaget blir ditt att ringa upp den dagen. Med klockslag hamnar det också i kalendern.</p>
          {error && <p role="alert" className="mt-2 text-[12px] text-rose-700">{error}</p>}
          <button disabled={pending || !date} className="mt-3 w-full rounded-full bg-ink px-4 py-2.5 text-[13px] font-semibold text-white disabled:opacity-50">{pending ? "Sparar…" : "Spara återkomst"}</button>
        </form>
      )}
      {!open && error && <p role="alert" className="mt-2 text-[12px] text-rose-700">{error}</p>}
    </section>
  );
}

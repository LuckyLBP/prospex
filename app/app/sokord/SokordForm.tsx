"use client";

import { useActionState, useState } from "react";
import { ArrowUpRight, Check, Copy, Loader2, Search } from "@/components/brand/icons";
import { btnPrimary, inputCls, labelCls } from "@/components/admin/ui";
import { suggestKeywordsAction, type SokordState } from "./actions";

const card = "rounded-3xl bg-white p-6 shadow-soft";
const googleUrl = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* markera texten och kopiera för hand */ }
  }
  return (
    <button type="button" onClick={copy} aria-label={`Kopiera ${text}`} title="Kopiera" className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-gray-200 bg-white text-gray-600 hover:border-gray-400 hover:text-ink">
      {copied ? <Check size={16} className="text-success" /> : <Copy size={16} />}
    </button>
  );
}

function Group({ title, hint, items }: { title: string; hint: string; items: { fras: string; varfor: string }[] }) {
  if (!items.length) return null;
  return (
    <section className={card}>
      <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
      <p className="mt-1 text-[13px] text-gray-500">{hint}</p>
      <ul className="mt-4 divide-y divide-gray-100">
        {items.map((i) => (
          <li key={i.fras} className="flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="break-words text-[14px] font-medium text-ink">{i.fras}</p>
              {i.varfor && <p className="mt-0.5 text-[13px] text-gray-500">{i.varfor}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <CopyButton text={i.fras} />
              <a href={googleUrl(i.fras)} target="_blank" rel="noopener noreferrer" aria-label={`Öppna ${i.fras} i Google`} title="Öppna i Google" className="inline-flex h-9 items-center gap-1 rounded-full border border-gray-200 bg-white px-3 text-[13px] font-medium text-ink hover:border-gray-400">
                Google <ArrowUpRight size={14} />
              </a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Visas medan förslagen tas fram: samma två kort som resultatet, så sidan inte hoppar när de kommer. */
function ResultsSkeleton() {
  const bars = [60, 44, 52, 38, 56, 48, 42];
  return (
    <div className="grid grid-cols-1 gap-5" aria-busy="true" aria-label="Tar fram förslag">
      {[0, 1].map((c) => (
        <section key={c} className={`${card} animate-pulse`}>
          <div className="h-5 w-40 rounded-lg bg-gray-200/70" />
          <div className="mt-2 h-3.5 w-72 max-w-full rounded-lg bg-gray-200/50" />
          <ul className="mt-4 divide-y divide-gray-100">
            {bars.map((w, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-4 rounded-lg bg-gray-200/70" style={{ width: `${w}%` }} />
                  <div className="h-3.5 rounded-lg bg-gray-200/50" style={{ width: `${w + 15}%` }} />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="h-9 w-9 rounded-full bg-gray-200/60" />
                  <div className="h-9 w-[88px] rounded-full bg-gray-200/60" />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export default function SokordForm() {
  const [state, action, pending] = useActionState<SokordState, FormData>(suggestKeywordsAction, null);

  return (
    <div className="grid grid-cols-1 gap-5">
      <form action={action} className={card}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="service" className={labelCls}>Tjänst</label>
            <input id="service" name="service" required maxLength={60} placeholder="Bygg" defaultValue={state?.service} className={`${inputCls} mt-1`} />
          </div>
          <div>
            <label htmlFor="area" className={labelCls}>Område</label>
            <input id="area" name="area" required maxLength={60} placeholder="Borås" defaultValue={state?.area} className={`${inputCls} mt-1`} />
          </div>
        </div>
        <div className="mt-4">
          <button disabled={pending} className={btnPrimary}>
            {pending ? <><Loader2 size={16} className="animate-spin" />Tar fram förslag…</> : <><Search size={16} />Ge förslag</>}
          </button>
        </div>
      </form>

      {pending && <ResultsSkeleton />}

      <div aria-live="polite" className="contents">
        {!pending && state && !state.ok && <p role="alert" className="rounded-2xl bg-rose-50 px-5 py-4 text-[14px] text-rose-700">{state.error}</p>}
        {!pending && state?.ok && (
          <>
            <Group title="Hitta företag" hint="Söktexter som visar företag i branschen att kontakta." items={state.data.foretag} />
            <Group title="Vad kunderna söker på" hint="Det som kunder skriver när de letar efter tjänsten. Bra när du ska prata om synlighet eller annonser." items={state.data.kunder} />
            {state.data.narliggande_orter.length > 0 && (
              <section className={card}>
                <h2 className="text-[16px] font-semibold text-ink">Byt in en närliggande ort</h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {state.data.narliggande_orter.map((o) => (
                    <span key={o} className="inline-flex h-9 items-center rounded-full border border-gray-200 bg-white px-4 text-[13px] font-medium text-ink">{o}</span>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

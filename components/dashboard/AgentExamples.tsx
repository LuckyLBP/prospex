"use client";

import { useState } from "react";
import { RotateCw } from "@/components/brand/icons";

const SHOWN = 3;

/** Några förslag i taget på vad man kan fråga, med en knapp för nästa. */
export default function AgentExamples({ examples }: { examples: string[] }) {
  const [start, setStart] = useState(0);
  const shown = Array.from({ length: SHOWN }, (_, i) => examples[(start + i) % examples.length]);
  return (
    <div className="mt-4">
      <p className="text-[13px] font-medium text-ink">Prova att fråga</p>
      <ul className="mt-1 space-y-1 text-[13px] text-gray-600" aria-live="polite">
        {shown.map((x) => <li key={x}>”{x}”</li>)}
      </ul>
      <button type="button" onClick={() => setStart((s) => (s + SHOWN) % examples.length)} className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-medium text-ink underline underline-offset-4">
        <RotateCw size={13} />Visa andra förslag
      </button>
    </div>
  );
}

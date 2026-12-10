import { pool } from "@/lib/db";
import { acceptPatterns } from "@/lib/agencies/pattern";
import { PageBudget, safeFetch } from "@/lib/profile/safe-fetch";
import { countSwc, fromPublicwww, isSwcConfigured, MAX_PAGES, PAGE_SIZE } from "@/lib/scrapers/searchwebcode";

// Kontroll av en källas sökfråga mot källans egna företag: finns frasen kvar hos dem, och finns det en bättre?
// Bara gratis anrop (sidhämtningar och räkningar), ingen betald sökning.

/** Så många kandidater hinner en sökning kontrollera. Fler än så och en del träffar nås aldrig. */
export const SEARCH_REACH = MAX_PAGES * PAGE_SIZE;
const SAMPLE = 20;
const PROPOSALS = 5;
/** Så stor andel av de lästa företagen ska en föreslagen sträng finnas hos. */
const MIN_SHARE = 0.5;

/** Frasen i en sparad sökfråga, utan site: och omslutande citattecken. Ren. */
export const queryNeedle = (query: string): string => query.trim().replace(/\s+site:\w+$/i, "").replace(/^"(.*)"$/, "$1");

export const countCarrying = (pages: readonly string[], needle: string): number => pages.filter((p) => p.toLowerCase().includes(needle.toLowerCase())).length;

/**
 * Strängar ur sidorna som kan vara ett spår: teman, tillägg och externa värdar, de vanligaste först. `own` är företagens
 * egna domäner, som aldrig föreslås. Ren.
 */
export function traceCandidates(pages: readonly string[], own: readonly string[]): string[] {
  const mine = new Set(own);
  const counts = new Map<string, number>();
  for (const html of pages) {
    const seen = new Set<string>();
    for (const m of html.matchAll(/(themes|plugins)\/([a-z0-9][a-z0-9_.-]{3,})\//gi)) seen.add(`${m[1]}/${m[2]}`);
    for (const m of html.matchAll(/(?:src|href)\s*=\s*["'](?:https?:)?\/\/([a-z0-9.-]+\.[a-z]{2,})/gi)) {
      const host = m[1].replace(/^www\./i, "");
      if (!mine.has(host.toLowerCase())) seen.add(host);
    }
    for (const s of seen) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts].filter(([, n]) => n >= pages.length * MIN_SHARE).sort((a, b) => b[1] - a[1]).map(([s]) => s);
}

export interface QueryResult {
  text: string;
  /** Antal lästa företag som har strängen. */
  carried: number;
  /** Övre gräns för antal kandidater i sökindexet. Null när räkningen inte gick att läsa. */
  candidates: number | null;
}

export interface FingerprintReport {
  read: number;
  sampled: number;
  current: QueryResult;
  proposals: QueryResult[];
}

async function count(text: string): Promise<number | null> {
  if (!isSwcConfigured()) return null;
  const r = await countSwc(fromPublicwww(`"${text}"`), { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return r?.total ?? null;
}

export async function checkFingerprint(supplierId: string, query: string): Promise<FingerprintReport> {
  const { rows } = await pool.query(
    `select c.domain from company_signals cs join companies c on c.id = cs.company_id where cs.supplier_id = $1 and c.domain is not null order by md5(c.domain) limit $2`,
    [supplierId, SAMPLE],
  );
  const domains = rows.map((r) => r.domain as string);
  const pages: string[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (next < domains.length) {
        const d = domains[next++];
        const p = await safeFetch(`https://${d}`, d, new PageBudget(1, 0), "code", { maxBytes: 900_000 }).catch(() => null);
        if (p?.html) pages.push(p.html);
      }
    }),
  );

  const needle = queryNeedle(query);
  const current: QueryResult = { text: needle, carried: countCarrying(pages, needle), candidates: await count(needle) };
  const proposals: QueryResult[] = [];
  for (const text of traceCandidates(pages, domains)) {
    if (proposals.length >= PROPOSALS) break;
    if (text === needle) continue;
    // acceptPatterns sållar bort vanliga tredjeparter (Google, jQuery, Elementor och liknande)
    if (acceptPatterns([{ text, why: "" }], pages, { minShare: MIN_SHARE }).length === 0) continue;
    // En i taget: räkningarna delar spärren mot för täta anrop.
    proposals.push({ text, carried: countCarrying(pages, text), candidates: await count(text) });
  }
  return { read: pages.length, sampled: domains.length, current, proposals };
}

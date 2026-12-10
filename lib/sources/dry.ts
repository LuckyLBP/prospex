import { pool } from "@/lib/db";

// Källor vars körningar lyckas men aldrig ger något nytt. En sådan körning ser frisk ut på Insamling-sidan, så utan det
// här märks det inte att en byrå har bytt kod, flyttat sina kunder eller att sökningen är för bred.

/** Så många körningar i rad utan nytt innan källan flaggas. */
export const DRY_AFTER = 2;

export interface DryRun {
  recordsNew: number;
  recordsFound: number;
}

export interface Dry {
  /** Lyckade körningar i rad, den senaste först, utan något nytt. */
  streak: number;
  /** Träffar i den senaste lyckade körningen. Null när det inte finns någon. */
  found: number | null;
}

/** `runs` är källans LYCKADE körningar, den senaste först. Misslyckade säger inget om vad som finns och räknas inte. Ren. */
export function dryStreak(runs: readonly DryRun[]): Dry {
  const first = runs.findIndex((r) => r.recordsNew > 0);
  return { streak: first === -1 ? runs.length : first, found: runs[0]?.recordsFound ?? null };
}

/** En fast lista kan inte hitta något nytt av sig själv, så den flaggas inte som ett fel. Ren. */
export const isDry = (d: Dry, method: string | null): boolean => method !== "domainlist" && d.streak >= DRY_AFTER;

export async function dryBySupplier(): Promise<Map<string, Dry>> {
  const { rows } = await pool.query(`select supplier_id, records_new, records_found from scrape_runs where status = 'success' order by supplier_id, created_at desc`);
  const runs = new Map<string, DryRun[]>();
  for (const r of rows) {
    const list = runs.get(r.supplier_id as string) ?? [];
    list.push({ recordsNew: r.records_new as number, recordsFound: r.records_found as number });
    runs.set(r.supplier_id as string, list);
  }
  return new Map([...runs].map(([id, list]) => [id, dryStreak(list)]));
}

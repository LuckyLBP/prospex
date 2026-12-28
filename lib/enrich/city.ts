import type { LegalNameCandidate } from "@/lib/profile/legal-name";

// Håll besöksorten från webbplatsen separat från Bolagsverkets uppgifter.
// Företagslistan, ortsfiltret och ringläget ska välja samma ort.
export const CITY_SQL = `coalesce(nullif(c.registry->'organisation'->'address'->>'city', ''), c.enrichment->>'websiteCity')`;

const companyKey = (name: string) => name.toLowerCase()
  .replace(/\b(?:ab|aktiebolag|hb|handelsbolag|kb|kommanditbolag)\b/g, "")
  .replace(/&/g, "och").replace(/[^\p{L}\d]/gu, "");

/** Kräv ett entydigt postnummer och ort intill sajtens eget företagsnamn. */
export function websiteCity(name: string | null, candidates: Pick<LegalNameCandidate, "name" | "city" | "postalCode">[]): string | null {
  const key = name && companyKey(name);
  if (!key) return null;
  const cities = new Set<string>();
  for (const c of candidates) {
    if (!c.city || !c.postalCode || !/^[1-9]\d{4}$/.test(c.postalCode) || companyKey(c.name) !== key) continue;
    // Textutdraget kan få med början av nästa rubrik, t.ex. "Borås Hem".
    if (!/^[\p{L}]{2,}(?:-[\p{L}]+)?$/u.test(c.city)) continue;
    cities.add(c.city);
  }
  return cities.size === 1 ? [...cities][0] : null;
}

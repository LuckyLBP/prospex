import { normalizeDomain, websiteUrl } from "@/lib/scrapers/domain";
import type { CompanyRow } from "@/lib/queries";

/** En webbplats är en väg till företaget, inte belägg för leverantören. */
export function companyDisplay(row: Pick<CompanyRow, "name" | "domain" | "website" | "source_url">) {
  const domain = normalizeDomain(row.domain) ?? normalizeDomain(row.website);
  const name = row.name?.trim() || domain || "Okänt företag";
  const source = webLink(row.source_url);
  const website = webLink(row.website) ?? (domain && websiteUrl(domain));
  return { name, href: source ?? website, label: source ? "Källa" : "Webbplats" };
}

function webLink(value: string | null) {
  if (!value || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

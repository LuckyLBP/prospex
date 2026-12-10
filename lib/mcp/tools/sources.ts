import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { setSourceQuery } from "@/lib/admin-ops";
import { getCollectionRows } from "@/lib/admin-data";
import { setCreditKind } from "@/lib/agencies/classify";
import { learnFromReview } from "@/lib/agencies/server-guess";
import { ensureAgencySupplier, recordChecked, rejectedDomains, removeAgencyCustomer, removeAgencyCustomersByConfidence } from "@/lib/agencies/store";
import { diff } from "@/lib/audit-describe";
import { pool } from "@/lib/db";
import { createCategory, createList, deleteCategory, getCategoryAdmin, getSourceAdmin, listCategories, listCompaniesAdmin, listSources, updateCategory, updateSource, type AdminSource, type SourceInput } from "@/lib/lists-admin";
import { triggerRun } from "@/lib/runs/start";
import { cancelRun, requeueEnrichment, runHistory, upsertItems } from "@/lib/runs/store";
import { normalizeDomain, websiteUrl } from "@/lib/scrapers/domain";
import { METHODS, type Method } from "@/lib/sources/collection";
import { checkFingerprint } from "@/lib/sources/fingerprint-check";
import { agencyConfigSchema, domainlistConfigSchema, googleplacesConfigSchema, publicwwwConfigSchema, scriptConfigSchema, viewdnsConfigSchema } from "@/lib/sources/schema";
import { log, tool, ToolError } from "../tool";

const SCHEMAS = { publicwww: publicwwwConfigSchema, viewdns: viewdnsConfigSchema, googleplaces: googleplacesConfigSchema, domainlist: domainlistConfigSchema, script: scriptConfigSchema, agency: agencyConfigSchema };
const slug = z.string().describe("Källans slug, från list_sources.");

async function source(s: string): Promise<AdminSource> {
  const found = await getSourceAdmin(s);
  if (!found) throw new ToolError(`Källan "${s}" finns inte. Sök med list_sources.`);
  return found;
}

const asInput = (s: AdminSource): SourceInput => ({ name: s.name, description: s.description ?? "", kind: s.kind, categoryId: s.category_id, published: s.published, sort: s.sort });

async function categoryId(s: string): Promise<string> {
  const c = await getCategoryAdmin(s);
  if (!c) throw new ToolError(`Kategorin "${s}" finns inte.`);
  return c.id;
}

export function registerSources(server: McpServer): void {
  tool(server, {
    name: "list_sources",
    kind: "read",
    description: "Alla källor (leverantörer, byråer, listor) med metod, antal företag och status.",
    input: { query: z.string().optional().describe("Del av namn eller slug."), only: z.enum(["all", "unpublished", "late", "nothing_new"]).default("all") },
    async run({ query, only }) {
      const rows = new Map((await getCollectionRows()).map((r) => [r.id, r]));
      const q = query?.toLowerCase();
      return (await listSources())
        .filter((s) => !q || s.name.toLowerCase().includes(q) || s.slug.includes(q))
        .filter((s) => only === "all" || (only === "unpublished" ? !s.published : only === "late" ? rows.get(s.id)?.late : rows.get(s.id)?.isDry))
        .map((s) => ({ slug: s.slug, namn: s.name, typ: s.kind, metod: s.method, publicerad: s.published, foretag: s.companies, senast_hamtad: rows.get(s.id)?.lastCollect ?? s.last_seen, forsenad: rows.get(s.id)?.late, hittar_inget_nytt: rows.get(s.id)?.isDry }));
    },
  });

  tool(server, {
    name: "get_source",
    kind: "read",
    description: "En källa: inställningar och de senaste körningarna.",
    input: { slug },
    async run(a) {
      const s = await source(a.slug);
      return { ...s, logo_path: undefined, korningar: await runHistory(s.id, 10) };
    },
  });

  tool(server, {
    name: "list_source_companies",
    kind: "read",
    description: "Företagen i en källa, med kontaktuppgifter och belägget för varför de finns där.",
    input: { slug, query: z.string().optional(), page: z.number().int().min(1).default(1) },
    async run(a) {
      return listCompaniesAdmin((await source(a.slug)).id, { q: a.query, page: a.page, pageSize: 50 });
    },
  });

  tool(server, {
    name: "run_source",
    kind: "write",
    description: "Startar insamlingen för en källa nu. Kan kosta en sökkredit.",
    input: { slug },
    async run(a, actor) {
      const s = await source(a.slug);
      const runId = await triggerRun(s.id, { triggeredBy: actor.id });
      await log(actor, "run.start", "source", { id: s.slug, name: s.name, details: { kind: s.kind } });
      return { startad: true, korning: runId };
    },
  });

  tool(server, {
    name: "cancel_run",
    kind: "write",
    description: "Avbryter en pågående körning.",
    input: { slug },
    async run(a, actor) {
      const s = await source(a.slug);
      const active = (await runHistory(s.id, 1))[0] as { id: string } | undefined;
      if (!active || !(await cancelRun(active.id))) throw new ToolError("Ingen pågående körning.");
      await log(actor, "run.cancel", "source", { id: s.slug, name: s.name, details: { kind: s.kind } });
      return { avbruten: true };
    },
  });

  tool(server, {
    name: "retry_failed_sites",
    kind: "write",
    description: "Läser om de webbplatser som misslyckades för en källa.",
    input: { slug },
    async run(a, actor) {
      const s = await source(a.slug);
      const count = await requeueEnrichment(s.id);
      await triggerRun(s.id, { stage: "enrich", triggeredBy: actor.id });
      await log(actor, "run.requeue", "source", { id: s.slug, name: s.name, details: { kind: s.kind, count } });
      return { laser_om: count };
    },
  });

  tool(server, {
    name: "check_search_query",
    kind: "read",
    description: "För källkodskällor: finns sökfrasen kvar hos företagen, och vilka andra spår delar de? Gratis, tar upp till en minut. Fler än 6400 möjliga träffar betyder att sökningen inte når alla.",
    input: { slug },
    async run(a) {
      const s = await source(a.slug);
      const query = (s.config as { query?: string } | null)?.query;
      if (s.method !== "publicwww" || !query) throw new ToolError("Bara källor med källkodssökning har en sökfråga.");
      return checkFingerprint(s.id, query);
    },
  });

  tool(server, {
    name: "set_search_query",
    kind: "confirm",
    description: "Byter sökfrasen för en källkodskälla.",
    input: { slug, phrase: z.string().min(2).max(200) },
    preview: async (a) => ({ kalla: a.slug, nu: ((await source(a.slug)).config as { query?: string }).query, ny: `"${a.phrase}"` }),
    async run(a, actor) {
      const r = await setSourceQuery((await source(a.slug)).id, a.phrase);
      await log(actor, "source.update", "source", { id: r.slug, name: r.name, details: { kind: r.kind, query: r.query, previousQuery: r.previousQuery } });
      return r;
    },
  });

  tool(server, {
    name: "update_source",
    kind: "confirm",
    description: "Ändrar en källas namn, beskrivning, kategori, ordning, insamlingsmetod eller inställningar. Namn och beskrivning syns för kunder.",
    input: {
      slug,
      name: z.string().optional(),
      description: z.string().optional(),
      category: z.string().optional().describe("Kategorins slug, för listor."),
      sort: z.number().int().optional(),
      method: z.enum(METHODS).optional(),
      config: z.record(z.string(), z.unknown()).optional().describe("Hela inställningsobjektet för metoden. get_source visar nuvarande."),
      enrich_sites: z.boolean().optional(),
    },
    preview: async (a) => ({ nu: await source(a.slug), andringar: { ...a, confirm: undefined, slug: undefined } }),
    async run(a, actor) {
      const before = await source(a.slug);
      const input = asInput(before);
      if (a.name !== undefined) input.name = a.name;
      if (a.description !== undefined) input.description = a.description;
      if (a.sort !== undefined) input.sort = a.sort;
      if (a.category !== undefined) input.categoryId = await categoryId(a.category);
      if (a.method !== undefined || a.config !== undefined || a.enrich_sites !== undefined) {
        const method = (a.method ?? before.method) as Method | null;
        let config: Record<string, unknown> = {};
        if (method) {
          const parsed = SCHEMAS[method].safeParse(a.config ?? (method === before.method ? before.config : {}));
          if (!parsed.success) throw new ToolError(parsed.error.issues[0]?.message ?? "Ogiltiga inställningar.");
          config = parsed.data as Record<string, unknown>;
        }
        input.collection = { method, config, enrichSites: a.enrich_sites ?? before.enrich_sites };
      }
      await updateSource(before.id, input);
      const after = await source(a.slug);
      const changes = diff(before as unknown as Record<string, unknown>, after as unknown as Record<string, unknown>, ["name", "description", "category_id", "sort", "method", "config", "enrich_sites"]);
      await log(actor, "source.update", "source", { id: after.slug, name: after.name, details: { kind: after.kind, changes } });
      return { andrat: changes };
    },
  });

  tool(server, {
    name: "set_source_published",
    kind: "confirm",
    description: "Publicerar (syns för alla bolag) eller avpublicerar en källa.",
    input: { slug, published: z.boolean() },
    preview: async (a) => {
      const s = await source(a.slug);
      return { kalla: s.name, foretag: s.companies, publicerad_nu: s.published, blir: a.published };
    },
    async run(a, actor) {
      const s = await source(a.slug);
      if (s.published === a.published) return { oforandrad: true };
      await updateSource(s.id, { ...asInput(s), published: a.published });
      if (a.published && s.method === "agency") await learnFromReview({ supplierId: s.id }, "confirmed");
      await log(actor, a.published ? "source.publish" : "source.unpublish", "source", { id: s.slug, name: s.name, details: { kind: s.kind } });
      return { publicerad: a.published };
    },
  });

  tool(server, {
    name: "add_source_customers",
    kind: "confirm",
    description: "Lägger in domäner som företag i en källa. Kontrollera först att sajterna verkligen hör dit.",
    input: { slug, domains: z.array(z.string()).min(1).max(500) },
    preview: async (a) => ({ kalla: (await source(a.slug)).name, antal: a.domains.length, domaner: a.domains }),
    async run(a, actor) {
      const s = await source(a.slug);
      const rejected = await rejectedDomains(s.id);
      const all = [...new Set(a.domains.map((d) => normalizeDomain(d)).filter((d): d is string => !!d))];
      const domains = all.filter((d) => !rejected.has(d));
      const { inserted } = await upsertItems(s.id, null, domains.map((d) => ({ dedupeKey: d, domain: d, website: websiteUrl(d), raw: { via: "mcp", addedBy: actor.email } })));
      if (s.method === "agency") await recordChecked(s.id, domains.map((d) => ({ domain: d, verdict: "accepted", misses: 0 })));
      await log(actor, "source.update", "source", { id: s.slug, name: s.name, details: { kind: s.kind, added: inserted } });
      return { tillagda: inserted, fanns_redan: domains.length - inserted, avvisade_tidigare: all.filter((d) => rejected.has(d)) };
    },
  });

  tool(server, {
    name: "remove_source_customer",
    kind: "confirm",
    description: "Tar bort ett företag ur en källa och lägger inte tillbaka det.",
    input: { slug, domain: z.string() },
    preview: (a) => ({ tas_bort: a.domain, ur: a.slug }),
    async run(a, actor) {
      const s = await source(a.slug);
      const { rows } = await pool.query(`select c.id from companies c join company_signals cs on cs.company_id = c.id where cs.supplier_id = $1 and c.domain = $2`, [s.id, normalizeDomain(a.domain)]);
      if (!rows[0] || !(await removeAgencyCustomer(s.id, rows[0].id))) throw new ToolError("Företaget finns inte i källan.");
      await log(actor, "source.update", "source", { id: s.slug, name: s.name, details: { kind: s.kind, changes: { customer_removed: a.domain } } });
      return { borttagen: a.domain };
    },
  });

  const tier = z.enum(["credit", "text-credit", "footer-link", "contact", "same-server", "fingerprint", "pattern", "profile", "portfolio", "backlink"]);
  tool(server, {
    name: "remove_customers_by_evidence",
    kind: "confirm",
    description: "Tar bort alla kunder i en källa som har en viss bevisnivå, till exempel bara bakåtlänk. De läggs inte tillbaka.",
    input: { slug, evidence: tier },
    preview: async (a) => {
      const s = await source(a.slug);
      const { rows } = await pool.query(`select count(*)::int n from company_signals where supplier_id = $1 and raw->>'confidence' = $2`, [s.id, a.evidence]);
      return { kalla: s.name, bevisniva: a.evidence, antal: rows[0].n };
    },
    async run(a, actor) {
      const s = await source(a.slug);
      const n = await removeAgencyCustomersByConfidence(s.id, a.evidence);
      await log(actor, "source.update", "source", { id: s.slug, name: s.name, details: { kind: s.kind, changes: { customers_removed: n, tier: a.evidence } } });
      return { borttagna: n };
    },
  });

  tool(server, {
    name: "create_agency",
    kind: "write",
    description: "Skapar en byrå som opublicerad källa. Med find_customers startas sökningen efter dess kunder direkt.",
    input: { name: z.string(), domain: z.string(), find_customers: z.boolean().default(false) },
    async run(a, actor) {
      const agency = await ensureAgencySupplier({ name: a.name, domain: a.domain });
      if (agency.created) await log(actor, "source.create", "source", { id: agency.slug, name: agency.name, details: { kind: "supplier", method: "agency", domain: agency.domain } });
      if (a.find_customers) await triggerRun(agency.id, { triggeredBy: actor.id });
      return { slug: agency.slug, skapad: agency.created, soker_kunder: a.find_customers };
    },
  });

  tool(server, {
    name: "set_footer_credit_kind",
    kind: "confirm",
    description: "Rättar vad en sidfotskredit är: en plattform eller ingen byrå. Gäller alla framtida profiler.",
    input: { domain: z.string(), kind: z.enum(["platform", "not-agency"]), name: z.string().optional() },
    preview: (a) => a,
    async run(a, actor) {
      const domain = normalizeDomain(a.domain);
      if (!domain) throw new ToolError("Ogiltig domän.");
      await learnFromReview({ domain }, "rejected");
      await setCreditKind(domain, a.name ?? domain, a.kind, a.kind === "platform" ? "Rättat av en admin: en plattform." : "Rättat av en admin: ingen byrå.");
      await log(actor, "source.update", "source", { id: domain, name: a.name ?? domain, details: { kind: "supplier", changes: { credit_kind: a.kind } } });
      return { sparat: true };
    },
  });

  tool(server, {
    name: "list_categories",
    kind: "read",
    description: "Kategorierna för listor.",
    input: {},
    run: () => listCategories(),
  });

  tool(server, {
    name: "create_list",
    kind: "write",
    description: "Skapar en ny, opublicerad lista i en kategori. Logotyp och insamling ställs in efteråt.",
    input: { name: z.string(), category: z.string(), description: z.string().default("") },
    async run(a, actor) {
      const s = await createList({ name: a.name, description: a.description, kind: "list", categoryId: await categoryId(a.category), published: false, sort: 0 });
      await log(actor, "source.create", "source", { id: s, name: a.name, details: { kind: "list", published: false } });
      return { slug: s };
    },
  });

  tool(server, {
    name: "save_category",
    kind: "confirm",
    description: "Skapar en kategori, eller ändrar den med angiven slug. Syns för kunder.",
    input: { slug: z.string().optional(), name: z.string(), description: z.string().default(""), icon: z.string().default("LibraryBig"), names_brand: z.boolean().default(false), sort: z.number().int().default(0) },
    preview: (a) => a,
    async run(a, actor) {
      const input = { name: a.name, description: a.description, icon: a.icon, namesBrand: a.names_brand, sort: a.sort };
      if (!a.slug) {
        const s = await createCategory(input);
        await log(actor, "category.create", "category", { id: s, name: a.name });
        return { skapad: s };
      }
      await updateCategory(await categoryId(a.slug), input);
      await log(actor, "category.update", "category", { id: a.slug, name: a.name });
      return { andrad: a.slug };
    },
  });

  tool(server, {
    name: "delete_category",
    kind: "confirm",
    description: "Tar bort en tom kategori.",
    input: { slug: z.string() },
    preview: async (a) => getCategoryAdmin(a.slug),
    async run(a, actor) {
      const c = await getCategoryAdmin(a.slug);
      if (!c) throw new ToolError("Kategorin finns inte.");
      await deleteCategory(c.id);
      await log(actor, "category.delete", "category", { id: c.slug, name: c.name });
      return { borttagen: c.slug };
    },
  });
}

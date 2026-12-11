import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { OUTCOMES, outcomeLabel, type CallOutcome } from "@/lib/calls/outcomes";
import { loadReport } from "@/lib/daily-report";
import { getCards } from "@/lib/dialer/cards";
import { countCompanies, getRequestedSources, getSources, searchCompanies, type CompanyRow } from "@/lib/queries";
import { dueCallbacks, homeStats, listContacts, teamStats, upcomingEvents } from "@/lib/workflow";
import { ToolError } from "../tool";
import { AGENT_COMPANIES_PER_DAY, QUOTA_MESSAGE, releaseToAgent } from "./quota";
import { findCompany, memberTool, quotaWho, throttle, withinQuota } from "./shared";

const PAGE_SIZE = 100;
const OUTCOME_VALUES = OUTCOMES.map((o) => o.value) as [CallOutcome, ...CallOutcome[]];
const id = z.string().uuid().describe("Företagets id, från en sökning");

/** Raden i en träfflista. Org.nr är inte med: för en enskild firma är det ett personnummer. */
const row = (c: CompanyRow) => ({ id: c.id, namn: c.name, telefon: c.phone, epost: c.email, ort: c.city, webbplats: c.website, kalla: c.supplier, tillagd: c.added_at, status: outcomeLabel((c.outcome as CallOutcome | null) ?? null) });

/** Ett företag kan finnas hos flera källor och ger då flera rader. */
const unique = (rows: CompanyRow[]) => [...new Map(rows.map((r) => [r.id, r])).values()];

export function registerRead(server: McpServer): void {
  memberTool(server, {
    name: "my_day",
    kind: "read",
    description: "Dagens läge: försenade och dagens återringningar, kommande möten, mina siffror, nytt i listorna och nya företag att ringa.",
    input: {},
    async run(_a, m) {
      await throttle(m, "list");
      const now = new Date();
      const [stats, callbacks, events, report, fresh] = await Promise.all([
        homeStats(m.orgId, m.id),
        dueCallbacks(m.orgId, m.id, 30),
        upcomingEvents(m.id, 10),
        loadReport(m.orgId, new Date(now.getTime() - 24 * 3600_000), now),
        searchCompanies({ orgId: m.orgId, recentOnly: true, phoneOnly: true, outcome: "ej-ringd" }, 20),
      ]);
      const candidates = unique(fresh).slice(0, 10);
      const allowed = await releaseToAgent(quotaWho(m), candidates.map((c) => c.id));
      return { bolag: m.orgName, siffror: stats, aterringningar: callbacks, kommande: events, nytt_senaste_dygnet: report, nya_att_ringa: candidates.filter((c) => allowed.has(c.id)).map(row) };
    },
  });

  memberTool(server, {
    name: "list_sources",
    kind: "read",
    description: "Leverantörer och listor att söka i, med antal företag. Ger källans slug till search_companies.",
    input: {},
    async run(_a, m) {
      await throttle(m, "list");
      const sources = [...(await getSources()), ...(await getRequestedSources(m.orgId))];
      return sources.map((s) => ({ slug: s.slug, namn: s.name, sort: s.kind === "list" ? "lista" : "leverantör", kategori: s.category, foretag: s.n }));
    },
  });

  memberTool(server, {
    name: "search_companies",
    kind: "read",
    description: `Söker företag på namn, ort, källa, status eller gammal webbplats, 100 per sida med telefon och e-post. Bläddra med page genom listan. Högst ${AGENT_COMPANIES_PER_DAY} olika företag per dag. Allt annat hämtas med get_company.`,
    input: {
      query: z.string().max(100).optional().describe("Namn, domän, telefon eller org.nr"),
      city: z.string().max(60).optional(),
      source: z.string().max(100).optional().describe("slug från list_sources"),
      status: z.enum(["att-ringa", "ej-ringd", "ej-svar", ...OUTCOME_VALUES]).optional(),
      only_new: z.boolean().optional().describe("Bara nyligen tillagda"),
      outdated_website: z.boolean().optional().describe("Bara företag med gammal webbplats"),
      page: z.number().int().min(1).optional(),
    },
    async run(a, m) {
      await throttle(m, a.query ? "search" : "list");
      const filters = { orgId: m.orgId, q: a.query?.trim(), city: a.city?.trim(), supplier: a.source, outcome: a.status, recentOnly: a.only_new, outdatedOnly: a.outdated_website };
      const page = a.page ?? 1;
      const [total, rows] = await Promise.all([countCompanies(filters), searchCompanies(filters, PAGE_SIZE, (page - 1) * PAGE_SIZE)]);
      const found = unique(rows);
      const shown = await withinQuota(m, found);
      const cut = shown.length < found.length;
      return { traffar: total, sida: page, fler_sidor: !cut && total > page * PAGE_SIZE, foretag: shown.map(row), ...(cut ? { gransen: QUOTA_MESSAGE } : {}) };
    },
  });

  memberTool(server, {
    name: "get_company",
    kind: "read",
    description: "Allt om ett företag inför ett samtal: telefon, källor, webbplatsens brister, registeruppgifter, spaningen om den finns, tidigare samtal och anteckningar.",
    input: { company_id: id },
    async run(a, m) {
      await throttle(m, "list");
      await withinQuota(m, [{ id: (await findCompany(a.company_id)).id }]);
      const [card] = await getCards(m.orgId, [a.company_id]);
      if (!card) throw new ToolError("Företaget finns inte.");
      const { signals, profile, canScan, ...rest } = card;
      return {
        ...rest,
        kallor: signals.map(({ supplier, kind, source_url }) => ({ namn: supplier, sort: kind, source_url })),
        spaning: profile ? { ...profile, people: profile.people.map(({ name, role, phone, email }) => ({ name, role, phone, email })) } : null,
        kan_spanas: canScan,
      };
    },
  });

  memberTool(server, {
    name: "my_contacts",
    kind: "read",
    description: "Företag vi redan haft kontakt med, med utfall, anteckning och inbokade återkomster och möten.",
    input: { scope: z.enum(["mine", "company"]).optional().describe("mine = mina egna (standard), company = hela bolagets"), outcome: z.enum(OUTCOME_VALUES).optional(), query: z.string().max(100).optional() },
    async run(a, m) {
      await throttle(m, "list");
      const rows = await listContacts(m.orgId, m.id, { scope: a.scope === "company" ? "org" : "mine", outcome: a.outcome, q: a.query });
      return { antal: rows.length, kontakter: rows.slice(0, 100).map((r) => ({ ...r, outcome: outcomeLabel(r.outcome) })) };
    },
  });

  memberTool(server, {
    name: "team_summary",
    kind: "read",
    description: "Teamets samtal, möten och affärer per säljare och källa. Bara för bolagets ägare.",
    input: { days: z.enum(["7", "30", "90"]).optional() },
    async run(a, m) {
      if (m.role !== "owner" && !m.isAdmin) throw new ToolError("Bara bolagets ägare kan se teamets siffror.");
      const { stats, suppliers, since } = await teamStats(m.orgId, Number(a.days ?? 7) as 7 | 30 | 90);
      return { sedan: since, totalt: stats.total, saljare: stats.sellers.map(({ userId: _u, ...s }) => s), kallor: stats.sources.slice(0, 20).map(({ profileId, ...s }) => ({ namn: suppliers.get(profileId) ?? profileId, ...s })) };
    },
  });
}

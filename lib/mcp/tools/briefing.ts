import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { searchLimit, swcLimit, SEARCH_PROVIDER, SWC_PROVIDER, usedThisMonth } from "@/lib/agencies/search-usage";
import { getCollectionRows, getOverview } from "@/lib/admin-data";
import { listAudit } from "@/lib/audit";
import { describeAudit } from "@/lib/audit-describe";
import { pool } from "@/lib/db";
import { tool } from "../tool";

export function registerBriefing(server: McpServer): void {
  tool(server, {
    name: "daily_briefing",
    kind: "read",
    description: "Dagens läge: nya företag per källa, körningar som misslyckats, källor som är försenade eller inte hittar något nytt, väntande ärenden, bolagens samtal, sökkrediter och vad admins gjort.",
    input: { hours: z.number().int().min(1).max(24 * 31).default(24).describe("Hur långt bakåt, i timmar. 72 efter en helg.") },
    async run({ hours }) {
      const since = new Date(Date.now() - hours * 3600_000);
      const [fresh, total, runs, collection, overview, requests, calls, brave, swc, activity] = await Promise.all([
        pool.query(`select s.name, s.slug, s.published, count(*)::int as nya from company_signals cs join suppliers s on s.id = cs.supplier_id where cs.first_seen_at > $1 group by s.id order by nya desc`, [since]),
        pool.query(`select count(distinct company_id)::int as n from company_signals where first_seen_at > $1`, [since]),
        pool.query(`select s.slug, r.status, r.records_found as hittade, r.records_new as nya, r.error from scrape_runs r join suppliers s on s.id = r.supplier_id where r.created_at > $1 order by r.created_at desc`, [since]),
        getCollectionRows(),
        getOverview(),
        pool.query(`select id, company, email, created_at from access_requests where handled_at is null order by created_at`),
        pool.query(`select o.name as bolag, count(*)::int as samtal from call_logs cl join organizations o on o.id = cl.org_id where cl.called_at > $1 group by o.id order by samtal desc`, [since]),
        usedThisMonth(SEARCH_PROVIDER),
        usedThisMonth(SWC_PROVIDER),
        listAudit({}, { limit: 15 }),
      ]);
      return {
        period_timmar: hours,
        nya_foretag: total.rows[0].n,
        nya_per_kalla: fresh.rows,
        korningar: { antal: runs.rows.length, misslyckade: runs.rows.filter((r) => r.status === "error") },
        forsenade_kallor: collection.filter((c) => c.late).map((c) => c.slug),
        hittar_inget_nytt: collection.filter((c) => c.isDry).map((c) => ({ slug: c.slug, korningar: c.dry.streak, hittade: c.dry.found, foretag: c.companies })),
        vantar: { atkomstforfragningar: requests.rows, inbjudningar: overview.pending_invites, opublicerade_kallor: overview.unpublished_sources, listonskemal: overview.open_list_requests, utan_logotyp: overview.missing_logos },
        samtal_per_bolag: calls.rows,
        sokkrediter_denna_manad: { brave: { anvanda: brave, tak: searchLimit() }, searchwebcode: { anvanda: swc, tak: swcLimit() } },
        senaste_aktivitet: activity.rows.map((r) => ({ nar: r.at, vad: describeAudit(r) })),
      };
    },
  });

  tool(server, {
    name: "activity_log",
    kind: "read",
    description: "Aktivitetsloggen: vad admins gjort. Sök på namn eller e-post.",
    input: { query: z.string().optional(), limit: z.number().int().min(1).max(100).default(30) },
    async run({ query, limit }) {
      const { rows } = await listAudit({ q: query }, { limit });
      return rows.map((r) => ({ nar: r.at, vem: r.actor_email, vad: describeAudit(r), action: r.action }));
    },
  });
}

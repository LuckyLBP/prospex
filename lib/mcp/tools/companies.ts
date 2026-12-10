import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { pool } from "@/lib/db";
import { parseProfileInput } from "@/lib/profile/input";
import { removePersonFromProfile, suppressPerson } from "@/lib/profile/people-store";
import { failProfile, getProfile, recentProfiles, requeueProfile, startProfile } from "@/lib/profile/store";
import { triggerProfileBuild } from "@/lib/profile/trigger";
import { buildSearchNeedle } from "@/lib/records/search";
import { log, tool, ToolError } from "../tool";

// Företagen i katalogen och företagsprofilerna.

async function build(id: string, orgnr?: string | null) {
  try {
    await triggerProfileBuild(id, orgnr === undefined ? undefined : { orgnr });
  } catch (e) {
    await failProfile(id, `Kunde inte starta bygget: ${e instanceof Error ? e.message : "okänt fel"}`);
    throw new ToolError("Kunde inte starta bygget av profilen.");
  }
}

export function registerCompanies(server: McpServer): void {
  tool(server, {
    name: "search_companies",
    kind: "read",
    description: "Söker i hela katalogen på namn, org.nr, domän, e-post eller telefon, och visar vilka källor företaget finns i.",
    input: { query: z.string().min(2), limit: z.number().int().min(1).max(100).default(25) },
    async run({ query, limit }) {
      const needle = buildSearchNeedle(query);
      if (!needle) throw new ToolError("Skriv minst två tecken.");
      const { rows } = await pool.query(
        `select c.name, c.domain, c.orgnr, c.phone, c.email, c.registry->'organisation'->'address'->>'city' as ort,
                (select string_agg(s.slug, ', ') from company_signals cs join suppliers s on s.id = cs.supplier_id where cs.company_id = c.id) as kallor
         from companies c where c.search_text like $1 order by c.name nulls last limit $2`,
        [needle, limit],
      );
      return rows;
    },
  });

  tool(server, {
    name: "list_company_profiles",
    kind: "read",
    description: "De senaste företagsprofilerna.",
    input: { limit: z.number().int().min(1).max(100).default(25) },
    run: ({ limit }) => recentProfiles(limit),
  });

  tool(server, {
    name: "get_company_profile",
    kind: "read",
    description: "En företagsprofil, med status om den fortfarande byggs.",
    input: { id: z.string().uuid() },
    async run({ id }) {
      const p = await getProfile(id);
      if (!p) throw new ToolError("Profilen finns inte.");
      return { id, status: p.status, steg: p.stage, namn: p.name, domain: p.domain, fel: p.error, profil: p.profile };
    },
  });

  tool(server, {
    name: "create_company_profile",
    kind: "write",
    description: "Bygger en företagsprofil från en webbadress eller ett org.nr. Följ den med get_company_profile.",
    input: { input: z.string().describe("Webbadress eller org.nr.") },
    async run(a, actor) {
      const parsed = parseProfileInput(a.input);
      if (parsed.kind === "error") throw new ToolError(parsed.message);
      const started = await startProfile(parsed, { id: actor.id });
      if (!started.reused) {
        // En enskild firmas nummer sparas inte: det följer bara med själva anropet.
        await build(started.id, parsed.kind === "orgnr" && parsed.soleTrader ? parsed.orgnr : null);
        const name = parsed.kind === "url" ? parsed.domain : parsed.display;
        await log(actor, "profile.create", "company", { id: started.id, name, details: { input: name, kind: parsed.kind } });
      }
      return { id: started.id, fanns_redan: started.reused };
    },
  });

  tool(server, {
    name: "refresh_company_profile",
    kind: "write",
    description: "Bygger om en företagsprofil.",
    input: { id: z.string().uuid() },
    async run({ id }, actor) {
      const p = await getProfile(id);
      if (!p) throw new ToolError("Profilen finns inte.");
      await requeueProfile(id, { id: actor.id });
      await build(id);
      await log(actor, "profile.refresh", "company", { id, name: p.name ?? p.input, details: { kind: p.input_kind } });
      return { bygger_om: id };
    },
  });

  tool(server, {
    name: "remove_contact_person",
    kind: "confirm",
    description: "Tar bort en kontaktperson ur en profil för gott.",
    input: { profile_id: z.string().uuid(), person_key: z.string().max(120).describe("Personens nyckel, från get_company_profile.") },
    preview: (a) => a,
    async run(a, actor) {
      const p = await getProfile(a.profile_id);
      if (!p) throw new ToolError("Profilen finns inte.");
      if (p.company_id) await suppressPerson(p.company_id, a.person_key);
      await removePersonFromProfile(a.profile_id, a.person_key);
      await log(actor, "company.person_remove", "company", { id: p.company_id ?? a.profile_id, name: p.name ?? p.input, details: { key: a.person_key } });
      return { borttagen: a.person_key };
    },
  });
}

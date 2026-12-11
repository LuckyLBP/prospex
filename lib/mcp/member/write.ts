import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { logCall } from "@/lib/calls/log";
import { addCompanyNote, NOTE_MAX } from "@/lib/calls/notes";
import { OUTCOMES, outcomeInfo, type CallOutcome } from "@/lib/calls/outcomes";
import { scheduleCallback } from "@/lib/calls/schedule";
import { findCompanyById } from "@/lib/companies/upsert";
import { parseProfileInput } from "@/lib/profile/input";
import { failProfile, getOrgProfile, startProfile, sweepDeadProfiles } from "@/lib/profile/store";
import { triggerProfileBuild } from "@/lib/profile/trigger";
import type { CompanyProfile } from "@/lib/profile/types";
import { normalizeDomain } from "@/lib/scrapers/domain";
import { stockholmToUtc } from "@/lib/time";
import type { MemberActor } from "../auth";
import { ToolError } from "../tool";
import { recordScan, releaseScan, reserveScan, SCANS_PER_DAY } from "./scan-cap";
import { findCompany, memberTool } from "./shared";

const id = z.string().uuid().describe("Företagets id, från en sökning");
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("ÅÅÅÅ-MM-DD");
const time = z.string().regex(/^\d{2}:\d{2}$/).describe("TT:MM, svensk tid");
const user = (m: MemberActor) => ({ id: m.id, email: m.email });

function needsScanAccess(m: MemberActor) {
  if (!m.profileAccess) throw new ToolError("Spaning är inte öppnad för ert bolag.");
}

export function registerWrite(server: McpServer): void {
  memberTool(server, {
    name: "log_call",
    kind: "write",
    description: `Loggar hur ett samtal gick. Utfall: ${OUTCOMES.map((o) => `${o.value} = ${o.label}`).join(", ")}. meeting_booked kräver meeting_at.`,
    input: {
      company_id: id,
      outcome: z.enum(OUTCOMES.map((o) => o.value) as [CallOutcome, ...CallOutcome[]]),
      note: z.string().max(NOTE_MAX).optional(),
      callback_date: date.optional(),
      callback_time: time.optional(),
      meeting_at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).optional().describe("ÅÅÅÅ-MM-DDTTT:MM, svensk tid"),
    },
    async run(a, m) {
      const company = await findCompany(a.company_id);
      await logCall({
        orgId: m.orgId,
        user: user(m),
        companyId: a.company_id,
        outcome: a.outcome,
        note: a.note ?? null,
        callbackAt: a.callback_date ? stockholmToUtc(`${a.callback_date}T${a.callback_time ?? "00:00"}`) : null,
        callbackHasTime: !!a.callback_date && !!a.callback_time,
        meetingAt: a.meeting_at ? stockholmToUtc(a.meeting_at) : null,
        archive: false,
      });
      return { loggat: outcomeInfo(a.outcome).label, foretag: company.name, aterkomst: a.callback_date ?? null, mote: a.meeting_at ?? null };
    },
  });

  memberTool(server, {
    name: "schedule_callback",
    kind: "write",
    description: "Bokar en återringning utan att logga ett samtal. Med klockslag hamnar den i kalendern.",
    input: { company_id: id, date, time: time.optional() },
    async run(a, m) {
      const company = await findCompany(a.company_id);
      await scheduleCallback({ orgId: m.orgId, user: user(m), companyId: a.company_id, callbackAt: stockholmToUtc(`${a.date}T${a.time ?? "00:00"}`), hasTime: !!a.time });
      return { bokat: a.date, klockan: a.time ?? null, foretag: company.name };
    },
  });

  memberTool(server, {
    name: "add_note",
    kind: "write",
    description: "Lägger en anteckning på ett företag, synlig för hela bolaget.",
    input: { company_id: id, note: z.string().min(1).max(NOTE_MAX) },
    async run(a, m) {
      const company = await findCompany(a.company_id);
      await addCompanyNote(m.orgId, user(m), a.company_id, a.note);
      return { sparat: true, foretag: company.name };
    },
  });

  memberTool(server, {
    name: "scan_website",
    kind: "write",
    description: `Spanar på ett företag: läser webbplatsen och registren och visar bland annat vem som byggt sajten. Ange website_or_orgnr eller company_id. Hämta resultatet med get_scan efter en halv minut. Högst ${SCANS_PER_DAY} nya spaningar per dag.`,
    input: { website_or_orgnr: z.string().max(200).optional(), company_id: id.optional() },
    async run(a, m) {
      needsScanAccess(m);
      let target: string | null = null;
      let raw = a.website_or_orgnr?.trim();
      if (a.company_id) {
        await findCompany(a.company_id);
        const company = await findCompanyById(a.company_id);
        if (!company) throw new ToolError("Företaget finns inte.");
        target = company.id;
        raw ||= normalizeDomain(company.domain ?? company.website) || company.orgnr || undefined;
      }
      if (!raw) throw new ToolError("Ange en webbadress eller ett organisationsnummer.");
      const parsed = parseProfileInput(raw);
      if (parsed.kind === "error") throw new ToolError(parsed.message);

      // Platsen tas innan något byggs. En spaning som redan finns, eller som inte kommer igång, räknas inte.
      const slot = await reserveScan(m, m.orgSlug, m.isAdmin ? Infinity : SCANS_PER_DAY);
      if (slot === null) {
        throw new ToolError(`Dagens ${SCANS_PER_DAY} spaningar är använda. Läs webbplatsen med dina egna verktyg, eller försök igen i morgon.`);
      }
      let started: { id: string; reused: boolean } | null = null;
      let failed = false;
      try {
        started = await startProfile(parsed, { id: m.id, orgId: m.orgId }, { targetCompanyId: target });
        if (!started.reused) {
          try {
            await triggerProfileBuild(started.id, { orgnr: parsed.kind === "orgnr" && parsed.soleTrader ? parsed.orgnr : null });
          } catch (e) {
            failed = true;
            await failProfile(started.id, `Kunde inte starta bygget: ${e instanceof Error ? e.message : "okänt fel"}`);
          }
        }
      } finally {
        if (!started || started.reused || failed) await releaseScan(slot);
        else await recordScan(slot, { id: started.id, shown: parsed.kind === "url" ? parsed.domain : parsed.display, kind: parsed.kind, org: m.orgSlug });
      }
      return { scan_id: started.id, fanns_redan: started.reused };
    },
  });

  memberTool(server, {
    name: "get_scan",
    kind: "read",
    description: "Resultatet av en spaning.",
    input: { scan_id: z.string().uuid() },
    async run(a, m) {
      needsScanAccess(m);
      await sweepDeadProfiles();
      const found = await getOrgProfile(a.scan_id, m.orgId);
      if (!found) throw new ToolError("Spaningen finns inte.");
      const p = found.profile as CompanyProfile | null;
      if (!p) return { status: found.status, fel: found.error };
      // Bara det profilsidan visar för bolag, aldrig hur uppgifterna hittats.
      return {
        status: found.status,
        foretag: p.company,
        sammanfattning: p.overview.summary,
        erbjuder: p.overview.offering.map((c) => c.text),
        malgrupp: p.overview.audience?.text ?? null,
        att_ta_upp: (p.talkingPoints ?? []).map((c) => c.text),
        byggd_av: p.creator ? { namn: p.creator.name, doman: p.creator.domain } : null,
        kontakt: p.contact,
        register: p.registry,
        tjanster: p.services,
        teknik: p.marketing.tech.map((t) => t.name),
        platsannonser: p.jobs ?? null,
      };
    },
  });
}

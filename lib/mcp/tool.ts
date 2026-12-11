import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { AdminOpError } from "@/lib/admin-ops";
import { AgencyError } from "@/lib/agencies/store";
import { audit } from "@/lib/audit";
import { CallError } from "@/lib/calls/log";
import { KeepDateError } from "@/lib/calls/schedule";
import { ListError } from "@/lib/lists-admin";
import { OrgError } from "@/lib/orgs";
import { ProfileStartError } from "@/lib/profile/store";
import { RunStartError } from "@/lib/runs/errors";
import { CollectorError } from "@/lib/scrapers/types";
import type { Actor } from "./auth";

// Gemensamt för alla verktyg: vem som anropar, felmeddelanden, bekräftelse före riskabla ändringar och loggning.

/** Fel som ska visas för den som anropar. */
export class ToolError extends Error {}

const MAX_CHARS = 60_000;
const SHOWN = [ToolError, AdminOpError, AgencyError, ListError, OrgError, ProfileStartError, RunStartError, CollectorError, CallError, KeepDateError];

const text = (value: unknown, isError = false) => {
  const body = typeof value === "string" ? value : JSON.stringify(value, null, 1);
  return { content: [{ type: "text" as const, text: body.length > MAX_CHARS ? `${body.slice(0, MAX_CHARS)}\n… (avkortat, smalna av frågan)` : body }], ...(isError ? { isError: true } : {}) };
};

/** `read` ändrar inget. `write` ändrar och loggas. `confirm` kräver dessutom confirm: true efter en förhandsvisning. */
export type Kind = "read" | "write" | "confirm";

export interface ToolDef<S extends z.ZodRawShape> {
  name: string;
  description: string;
  kind: Kind;
  input: S;
  /** För `confirm`: vad som skulle hända. Ändrar inget. */
  preview?: (args: z.infer<z.ZodObject<S>>, actor: Actor) => Promise<unknown> | unknown;
  run: (args: z.infer<z.ZodObject<S>>, actor: Actor) => Promise<unknown>;
}

export function tool<S extends z.ZodRawShape>(server: McpServer, def: ToolDef<S>): void {
  const shape = def.kind === "confirm" ? { ...def.input, confirm: z.boolean().optional().describe("Sätt true först när användaren har sett förhandsvisningen och sagt ja.") } : def.input;
  server.registerTool(
    def.name,
    {
      description: def.kind === "confirm" ? `${def.description} Anropa först utan confirm för en förhandsvisning.` : def.description,
      inputSchema: z.object(shape),
      annotations: { readOnlyHint: def.kind === "read", destructiveHint: def.kind === "confirm" },
    },
    (async (args: Record<string, unknown>, ctx: { http?: { authInfo?: { extra?: Record<string, unknown> } } }) => {
      const actor = ctx.http?.authInfo?.extra?.actor as Actor | undefined;
      if (!actor) return text("Inte inloggad.", true);
      try {
        const input = args as z.infer<z.ZodObject<S>>;
        if (def.kind === "confirm" && args.confirm !== true) {
          return text({ inget_andrat: true, forhandsvisning: def.preview ? await def.preview(input, actor) : args, nasta_steg: "Visa detta för användaren. Anropa igen med confirm: true om svaret är ja." });
        }
        return text(await def.run(input, actor));
      } catch (e) {
        // Appens egna fel har svenska meddelanden som går att visa. Övriga (till exempel databasens) loggas bara.
        if (SHOWN.some((known) => e instanceof known)) return text((e as Error).message, true);
        console.error(`[mcp] ${def.name} misslyckades:`, e);
        return text("Något gick fel på servern.", true);
      }
    }) as never,
  );
}

/** Skriver i aktivitetsloggen, märkt med att det gjordes via MCP. */
export const log = (actor: Actor, action: string, entity: Parameters<typeof audit>[2], target: Parameters<typeof audit>[3] = {}) =>
  audit(actor, action, entity, { ...target, details: { ...target.details, via: "mcp" } });

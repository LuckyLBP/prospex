import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { LIMIT_MESSAGE } from "@/lib/access/limits";
import { releaseCompanies } from "@/lib/access/meter";
import { getCompany } from "@/lib/workflow";
import type { MemberActor } from "../auth";
import { tool, ToolError } from "../tool";

/** Ett verktyg för medlemmar. Anroparen är alltid en medlem, och allt gäller bara hens bolag. */
export function memberTool<S extends z.ZodRawShape>(
  server: McpServer,
  def: { name: string; description: string; kind: "read" | "write"; input: S; run: (args: z.infer<z.ZodObject<S>>, member: MemberActor) => Promise<unknown> },
): void {
  tool(server, { ...def, run: (args, actor) => def.run(args, actor as MemberActor) });
}

export const who = (m: MemberActor) => ({ userId: m.id, orgId: m.orgId, isAdmin: m.isAdmin });

/**
 * Släpper ett företag till medlemmen inom samma dygns- och minutgränser som i appen. Anropas även före ändringar: annars
 * kunde en anteckning eller ett loggat samtal göra ett företag till "eget", och eget räknas inte mot gränsen.
 */
export async function release(m: MemberActor, companyId: string) {
  const company = await getCompany(companyId);
  if (!company) throw new ToolError("Företaget finns inte.");
  const plan = await releaseCompanies(who(m), [companyId]);
  if (plan.reason) throw new ToolError(LIMIT_MESSAGE[plan.reason]);
  return company;
}

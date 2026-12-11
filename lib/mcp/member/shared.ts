import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { LIMIT_MESSAGE } from "@/lib/access/limits";
import { checkRate } from "@/lib/access/meter";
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

/**
 * Listorna är fria för en ansluten app: inget dygnstak, och inget räknas mot gränserna i webbappen. Kvar är bara en
 * hastighetsspärr per minut, så att en app i loop inte belastar databasen.
 */
export async function throttle(m: MemberActor, kind: "search" | "list") {
  const rate = await checkRate({ userId: m.id, orgId: m.orgId, isAdmin: m.isAdmin }, kind);
  if (!rate.ok) throw new ToolError(LIMIT_MESSAGE.minute);
}

export async function findCompany(companyId: string) {
  const company = await getCompany(companyId);
  if (!company) throw new ToolError("Företaget finns inte.");
  return company;
}

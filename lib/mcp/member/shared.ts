import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";
import { LIMIT_MESSAGE } from "@/lib/access/limits";
import { checkRate } from "@/lib/access/meter";
import { getCompany } from "@/lib/workflow";
import type { MemberActor } from "../auth";
import { tool, ToolError } from "../tool";
import { QUOTA_MESSAGE, releaseToAgent } from "./quota";

/** Ett verktyg för medlemmar. Anroparen är alltid en medlem, och allt gäller bara hens bolag. */
export function memberTool<S extends z.ZodRawShape>(
  server: McpServer,
  def: { name: string; description: string; kind: "read" | "write"; input: S; run: (args: z.infer<z.ZodObject<S>>, member: MemberActor) => Promise<unknown> },
): void {
  tool(server, { ...def, run: (args, actor) => def.run(args, actor as MemberActor) });
}

/** Hastighetsspärr per minut, så att en app i loop inte belastar databasen. Dygnstaket finns i quota.ts. */
export async function throttle(m: MemberActor, kind: "search" | "list") {
  const rate = await checkRate({ userId: m.id, orgId: m.orgId, isAdmin: m.isAdmin }, kind);
  if (!rate.ok) throw new ToolError(LIMIT_MESSAGE.minute);
}

export async function findCompany(companyId: string) {
  const company = await getCompany(companyId);
  if (!company) throw new ToolError("Företaget finns inte.");
  return company;
}

export const quotaWho = (m: MemberActor) => ({ userId: m.id, orgId: m.orgId, isAdmin: m.isAdmin });

/** De rader appen får inom dagens tak. Säger ifrån när det inte ryms någon alls. */
export async function withinQuota<T extends { id: string }>(m: MemberActor, rows: T[]): Promise<T[]> {
  const allowed = await releaseToAgent(quotaWho(m), rows.map((r) => r.id));
  if (rows.length > 0 && allowed.size === 0) throw new ToolError(QUOTA_MESSAGE);
  return rows.filter((r) => allowed.has(r.id));
}

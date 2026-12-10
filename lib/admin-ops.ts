import { pool } from "./db";
import { publicwwwConfigSchema } from "./sources/schema";
import { invalidateCatalogue } from "./catalogue-tag";

// Adminändringar som både knapparna i admin och MCP-verktygen gör, så att de inte kan glida isär.

export class AdminOpError extends Error {}

/** Byter sökfrågan för en källkodskälla. Frasen citeras och övriga inställningar står kvar. Ger den förra frågan. */
export async function setSourceQuery(supplierId: string, phrase: string) {
  const text = phrase.trim().replace(/^"(.*)"$/, "$1");
  if (!text || text.includes('"')) throw new AdminOpError("Ange frasen utan citattecken inuti.");
  const { rows } = await pool.query(`select slug, name, kind, config from suppliers where id = $1 and method = 'publicwww'`, [supplierId]);
  const s = rows[0] as { slug: string; name: string; kind: string; config: Record<string, unknown> } | undefined;
  if (!s) throw new AdminOpError("Källan finns inte eller använder inte källkodssökning.");
  const parsed = publicwwwConfigSchema.safeParse({ ...s.config, query: `"${text}"` });
  if (!parsed.success) throw new AdminOpError(parsed.error.issues[0]?.message ?? "Ogiltig sökfråga.");
  await pool.query(`update suppliers set config = $2, updated_at = now() where id = $1`, [supplierId, JSON.stringify(parsed.data)]);
  invalidateCatalogue();
  return { slug: s.slug, name: s.name, kind: s.kind, query: parsed.data.query, previousQuery: s.config.query as string | undefined };
}

/** Markerar en förfrågan om åtkomst som hanterad. Null när den inte fanns eller redan var hanterad. */
export async function handleAccessRequest(id: string): Promise<{ email: string; company: string } | null> {
  const { rows } = await pool.query(`update access_requests set handled_at = now() where id = $1 and handled_at is null returning email, company`, [id]);
  return (rows[0] as { email: string; company: string } | undefined) ?? null;
}

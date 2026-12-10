"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { pool } from "@/lib/db";
import { publicwwwConfigSchema } from "@/lib/sources/schema";

const UUID = /^[0-9a-f-]{36}$/i;

/** Byter sökfrågan för en källkodskälla. Frasen citeras, och resten av inställningarna står kvar. */
export async function applyQueryAction(f: FormData) {
  const a = await requireAdmin();
  const id = String(f.get("supplier_id") ?? "");
  const text = String(f.get("query") ?? "").trim();
  if (!UUID.test(id) || !text || text.includes('"')) return;
  const { rows } = await pool.query(`select slug, name, kind, config from suppliers where id = $1 and method = 'publicwww'`, [id]);
  const s = rows[0] as { slug: string; name: string; kind: string; config: Record<string, unknown> } | undefined;
  if (!s) return;
  const parsed = publicwwwConfigSchema.safeParse({ ...s.config, query: `"${text}"` });
  if (!parsed.success) redirect(`/admin/insamling/kontroll/${s.slug}?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Ogiltig sökfråga.")}`);
  await pool.query(`update suppliers set config = $2, updated_at = now() where id = $1`, [id, JSON.stringify(parsed.data)]);
  await audit(a.user, "source.update", "source", { id: s.slug, name: s.name, details: { kind: s.kind, query: parsed.data.query, previousQuery: s.config.query } });
  revalidatePath("/admin", "layout");
  redirect(`/admin/insamling/kontroll/${s.slug}?ok=${encodeURIComponent("Sökfrågan byttes. Kör källan för att hämta med den.")}`);
}

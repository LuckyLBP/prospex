"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { AdminOpError, setSourceQuery } from "@/lib/admin-ops";

const UUID = /^[0-9a-f-]{36}$/i;

/** Byter sökfrågan för en källkodskälla. Frasen citeras, och resten av inställningarna står kvar. */
export async function applyQueryAction(f: FormData) {
  const a = await requireAdmin();
  const id = String(f.get("supplier_id") ?? "");
  const text = String(f.get("query") ?? "").trim();
  if (!UUID.test(id) || !text) return;
  const back = `/admin/insamling/kontroll/${String(f.get("slug") ?? "").replace(/[^a-z0-9-]/g, "")}`;
  let s: Awaited<ReturnType<typeof setSourceQuery>>;
  try {
    s = await setSourceQuery(id, text);
  } catch (e) {
    if (e instanceof AdminOpError) redirect(`${back}?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  await audit(a.user, "source.update", "source", { id: s.slug, name: s.name, details: { kind: s.kind, query: s.query, previousQuery: s.previousQuery } });
  revalidatePath("/admin", "layout");
  redirect(`${back}?ok=${encodeURIComponent("Sökfrågan byttes. Kör källan för att hämta med den.")}`);
}

"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createApiKey, revokeApiKey } from "@/lib/api/keys";
import { audit } from "@/lib/audit";
import { requireAdmin } from "@/lib/auth";
import { pool } from "@/lib/db";

const UUID = /^[0-9a-f-]{36}$/i;
const PAGE = "/admin/api-nycklar";

export type CreateState = { key?: string; name?: string; error?: string };

/** Bara plattformsadmin. Nyckeln returneras till sidan en gång, aldrig via adressen eller loggen. */
export async function createKeyAction(_: CreateState, f: FormData): Promise<CreateState> {
  const a = await requireAdmin();
  const orgId = String(f.get("org_id") ?? "");
  const name = String(f.get("name") ?? "").trim();
  if (!name || name.length > 60 || name.includes("@")) return { error: "Ange ett namn på högst 60 tecken, utan @." };
  const org = UUID.test(orgId) ? (await pool.query(`select name from organizations where id = $1 and active`, [orgId])).rows[0] : undefined;
  if (!org) return { error: "Välj ett aktivt bolag." };
  const { id, key } = await createApiKey(orgId, name);
  await audit(a.user, "apikey.create", "apikey", { id, name, details: { org: org.name } });
  revalidatePath(PAGE);
  return { key, name };
}

export async function revokeKeyAction(f: FormData) {
  const a = await requireAdmin();
  const id = String(f.get("id") ?? "");
  const name = UUID.test(id) ? await revokeApiKey(id) : null;
  if (!name) redirect(`${PAGE}?error=${encodeURIComponent("Nyckeln är redan återkallad.")}`);
  await audit(a.user, "apikey.revoke", "apikey", { id, name });
  revalidatePath(PAGE);
  redirect(`${PAGE}?ok=${encodeURIComponent(`${name} är återkallad.`)}`);
}

import { createHash, randomBytes } from "node:crypto";
import { pool } from "../db";

export type ApiKey = { id: string; orgId: string; name: string };

const FORMAT = /^px_live_[A-Za-z0-9_-]{32}$/;
export const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** Nyckeln visas en gång. Bara hashen sparas. */
export async function createApiKey(orgId: string, name: string): Promise<{ id: string; key: string }> {
  const key = `px_live_${randomBytes(24).toString("base64url")}`;
  const { rows } = await pool.query(`insert into api_keys (org_id, name, key_hash, key_prefix) values ($1,$2,$3,$4) returning id`, [
    orgId, name, hashKey(key), key.slice(0, 12),
  ]);
  return { id: rows[0].id as string, key };
}

export async function revokeApiKey(id: string): Promise<boolean> {
  const r = await pool.query(`update api_keys set revoked_at = now() where id = $1 and revoked_at is null`, [id]);
  return r.rowCount === 1;
}

/** Null om nyckeln saknas, är fel, återkallad eller bolaget är avstängt. */
export async function authenticate(authorization: string | null): Promise<ApiKey | null> {
  const key = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!FORMAT.test(key)) return null;
  const { rows } = await pool.query(
    `update api_keys k set last_used_at = now() from organizations o
      where k.key_hash = $1 and k.revoked_at is null and o.id = k.org_id and o.active
      returning k.id, k.org_id, k.name`,
    [hashKey(key)],
  );
  return rows[0] ? { id: rows[0].id, orgId: rows[0].org_id, name: rows[0].name } : null;
}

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

/** Nyckelns namn om den återkallades nu, annars null. */
export async function revokeApiKey(id: string): Promise<string | null> {
  const { rows } = await pool.query(`update api_keys set revoked_at = now() where id = $1 and revoked_at is null returning name`, [id]);
  return (rows[0]?.name as string | undefined) ?? null;
}

export type ApiKeyRow = {
  id: string; name: string; org_name: string; key_prefix: string; created_at: Date; last_used_at: Date | null; revoked_at: Date | null;
};

export async function listApiKeys(): Promise<ApiKeyRow[]> {
  const { rows } = await pool.query(
    `select k.id, k.name, o.name as org_name, k.key_prefix, k.created_at, k.last_used_at, k.revoked_at
       from api_keys k join organizations o on o.id = k.org_id order by (k.revoked_at is not null), k.created_at desc`,
  );
  return rows as ApiKeyRow[];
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

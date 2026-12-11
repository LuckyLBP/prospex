/**
 * Nycklar till /api/v1.
 *
 *   set -a; . ./.env.local; set +a
 *   npx tsx scripts/api-key.mts list
 *   npx tsx scripts/api-key.mts create "Effektiv Media" Ringello
 *   npx tsx scripts/api-key.mts revoke <id>
 */
import { createApiKey, revokeApiKey } from "../lib/api/keys";
import { pool } from "../lib/db";

const [command, first, second] = process.argv.slice(2);

if (command === "create" && first && second) {
  const org = (await pool.query(`select id from organizations where name = $1 and active`, [first])).rows[0];
  if (!org) throw new Error(`Inget aktivt bolag heter ${first}`);
  const { id, key } = await createApiKey(org.id, second);
  console.log(`Nyckel ${id} för ${first}. Visas bara nu:\n${key}`);
} else if (command === "revoke" && first) {
  console.log((await revokeApiKey(first)) ? "Återkallad." : "Hittade ingen aktiv nyckel med det id:t.");
} else if (command === "list") {
  const { rows } = await pool.query(
    `select k.id, o.name as bolag, k.name, k.key_prefix, k.created_at, k.last_used_at, k.revoked_at from api_keys k join organizations o on o.id = k.org_id order by k.created_at`,
  );
  console.table(rows);
} else {
  console.log("Användning: list | create <bolag> <namn> | revoke <id>");
  process.exitCode = 1;
}
await pool.end();

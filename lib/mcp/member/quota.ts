import { pool } from "@/lib/db";
import { addDays, dateKey, startOfDayUtc } from "@/lib/time";

// Så många olika företag en ansluten AI-app får ta del av per person och dygn. Räknas för sig, så att appen inte tar av
// de 500 som personen själv får öppna i webbappen.

export const AGENT_COMPANIES_PER_DAY = 5000;
export const QUOTA_MESSAGE = `Dagens gräns på ${AGENT_COMPANIES_PER_DAY} företag via AI-appar är nådd. Den nollställs vid midnatt.`;

/**
 * Vilka av företagen appen får, och bokför dem. Ett företag räknas en gång per dygn. Under ett lås, så att samtidiga anrop
 * inte slinker förbi gränsen.
 */
export async function releaseToAgent(who: { userId: string; orgId: string; isAdmin?: boolean }, ids: readonly string[], cap: number = AGENT_COMPANIES_PER_DAY): Promise<Set<string>> {
  const requested = [...new Set(ids)];
  if (requested.length === 0) return new Set();
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`select pg_advisory_xact_lock(hashtext($1))`, [`agent:${who.userId}`]);
    const today = dateKey(new Date());
    const day = [who.userId, startOfDayUtc(today), startOfDayUtc(addDays(today, 1))];
    const seen = new Set<string>(
      (await client.query(`select company_id::text as id from access_log where user_id = $1 and kind = 'agent' and at >= $2 and at < $3 and company_id = any($4::uuid[])`, [...day, requested])).rows.map((r) => r.id as string),
    );
    const used = (await client.query(`select count(distinct company_id)::int n from access_log where user_id = $1 and kind = 'agent' and at >= $2 and at < $3`, day)).rows[0].n as number;
    const fresh = requested.filter((id) => !seen.has(id));
    const counted = who.isAdmin ? fresh : fresh.slice(0, Math.max(0, cap - used));
    if (counted.length > 0) {
      await client.query(`insert into access_log (user_id, org_id, kind, company_id) select $1, $2, 'agent', unnest($3::uuid[])`, [who.userId, who.orgId, counted]);
    }
    await client.query("commit");
    return new Set([...seen, ...counted]);
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

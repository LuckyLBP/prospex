import { pool } from "@/lib/db";
import { addDays, dateKey, startOfDayUtc } from "@/lib/time";

// Spaningar som en ansluten AI-app startar kostar våra AI- och uppslagsanrop, så de har ett eget dygnstak. Vill appen läsa
// webbplatser med sina egna verktyg får den göra det hur mycket den vill. Spaning i appen räknas inte hit.

export const SCANS_PER_DAY = 10;

/**
 * Tar en av dagens platser och returnerar loggradens id, eller null när taket är nått. Platsen tas före bygget och under
 * ett lås, så att flera samtidiga anrop inte slinker förbi.
 */
export async function reserveScan(user: { id: string; email: string }, orgSlug: string, cap: number = SCANS_PER_DAY): Promise<number | null> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query(`select pg_advisory_xact_lock(hashtext($1))`, [`mcp-scan:${user.id}`]);
    const today = dateKey(new Date());
    const used = (await client.query(
      `select count(*)::int n from audit_log
        where actor_id = $1 and action = 'profile.create' and details->>'via' = 'mcp-medlem' and at >= $2 and at < $3`,
      [user.id, startOfDayUtc(today), startOfDayUtc(addDays(today, 1))],
    )).rows[0].n as number;
    let id: number | null = null;
    if (used < cap) {
      id = Number((await client.query(
        `insert into audit_log (actor_id, actor_email, action, entity, details) values ($1, $2, 'profile.create', 'company', $3) returning id`,
        [user.id, user.email, JSON.stringify({ via: "mcp-medlem", org: orgSlug })],
      )).rows[0].id);
    }
    await client.query("commit");
    return id;
  } catch (e) {
    await client.query("rollback").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/** Skriver vad platsen användes till. */
export async function recordScan(id: number, scan: { id: string; shown: string; kind: string; org: string }): Promise<void> {
  await pool.query(`update audit_log set entity_id = $2, entity_name = $3, details = $4 where id = $1`, [
    id, scan.id, scan.shown, JSON.stringify({ input: scan.shown, kind: scan.kind, org: scan.org, via: "mcp-medlem" }),
  ]);
}

/** Lämnar tillbaka platsen: spaningen fanns redan eller kom aldrig igång, så den kostade ingenting. */
export async function releaseScan(id: number): Promise<void> {
  await pool.query(`delete from audit_log where id = $1`, [id]);
}

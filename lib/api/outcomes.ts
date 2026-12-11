import { pool } from "../db";
import type { ApiKey } from "./keys";
import { formatOrgnr, mergeContact, toCallOutcome, type ApiOutcome, type ContactState } from "./rules";

export type OutcomeInput = { externalId: string; orgnr: string; outcome: ApiOutcome; note: string | null; callbackAt: Date | null };

/**
 * Tar emot utfallet av ett samtal. Samma externalId räknas en gång. Alla rader i katalogen med numret får samma kontaktstatus,
 * så en spärr gäller företaget och inte bara en dubblett. Samtalsloggen får en rad. Inga kalenderhändelser: den som ringde
 * sköter sina egna återkomster.
 */
export async function recordOutcome(key: ApiKey, input: OutcomeInput): Promise<"recorded" | "duplicate" | "not_found"> {
  const orgnr = formatOrgnr(input.orgnr);
  if (!orgnr) return "not_found";
  const mapped = toCallOutcome(input.outcome);
  const note = [mapped.note, input.note].filter(Boolean).join(". ").slice(0, 2000) || null;
  const client = await pool.connect();
  try {
    await client.query("begin");
    const companies = (await client.query(`select id from companies where orgnr = $1 order by (phone is null), id`, [orgnr])).rows as { id: string }[];
    if (companies.length === 0) {
      await client.query("rollback");
      return "not_found";
    }
    const fresh = await client.query(`insert into api_outcomes (org_id, external_id) values ($1,$2) on conflict do nothing`, [key.orgId, input.externalId]);
    if (fresh.rowCount === 0) {
      await client.query("rollback");
      return "duplicate";
    }

    await client.query(
      `insert into call_logs (org_id, company_id, user_id, user_email, outcome, note, callback_at) values ($1,$2,null,$3,$4,$5,$6)`,
      [key.orgId, companies[0].id, key.name, mapped.outcome, note, mapped.outcome === "callback" ? input.callbackAt : null],
    );

    for (const { id } of companies) {
      await client.query(`insert into contacts (org_id, company_id) values ($1,$2) on conflict (org_id, company_id) do nothing`, [key.orgId, id]);
      const row = (await client.query(
        `select outcome, next_callback_at, meeting_at from contacts where org_id = $1 and company_id = $2 for update`,
        [key.orgId, id],
      )).rows[0];
      const current: ContactState = { outcome: row.outcome, nextCallbackAt: row.next_callback_at, meetingAt: row.meeting_at };
      const next = mergeContact(current, mapped.outcome, input.callbackAt);
      const changed = next !== current;
      await client.query(
        `update contacts set outcome = $3, next_callback_at = $4, meeting_at = $5,
                note = case when $6 then coalesce($7, note) else note end,
                callback_has_time = case when $6 then $4::timestamptz is not null else callback_has_time end,
                last_called_at = now(), last_called_by = null, last_called_by_email = $8, call_count = call_count + 1,
                archived_at = case when $9 then coalesce(archived_at, now()) else archived_at end, updated_at = now()
          where org_id = $1 and company_id = $2`,
        [key.orgId, id, next.outcome, next.nextCallbackAt, next.meetingAt, changed, note, key.name, mapped.archive && changed],
      );
    }
    await client.query("commit");
    return "recorded";
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

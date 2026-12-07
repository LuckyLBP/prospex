import { pool } from "../db";
import { KEEP_DATE_MESSAGE } from "./schedule-message";

/** "Ring igen" utan datum finns varken bland nya samtal eller återkomster, så det datumet går inte att bara ta bort. */
export class KeepDateError extends Error {
  constructor() {
    super(KEEP_DATE_MESSAGE);
  }
}

/**
 * Lägger en återkomst på ett företag UTAN att logga ett samtal: datum (och valfri tid) som säljaren ska ringa upp. Företaget
 * blir säljarens att ringa den dagen (samma kön som "Ring igen"), och med klockslag hamnar det i kalendern. `callbackAt` null
 * tar bort återkomsten. Utfall, antal samtal och historik rörs inte.
 */
export async function scheduleCallback(i: {
  orgId: string;
  user: { id: string; email: string };
  companyId: string;
  callbackAt: Date | null;
  hasTime: boolean;
}): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const c = await client.query(`select name from companies where id = $1`, [i.companyId]);
    if (!c.rows[0]) throw new Error("Företaget finns inte");
    const name = (c.rows[0].name as string | null) ?? "Okänt företag";
    const hasTime = !!i.callbackAt && i.hasTime;

    if (!i.callbackAt) {
      const k = await client.query(`select outcome from contacts where org_id = $1 and company_id = $2 for update`, [i.orgId, i.companyId]);
      if (k.rows[0]?.outcome === "callback") throw new KeepDateError();
    }

    await client.query(
      `insert into contacts (org_id, company_id, last_called_by, last_called_by_email, next_callback_at, callback_has_time)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (org_id, company_id) do update set
         next_callback_at = excluded.next_callback_at,
         callback_has_time = excluded.callback_has_time,
         last_called_by = case when excluded.next_callback_at is not null then excluded.last_called_by else contacts.last_called_by end,
         last_called_by_email = case when excluded.next_callback_at is not null then excluded.last_called_by_email else contacts.last_called_by_email end,
         updated_at = now()`,
      [i.orgId, i.companyId, i.user.id, i.user.email, i.callbackAt, hasTime],
    );
    // En ny återkomst ersätter säljarens tidigare framtida återringning för företaget.
    await client.query(
      `delete from calendar_events where org_id = $1 and company_id = $2 and user_id = $3 and kind = 'aterringning' and starts_at > now()`,
      [i.orgId, i.companyId, i.user.id],
    );
    if (i.callbackAt && hasTime) {
      await client.query(
        `insert into calendar_events (org_id, user_id, company_id, kind, title, starts_at, ends_at) values ($1,$2,$3,'aterringning',$4,$5,$6)`,
        [i.orgId, i.user.id, i.companyId, `Ring tillbaka: ${name}`, i.callbackAt, new Date(i.callbackAt.getTime() + 15 * 60_000)],
      );
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    throw e;
  } finally {
    client.release();
  }
}

import { pool } from "../db";
import { CallError } from "./log";

export const NOTE_MAX = 2000;

/** En fri anteckning på ett företag, delad inom bolaget. */
export async function addCompanyNote(orgId: string, user: { id: string; email: string }, companyId: string, body: string) {
  const text = body.trim();
  if (text.length < 1 || text.length > NOTE_MAX) throw new CallError(`Anteckningen måste vara mellan 1 och ${NOTE_MAX} tecken.`);
  const { rows } = await pool.query(
    `insert into company_notes (org_id, company_id, user_id, user_email, body)
     select $1, c.id, $3, $4, $5 from companies c where c.id = $2
     returning id, body, created_at, user_email`,
    [orgId, companyId, user.id, user.email, text],
  );
  if (!rows[0]) throw new CallError("Företaget finns inte.");
  return rows[0] as { id: string; body: string; created_at: Date; user_email: string };
}

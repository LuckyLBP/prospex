import { audit } from "@/lib/audit";
import { pool } from "@/lib/db";
import { sendEmail } from "@/lib/email/send";
import { listReadyEmail, type Email } from "@/lib/email/templates";

// Meddelar bolagen som bett om en byrås kundlista när körningen är klar. Listan publiceras aldrig av sig själv: den är
// privat för dem (visible.ts) tills en admin granskat den och publicerat den för alla. Kunder som bara har "samma spår i
// koden" räknas inte in i gränsen för mejl.

/** En lista som spaningen sökt av sig själv (ingen har bett om den) mejlas bara vid fler än 20 kunder. */
export const MIN_AUTO_NOTIFY_CUSTOMERS = 21;

export type Send = (to: string, mail: Email) => Promise<void>;

/** Mejlar dem som bett om en opublicerad byrålista som nu har kunder. Kastar aldrig: körningen är redan klar. */
export async function notifyListReady(supplierId: string, send: Send = sendEmail): Promise<void> {
  try {
    const { rows } = await pool.query(
      `select s.slug, s.name, s.kind,
         (select count(*)::int from company_signals cs where cs.supplier_id = s.id) as customers
       from suppliers s where s.id = $1 and s.method = 'agency' and not s.published`,
      [supplierId],
    );
    const s = rows[0];
    if (!s || s.customers === 0) return;
    const { sent } = await notifyRequesters(supplierId, { slug: s.slug, name: s.name, customers: s.customers }, send);
    if (sent > 0) await audit({ id: null, email: "system" }, "source.ready", "source", { id: s.slug, name: s.name, details: { kind: s.kind, customers: s.customers } });
  } catch (e) {
    console.error("[kundlista] kunde inte meddela att listan är klar:", e instanceof Error ? e.message : e);
  }
}

/**
 * Mejlar dem som bett om listan och fortfarande är aktiva i bolaget. Raden märks innan mejlet går, så att ingen får det
 * två gånger. Går det inte att skicka tas märket bort och felet loggas. Kastar aldrig: listan finns redan.
 */
export async function notifyRequesters(supplierId: string, list: { slug: string; name: string; customers: number }, send: Send = sendEmail): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  try {
    const { rows } = await pool.query(
      `update list_requests r set notified_at = now()
       from profiles p, memberships m, organizations o
       where r.supplier_id = $1 and r.notified_at is null
         and p.user_id = r.requested_by and p.active
         and m.user_id = p.user_id and m.org_id = r.org_id
         and o.id = r.org_id and o.active
         and (not r.auto or (select count(*) from company_signals cs where cs.supplier_id = r.supplier_id and coalesce(cs.raw->>'confidence', '') <> 'pattern') >= $2::int)
       returning r.id, r.domain, p.email::text as email, coalesce(nullif(p.full_name, ''), split_part(p.email::text, '@', 1)) as name`,
      [supplierId, MIN_AUTO_NOTIFY_CUSTOMERS],
    );
    const base = (process.env.NEXT_PUBLIC_APP_URL ?? "https://prospex.se").replace(/\/$/, "");
    for (const r of rows) {
      try {
        await send(r.email, listReadyEmail({ name: r.name, list: list.name, domain: r.domain, customers: list.customers, url: `${base}/app/leverantorer/${list.slug}` }));
        result.sent++;
      } catch (e) {
        result.failed++;
        console.error(`[kundlista] kunde inte mejla ${r.email}:`, e instanceof Error ? e.message : e);
        await pool.query(`update list_requests set notified_at = null where id = $1`, [r.id]).catch(() => {});
      }
    }
  } catch (e) {
    console.error("[kundlista] kunde inte meddela dem som bett om listan:", e instanceof Error ? e.message : e);
  }
  return result;
}

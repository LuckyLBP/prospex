import { visibleTo } from "./agencies/visible";
import { pool } from "./db";
import { sendEmail } from "./email/send";
import { dailyReportEmail, type Email } from "./email/templates";
import { dateKey, startOfDayUtc } from "./time";

// Dagsrapporten: vilka källor som hämtats och hur många nya företag de gav. Visas på startsidan och mejlas på vardagsmorgnar
// av /api/cron/daily-report. Varje bolag ser publicerade källor och sina egna privata listor, aldrig andras.

export const REPORT_SOURCES = 15;
const HOUR = 3600_000;
/** En rapport går aldrig längre bakåt än så, även om den förra är gammal. */
const MAX_LOOKBACK = 7 * 24 * HOUR;

export interface ReportSource { slug: string; name: string; kind: "supplier" | "list"; found: number }
export interface Report { sources: ReportSource[]; total: number }

/** Hur långt bakåt rapporten går utan en tidigare: ett dygn, men tre från lördag till måndag så att helgen kommer med. Ren. */
export function reportHours(now: Date): number {
  const day = new Date(`${dateKey(now)}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 1 || day === 6 ? 72 : 24;
}

/** Från när ett mejl räknar: där förra rapporten slutade, annars enligt reportHours. Ren. */
export function reportSince(now: Date, last: Date | null): Date {
  if (!last) return new Date(now.getTime() - reportHours(now) * HOUR);
  return new Date(Math.max(last.getTime(), now.getTime() - MAX_LOOKBACK));
}

/** Källorna som hämtats eller fått nya företag i perioden, flest nya först, och antalet olika nya företag. */
export async function loadReport(orgId: string, since: Date, until: Date): Promise<Report> {
  const inPeriod = `cs.supplier_id = s.id and cs.first_seen_at > $2 and cs.first_seen_at <= $3`;
  const args = [orgId, since, until];
  const [sources, total] = await Promise.all([
    pool.query(
      `select s.slug, s.name, s.kind, (select count(*)::int from company_signals cs where ${inPeriod}) as found
       from suppliers s
       where ${visibleTo("$1")}
         and (exists (select 1 from scrape_runs r where r.supplier_id = s.id and r.status = 'success' and r.finished_at > $2 and r.finished_at <= $3)
              or exists (select 1 from company_signals cs where ${inPeriod}))
       order by found desc, s.name`,
      args,
    ),
    pool.query(
      `select count(distinct cs.company_id)::int as n from company_signals cs join suppliers s on s.id = cs.supplier_id
       where ${visibleTo("$1")} and cs.first_seen_at > $2 and cs.first_seen_at <= $3`,
      args,
    ),
  ]);
  return { sources: sources.rows as ReportSource[], total: total.rows[0].n as number };
}

export const sourcePath = (s: Pick<ReportSource, "slug" | "kind">) => `/app/${s.kind === "list" ? "listor" : "leverantorer"}/${s.slug}`;

export type Send = (to: string, mail: Email) => Promise<void>;
export interface RunResult { checked: number; sent: number; failed: number }

/**
 * Mejlar alla aktiva användare som inte stängt av rapporten, högst en gång per svensk dag. Utan nya företag skickas inget.
 * Personen märks innan mejlet går, så att en omkörning inte mejlar dubbelt; går det inte att skicka sätts märket tillbaka.
 */
export async function runDailyReport(baseUrl: string, now: Date = new Date(), send: Send = sendEmail, pauseMs = 500): Promise<RunResult> {
  const today = startOfDayUtc(dateKey(now));
  const { rows } = await pool.query(
    `select p.user_id, p.email::text as email, coalesce(nullif(p.full_name, ''), split_part(p.email::text, '@', 1)) as name, m.org_id, mp.last_report_at
     from profiles p
     join memberships m on m.user_id = p.user_id
     join organizations o on o.id = m.org_id and o.active
     left join member_prefs mp on mp.user_id = p.user_id
     where p.active and coalesce(mp.daily_report, true) and (mp.last_report_at is null or mp.last_report_at < $1)`,
    [today],
  );
  const mark = (userId: string, at: Date | null) =>
    pool.query(`insert into member_prefs (user_id, last_report_at) values ($1, $2) on conflict (user_id) do update set last_report_at = excluded.last_report_at`, [userId, at]);

  const result: RunResult = { checked: rows.length, sent: 0, failed: 0 };
  for (const r of rows) {
    const last = (r.last_report_at as Date | null) ?? null;
    try {
      const report = await loadReport(r.org_id, reportSince(now, last), now);
      await mark(r.user_id, now);
      if (report.total === 0) continue;
      const mail = dailyReportEmail({
        name: r.name,
        total: report.total,
        sources: report.sources.slice(0, REPORT_SOURCES).map((s) => ({ name: s.name, found: s.found, url: `${baseUrl}${sourcePath(s)}` })),
        more: Math.max(0, report.sources.length - REPORT_SOURCES),
        url: `${baseUrl}/app`,
        settingsUrl: `${baseUrl}/app/installningar`,
      });
      try {
        await send(r.email, mail);
        result.sent++;
      } catch (e) {
        await mark(r.user_id, last);
        throw e;
      }
      // Resend tar bara några mejl i sekunden.
      await new Promise((done) => setTimeout(done, pauseMs));
    } catch (e) {
      result.failed++;
      console.error(`[dagsrapport] kunde inte mejla ${r.email}:`, e instanceof Error ? e.message : e);
    }
  }
  return result;
}

import { pool } from "../db";
import { visibleTo } from "../agencies/visible";
import { cardProfile, type ProfileRowForCard } from "../dialer/card-profile";
import { getCards } from "../dialer/cards";
import { personKey } from "../profile/people";
import { callableForm, formatOrgnr, type CompanyType } from "./rules";

/** Inget företag som bolaget pratat med de senaste dagarna lämnas ut igen. */
export const QUIET_DAYS = 30;

const ORG = `c.registry->'organisation'`;
const CITY = `${ORG}->'address'->>'city'`;

export async function listSources(orgId: string) {
  const { rows } = await pool.query(
    `select s.slug, s.name, s.kind, count(c.id)::int as companies
       from suppliers s
       join company_signals cs on cs.supplier_id = s.id
       join companies c on c.id = cs.company_id and c.phone is not null and ${ORG}->'legalForm'->>'code' in ('AB','HB','KB')
      where ${visibleTo("$1")}
      group by s.id order by s.name`,
    [orgId],
  );
  return rows as { slug: string; name: string; kind: string; companies: number }[];
}

/** Källans eller katalogens företag som bolaget kan få se, villkor på aliaset `c`. */
const inVisibleSource = (sources: string | null) =>
  sources
    ? `exists (select 1 from company_signals cs join suppliers s on s.id = cs.supplier_id and ${visibleTo("$1")}
               where cs.company_id = c.id and s.slug = any(${sources}::text[]))`
    : `exists (select 1 from company_signals cs join suppliers s on s.id = cs.supplier_id and s.published where cs.company_id = c.id)`;

async function profileAccess(orgId: string): Promise<boolean> {
  return (await pool.query(`select profile_access from organizations where id = $1`, [orgId])).rows[0]?.profile_access === true;
}

/** Senaste profilen bolaget får se, per företag. Borttagna personer följer aldrig med. */
async function profiles(orgId: string, companyIds: string[]) {
  const out = new Map<string, ReturnType<typeof cardProfile>>();
  if (companyIds.length === 0 || !(await profileAccess(orgId))) return out;
  const { rows } = await pool.query(
    `select c.id as company_id, x.*,
            coalesce((select array_agg(name_key) from people_suppressed ps where ps.company_id = c.id), '{}') as suppressed
       from unnest($2::uuid[]) as c(id)
       cross join lateral (
         select p.id, p.status, p.stage, p.finished_at, p.profile->'overview'->>'summary' as summary,
                p.profile->'contact'->'people' as people, p.profile->'registry'->'figures' as figures,
                jsonb_build_object('offering', p.profile->'overview'->'offering', 'audience', p.profile->'overview'->'audience',
                  'talkingPoints', p.profile->'talkingPoints', 'services', p.profile->'services') as extra
           from company_profiles p join profile_org_access a on a.profile_id = p.id and a.org_id = $1
          where (p.company_id = c.id or p.target_company_id = c.id) and p.status = 'done'
          order by p.finished_at desc nulls last limit 1) x`,
    [orgId, companyIds],
  );
  for (const r of rows) {
    const gone = new Set(r.suppressed as string[]);
    const profile = cardProfile(r as ProfileRowForCard);
    out.set(r.company_id, { ...profile, people: profile.people.filter((p) => !gone.has(personKey(p.name))) });
  }
  return out;
}

/** Den som troligast beslutar: vd eller ägare först. */
function decisionMaker(people: { name: string; role: string | null; email: string | null; phone: string | null }[]) {
  const rank = (role: string | null) => (/\b(vd|ägare|grundare|ceo|owner|founder)\b/i.test(role ?? "") ? 0 : 1);
  const best = [...people].sort((a, b) => rank(a.role) - rank(b.role))[0];
  return best ? { name: best.name, role: best.role, email: best.email, phone: best.phone } : null;
}

export type Lead = {
  id: string;
  orgnr: string;
  name: string;
  companyType: CompanyType;
  phone: string;
  email: string | null;
  website: string | null;
  city: string | null;
  contact: ReturnType<typeof decisionMaker>;
  talkingPoints: string[];
  source: string;
};

/**
 * Företag som går att ringa för bolaget: AB, HB och KB utan reklamspärr, ett per telefonnummer, och inget nummer som bolaget
 * redan har hand om (utfall, arkiverat, återkomst, möte, ringt nyligen eller reserverat av en säljare).
 */
export async function listLeads(orgId: string, opts: { sources: string[]; city: string | null; cursor: string | null; limit: number }) {
  const args: unknown[] = [orgId, QUIET_DAYS];
  const p = (v: unknown) => { args.push(v); return `$${args.length}`; };
  const sourceParam = opts.sources.length ? p(opts.sources) : null;
  const filters = [inVisibleSource(sourceParam)];
  if (opts.city) filters.push(`${CITY} ilike ${p(`%${opts.city}%`)}`);
  const after = opts.cursor ? `where id > ${p(opts.cursor)}::uuid` : "";

  const { rows } = await pool.query(
    `with handled as (
       select o.phone from contacts k join companies o on o.id = k.company_id
        where k.org_id = $1 and o.phone is not null
          and (k.archived_at is not null or k.next_callback_at is not null or k.meeting_at is not null
               or (k.outcome is not null and k.outcome not in ('no_answer','busy'))
               or k.last_called_at >= now() - make_interval(days => $2::int))
       union
       select o.phone from claims cl join companies o on o.id = cl.company_id
        where cl.org_id = $1 and cl.claimed_until > now() and o.phone is not null
     ),
     one_per_phone as (
       select distinct on (c.phone) c.id, c.orgnr, c.name, c.phone, c.email, c.website, ${CITY} as city, ${ORG} as org,
              (select s.slug from company_signals cs join suppliers s on s.id = cs.supplier_id and ${visibleTo("$1")}
                where cs.company_id = c.id ${sourceParam ? `and s.slug = any(${sourceParam}::text[])` : ""} order by s.slug limit 1) as source
         from companies c
        where c.phone is not null and c.orgnr ~ '^[59][0-9][2-9]' and c.name is not null
          and ${ORG}->'legalForm'->>'code' in ('AB','HB','KB')
          and coalesce(${ORG}->>'advertisingBlocked', 'false') <> 'true'
          and coalesce(${ORG}->>'active', 'true') <> 'false'
          and ${ORG}->>'deregisteredAt' is null
          and coalesce(jsonb_array_length(case when jsonb_typeof(${ORG}->'proceedings') = 'array' then ${ORG}->'proceedings' end), 0) = 0
          and c.phone not in (select phone from handled)
          and ${filters.join(" and ")}
        order by c.phone, c.id
     )
     select * from one_per_phone ${after} order by id limit ${Math.floor(opts.limit) + 1}`,
    args,
  );

  const page = rows.slice(0, opts.limit);
  const extra = await profiles(orgId, page.map((r) => r.id));
  const leads: Lead[] = page.flatMap((r) => {
    const companyType = callableForm(r.orgnr, r.org);
    if (!companyType) return [];
    const profile = extra.get(r.id);
    return [{
      id: r.id, orgnr: r.orgnr, name: r.name, companyType, phone: r.phone, email: r.email, website: r.website, city: r.city,
      contact: decisionMaker(profile?.people ?? []), talkingPoints: profile?.talkingPoints ?? [], source: `prospex:${r.source}`,
    }];
  });
  return { leads, nextCursor: rows.length > opts.limit ? (page[page.length - 1].id as string) : null };
}

/** Allt om ett företag som får lämnas ut, eller null. Interna anteckningar och säljarnas logg följer inte med. */
export async function getCompany(orgId: string, orgnrInput: string) {
  const orgnr = formatOrgnr(orgnrInput);
  if (!orgnr) return null;
  const { rows } = await pool.query(
    `select c.id, c.orgnr, ${ORG} as org from companies c where c.orgnr = $2 and ${inVisibleSource(null).replace("and s.published", `and ${visibleTo("$1")}`)}
      order by (c.phone is null), c.id`,
    [orgId, orgnr],
  );
  const row = rows.find((r) => callableForm(r.orgnr, r.org));
  if (!row) return null;
  const [card] = await getCards(orgId, [row.id]);
  if (!card) return null;
  const profile = (await profiles(orgId, [row.id])).get(row.id);
  return {
    id: card.id, orgnr: card.orgnr, name: card.name, companyType: callableForm(row.orgnr, row.org), phone: card.phone, email: card.email,
    website: card.website, city: card.city,
    registry: card.registry,
    website_findings: { facts: card.site.facts, issues: card.site.issues, seo: card.site.seo },
    sources: card.signals.map((s) => s.supplier),
    lastOutcome: card.contact?.outcome ?? null,
    profile: profile
      ? {
          summary: profile.summary, offering: profile.offering, audience: profile.audience, figures: profile.figures,
          people: profile.people.map(({ name, role, email, phone }) => ({ name, role, email, phone })),
          talkingPoints: profile.talkingPoints,
        }
      : null,
  };
}

const BLOCKING = ["skip_number", "not_interested", "existing_customer", "customer", "not_relevant", "not_customer", "no_website", "wrong_number"];

/** Det bolaget har sagt nej till eller redan har, i ändringsordning. "phone" betyder att bara numret är fel. */
export async function listBlocked(orgId: string, opts: { since: Date | null; cursor: string | null; limit: number }) {
  const [at, id] = opts.cursor?.split("|") ?? [];
  const { rows } = await pool.query(
    `select k.id, c.orgnr, c.phone, k.outcome, k.updated_at::text as at
       from contacts k join companies c on c.id = k.company_id
      where k.org_id = $1 and (k.archived_at is not null or k.outcome = any($2::text[]))
        and ($3::timestamptz is null or k.updated_at >= $3)
        and ($4::timestamptz is null or (k.updated_at, k.id) > ($4::timestamptz, $5::uuid))
      order by k.updated_at, k.id limit ${Math.floor(opts.limit) + 1}`,
    [orgId, BLOCKING, opts.since, at ?? null, id ?? null],
  );
  const page = rows.slice(0, opts.limit);
  const last = page[page.length - 1];
  return {
    blocked: page.map((r) => ({
      // Bara riktiga bolagsnummer lämnas ut, aldrig ett personnummer.
      orgnr: r.orgnr && /^[0-9]{2}[2-9]/.test(r.orgnr) ? (r.orgnr as string) : null,
      phone: r.phone as string | null,
      reason: (r.outcome as string | null) ?? "archived",
      scope: r.outcome === "wrong_number" ? "phone" : "company",
      updatedAt: new Date(r.at as string).toISOString(),
    })),
    nextCursor: rows.length > opts.limit && last ? `${last.at}|${last.id}` : null,
  };
}

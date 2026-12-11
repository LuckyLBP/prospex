import { createClient } from "@supabase/supabase-js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { pool } from "@/lib/db";

// Inloggningen till MCP: en OAuth-token utfärdad av Supabase (OAuth 2.1-servern) till en plattformsadmin.
// Adminrollen läses ur databasen vid VARJE anrop, så den som blir av med den blir av med åtkomsten direkt.

export type Actor = { id: string; email: string };

export const supabaseIssuer = (): string => `${process.env.NEXT_PUBLIC_SUPABASE_URL!.replace(/\/$/, "")}/auth/v1`;

/**
 * Användarens id ur en tokens verifierade innehåll, eller null. Bara token som getts till en app (client_id) räknas, så att
 * en vanlig inloggningssession inte går att använda här. Ren.
 */
export function oauthSubject(claims: Record<string, unknown> | null | undefined, issuer: string): { userId: string; clientId: string; expiresAt?: number } | null {
  if (!claims || claims.iss !== issuer) return null;
  const { sub, client_id: clientId, exp } = claims;
  if (typeof sub !== "string" || !sub || typeof clientId !== "string" || !clientId) return null;
  return { userId: sub, clientId, expiresAt: typeof exp === "number" ? exp : undefined };
}

/** Tokens ägare och vilken app den getts till, när signaturen stämmer. */
async function readToken(token: string) {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  // getClaims kontrollerar signaturen (asymmetriska nycklar) och att token inte gått ut.
  const { data } = await supabase.auth.getClaims(token);
  return oauthSubject(data?.claims as Record<string, unknown> | undefined, supabaseIssuer());
}

export async function verifyAdminToken(_req: Request, token?: string): Promise<AuthInfo | undefined> {
  if (!token) return undefined;
  const subject = await readToken(token);
  if (!subject) return undefined;
  const { rows } = await pool.query(`select email::text as email from profiles where user_id = $1 and is_platform_admin and active`, [subject.userId]);
  if (!rows[0]) return undefined;
  return { token, clientId: subject.clientId, scopes: [], expiresAt: subject.expiresAt, extra: { actor: { id: subject.userId, email: rows[0].email as string } satisfies Actor } };
}

/** En medlem som anropar medlemmarnas MCP, med det som gäller för bolaget just nu. */
export type MemberActor = Actor & { orgId: string; orgName: string; orgSlug: string; role: "owner" | "member"; isAdmin: boolean; profileAccess: boolean; listAccess: boolean };

/**
 * Medlemskapet läses vid VARJE anrop: stänger en admin av åtkomsten, bolaget eller personen slutar appen fungera direkt.
 */
export async function verifyMemberToken(_req: Request, token?: string): Promise<AuthInfo | undefined> {
  if (!token) return undefined;
  const subject = await readToken(token);
  if (!subject) return undefined;
  const actor = await memberActor(subject.userId);
  if (!actor) return undefined;
  return { token, clientId: subject.clientId, scopes: [], expiresAt: subject.expiresAt, extra: { actor } };
}

export async function memberActor(userId: string): Promise<MemberActor | null> {
  const { rows } = await pool.query(
    `select p.email::text as email, p.is_platform_admin, m.role, o.id, o.name, o.slug, o.profile_access, o.list_access
       from profiles p
       join memberships m on m.user_id = p.user_id
       join organizations o on o.id = m.org_id and o.active and o.agent_access
      where p.user_id = $1 and p.active
      order by m.created_at limit 1`,
    [userId],
  );
  const r = rows[0];
  if (!r) return null;
  return { id: userId, email: r.email, orgId: r.id, orgName: r.name, orgSlug: r.slug, role: r.role, isAdmin: r.is_platform_admin, profileAccess: r.profile_access === true, listAccess: r.list_access === true };
}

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

export async function verifyAdminToken(_req: Request, token?: string): Promise<AuthInfo | undefined> {
  if (!token) return undefined;
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  // getClaims kontrollerar signaturen (asymmetriska nycklar) och att token inte gått ut.
  const { data } = await supabase.auth.getClaims(token);
  const subject = oauthSubject(data?.claims as Record<string, unknown> | undefined, supabaseIssuer());
  if (!subject) return undefined;
  const { rows } = await pool.query(`select email::text as email from profiles where user_id = $1 and is_platform_admin and active`, [subject.userId]);
  if (!rows[0]) return undefined;
  return { token, clientId: subject.clientId, scopes: [], expiresAt: subject.expiresAt, extra: { actor: { id: subject.userId, email: rows[0].email as string } satisfies Actor } };
}

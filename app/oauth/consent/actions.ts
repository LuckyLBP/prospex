"use server";

import { redirect } from "next/navigation";
import { getAccess } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { createClient } from "@/lib/supabase/server";

/** Godkänner eller nekar en app som vill logga in. Plattformsadmins, och medlemmar i bolag som öppnats för det, får godkänna. */
export async function decideAction(f: FormData) {
  const a = await getAccess();
  if (!a.isAdmin && !a.agentAccess) redirect("/oauth/consent?error=Ditt%20konto%20får%20inte%20ansluta%20appar.");
  const id = String(f.get("authorization_id") ?? "");
  const approve = f.get("decision") === "approve";
  const supabase = await createClient();
  const { data, error } = approve
    ? await supabase.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true })
    : await supabase.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
  if (error || !data) redirect(`/oauth/consent?error=${encodeURIComponent(error?.message ?? "Förfrågan har gått ut.")}`);
  await audit(a.user, approve ? "user.mcp_grant" : "user.mcp_deny", "user", { id: a.user.id, name: a.user.email, details: { email: a.user.email, scope: a.isAdmin ? "admin" : "member" } });
  redirect(data.redirect_url);
}

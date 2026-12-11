import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/Logo";
import { getAccessOrNull } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { createClient } from "@/lib/supabase/server";
import { decideAction } from "./actions";

type SP = { authorization_id?: string; error?: string };

const Shell = ({ children }: { children: React.ReactNode }) => (
  <main className="flex min-h-screen items-center justify-center bg-ink p-4">
    <div className="w-full max-w-[440px] rounded-[28px] bg-canvas p-8"><Logo height={56} className="mb-5 -ml-1" />{children}</div>
  </main>
);
const Message = ({ title, text }: { title: string; text: string }) => (
  <Shell><h1 className="text-[22px] font-semibold text-ink">{title}</h1><p className="mt-3 text-[14px] text-gray-600">{text}</p></Shell>
);

export default async function ConsentPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  if (sp.error) return <Message title="Det gick inte" text={sp.error} />;
  const next = safeNext(`/oauth/consent?authorization_id=${sp.authorization_id ?? ""}`);
  if (!next) return <Message title="Ogiltig länk" text="Starta anslutningen igen från appen." />;

  const access = await getAccessOrNull();
  if (!access) redirect(`/login?next=${encodeURIComponent(next)}`);
  if (!access.isAdmin && !access.agentAccess) return <Message title="Inte öppnat än" text="Ert bolag har inte fått tillgång till att ansluta AI-appar. Hör av dig till oss så öppnar vi det." />;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(sp.authorization_id!);
  if (error || !data) return <Message title="Det gick inte" text={error?.message ?? "Förfrågan har gått ut. Starta igen från appen."} />;
  // Redan godkänd tidigare: Supabase svarar med adressen att gå vidare till.
  if (!("authorization_id" in data)) redirect(data.redirect_url);

  return (
    <Shell>
      <h1 className="text-[22px] font-semibold text-ink">{access.isAdmin ? `Ge ${data.client.name || "en app"} adminåtkomst?` : `Ge ${data.client.name || "en app"} åtkomst till ditt Prospex?`}</h1>
      <p className="mt-3 text-[14px] text-gray-600">
        {access.isAdmin
          ? `Appen kan göra allt du kan göra i admin, som ${access.user.email}: läsa alla bolag och användare, ändra källor, bjuda in och ta bort.`
          : `Appen kan som ${access.user.email} läsa listorna och uppgifterna för ${access.org?.name} och logga samtal, återkomster och anteckningar. Den kan inte ändra listor eller teamet. Det den hämtar skickas till AI-tjänsten bakom appen.`}
      </p>
      <p className="mt-3 text-[13px] text-gray-500">Svaret skickas till:</p>
      <p className="mt-1 break-all rounded-xl bg-white px-4 py-3 font-mono text-[12px] text-ink">{data.redirect_uri}</p>
      <p className="mt-3 text-[13px] text-amber-900">Godkänn bara om du själv startade anslutningen just nu.</p>
      <form action={decideAction} className="mt-5 flex gap-3">
        <input type="hidden" name="authorization_id" value={data.authorization_id} />
        <button name="decision" value="deny" className="flex-1 rounded-full border border-gray-300 px-5 py-3 text-[14px] font-semibold text-gray-700">Neka</button>
        <button name="decision" value="approve" className="flex-1 rounded-full bg-ink px-5 py-3 text-[14px] font-semibold text-white">Godkänn</button>
      </form>
    </Shell>
  );
}

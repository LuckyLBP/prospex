import { notFound } from "next/navigation";
import PageHeader from "@/components/admin/PageHeader";
import { Flash } from "@/components/admin/bits";
import { requireAdmin } from "@/lib/auth";
import { pool } from "@/lib/db";
import { publicwwwConfigSchema } from "@/lib/sources/schema";
import { checkFingerprint, SEARCH_REACH, type QueryResult } from "@/lib/sources/fingerprint-check";
import { applyQueryAction } from "./actions";

export default async function FingerprintPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireAdmin();
  const [{ slug }, sp] = await Promise.all([params, searchParams]);
  const { rows } = await pool.query(`select id, name, config from suppliers where slug = $1 and method = 'publicwww'`, [slug]);
  const source = rows[0] as { id: string; name: string; config: unknown } | undefined;
  const config = publicwwwConfigSchema.safeParse(source?.config);
  if (!source || !config.success) notFound();

  const report = await checkFingerprint(source.id, config.data.query);
  const reach = (r: QueryResult) =>
    r.candidates === null ? "Antalet gick inte att läsa" : `${r.candidates.toLocaleString("sv-SE")} möjliga träffar${r.candidates > SEARCH_REACH ? `, men en sökning hinner bara kontrollera ${SEARCH_REACH.toLocaleString("sv-SE")}` : ""}`;
  const card = (r: QueryResult, action?: React.ReactNode) => (
    <div key={r.text} className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-white p-5">
      <div className="min-w-0">
        <p className="break-all font-mono text-[13px] text-ink">{r.text}</p>
        <p className="mt-1.5 text-[13px] text-gray-500">Finns hos {r.carried} av {report.read} lästa företag. {reach(r)}.</p>
      </div>
      {action}
    </div>
  );

  return (
    <>
      <PageHeader title={`Sökfrågan för ${source.name}`} subtitle={`Läste ${report.read} av ${report.sampled} utvalda företags startsidor. Kontrollen kostar ingen sökning.`} back={{ href: "/admin/insamling", label: "Insamling" }} />
      <Flash ok={sp.ok} error={sp.error} />
      <h2 className="mb-3 text-[16px] font-semibold text-ink">I dag</h2>
      {card(report.current)}
      <h2 className="mb-3 mt-6 text-[16px] font-semibold text-ink">Andra spår hos företagen</h2>
      {report.proposals.length === 0 ? (
        <p className="text-[14px] text-gray-500">Inget annat spår delas av minst hälften.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {report.proposals.map((p) =>
            card(p, (
              <form action={applyQueryAction}>
                <input type="hidden" name="supplier_id" value={source.id} /><input type="hidden" name="query" value={p.text} /><input type="hidden" name="slug" value={slug} />
                <button className="rounded-full border border-gray-300 px-4 py-2 text-[13px] font-medium text-gray-700 hover:border-gray-500 hover:text-ink">Använd den här</button>
              </form>
            )),
          )}
        </div>
      )}
      <p className="mt-4 text-[13px] text-gray-500">Kontrollera att strängen hör till byrån innan du byter. Ett vanligt tema eller tillägg ger företag som inte är kunder.</p>
    </>
  );
}

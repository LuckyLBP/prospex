import PageHeader from "@/components/admin/PageHeader";
import ConfirmButton from "@/components/admin/ConfirmButton";
import DataTable, { type Column } from "@/components/admin/DataTable";
import { EmptyState, Flash, StatusPill } from "@/components/admin/bits";
import { listApiKeys, type ApiKeyRow } from "@/lib/api/keys";
import { requireAdmin } from "@/lib/auth";
import { pool } from "@/lib/db";
import { formatRelative } from "@/lib/format";
import { revokeKeyAction } from "./actions";
import CreateKeyForm from "./CreateKeyForm";

export default async function ApiKeysPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const [keys, orgs] = await Promise.all([
    listApiKeys(),
    pool.query(`select id, name from organizations where active order by name`).then((r) => r.rows as { id: string; name: string }[]),
  ]);
  const cols: Column<ApiKeyRow>[] = [
    { key: "name", header: "Namn", primary: true, cell: (k) => <span className="font-medium text-ink">{k.name}</span> },
    { key: "org", header: "Bolag", cell: (k) => <span className="text-gray-600">{k.org_name}</span> },
    { key: "prefix", header: "Börjar med", cell: (k) => <code className="text-[12px] text-gray-500">{k.key_prefix}…</code> },
    { key: "used", header: "Senast använd", cell: (k) => <span className="text-gray-500">{k.last_used_at ? formatRelative(k.last_used_at.toISOString()) : "Aldrig"}</span> },
    { key: "status", header: "Status", cell: (k) => (k.revoked_at ? <StatusPill tone="red">Återkallad</StatusPill> : <StatusPill tone="green">Aktiv</StatusPill>) },
    {
      key: "actions", header: "", align: "right",
      cell: (k) => k.revoked_at ? null : (
        <form action={revokeKeyAction}>
          <input type="hidden" name="id" value={k.id} />
          <ConfirmButton label="Återkalla" confirmLabel="Ja, återkalla" message={`Återkalla ${k.name}?`} />
        </form>
      ),
    },
  ];
  return (
    <>
      <PageHeader title="API-nycklar" subtitle="Åtkomst för andra system till alla leads. Bara plattformsadmin kan skapa och återkalla." />
      <Flash ok={sp.ok} error={sp.error} />
      <CreateKeyForm orgs={orgs} />
      <DataTable columns={cols} rows={keys} rowKey={(k) => k.id} empty={<EmptyState title="Inga nycklar än" />} />
    </>
  );
}

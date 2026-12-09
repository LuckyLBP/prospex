import PageHeader from "@/components/admin/PageHeader";
import { requireAdmin } from "@/lib/auth";
import SokordForm from "@/app/app/sokord/SokordForm";

export const metadata = { title: "Sökordshjälpen" };

export default async function AdminSokordPage() {
  await requireAdmin();
  return (
    <>
      <PageHeader title="Sökordshjälpen" subtitle="Skriv en tjänst och ett område, så får du söktexter att prova i Google" />
      <SokordForm />
    </>
  );
}

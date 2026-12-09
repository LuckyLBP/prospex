import Header from "@/components/dashboard/Header";
import { requireMember } from "@/lib/auth";
import SokordForm from "./SokordForm";

export const metadata = { title: "Sökordshjälpen" };

export default async function SokordPage() {
  await requireMember();
  return (
    <>
      <Header title="Sökordshjälpen" subtitle="Skriv en tjänst och ett område, så får du söktexter att prova i Google" />
      <SokordForm />
    </>
  );
}

"use server";

import { redirect } from "next/navigation";
import { getAccess } from "@/lib/auth";
import { suggestKeywords, type KeywordOutcome } from "@/lib/keywords/suggest";

export type SokordState = (KeywordOutcome & { service: string; area: string }) | null;

/** Används både i medlemsvyn och i adminvyn, så plattformsadmin utan bolag också får använda den. */
export async function suggestKeywordsAction(_prev: SokordState, form: FormData): Promise<SokordState> {
  const a = await getAccess();
  if (!a.isAdmin && !(a.org && a.role)) redirect("/no-access");
  const service = String(form.get("service") ?? "");
  const area = String(form.get("area") ?? "");
  return { ...(await suggestKeywords({ service, area })), service, area };
}

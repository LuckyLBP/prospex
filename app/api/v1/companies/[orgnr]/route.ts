import { getCompany } from "@/lib/api/data";
import { apiError, withKey } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ orgnr: string }> }) {
  return withKey(request, async (key) => {
    const company = await getCompany(key.orgId, (await params).orgnr);
    return company ? Response.json({ ok: true, data: company }) : apiError(404, "not-found");
  });
}

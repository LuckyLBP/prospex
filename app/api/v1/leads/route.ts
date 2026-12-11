import { listLeads } from "@/lib/api/data";
import { apiError, pageSize, UUID, withKey } from "@/lib/api/http";

export const dynamic = "force-dynamic";

// GET /api/v1/leads?source=wix&source=bokadirekt&city=Göteborg&cursor=…&limit=50
export async function GET(request: Request) {
  return withKey(request, async (key, url) => {
    const cursor = url.searchParams.get("cursor");
    if (cursor && !UUID.test(cursor)) return apiError(400, "invalid-cursor");
    const { leads, nextCursor } = await listLeads(key.orgId, {
      sources: url.searchParams.getAll("source").filter(Boolean).slice(0, 20),
      city: url.searchParams.get("city")?.trim().slice(0, 80) || null,
      cursor,
      limit: pageSize(url.searchParams.get("limit")),
    });
    return Response.json({ ok: true, data: leads, nextCursor });
  });
}

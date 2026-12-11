import { listBlocked } from "@/lib/api/data";
import { apiError, pageSize, withKey } from "@/lib/api/http";

export const dynamic = "force-dynamic";

const CURSOR = /^[0-9 :.+-]{19,35}\|[0-9a-f-]{36}$/i;

export async function GET(request: Request) {
  return withKey(request, async (key, url) => {
    const cursor = url.searchParams.get("cursor");
    const since = url.searchParams.get("since");
    if (cursor && !CURSOR.test(cursor)) return apiError(400, "invalid-cursor");
    if (since && Number.isNaN(Date.parse(since))) return apiError(400, "invalid-since");
    const { blocked, nextCursor } = await listBlocked(key.orgId, {
      since: since ? new Date(since) : null,
      cursor,
      limit: pageSize(url.searchParams.get("limit"), 200, 500),
    });
    return Response.json({ ok: true, data: blocked, nextCursor });
  });
}

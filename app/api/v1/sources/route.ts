import { listSources } from "@/lib/api/data";
import { withKey } from "@/lib/api/http";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return withKey(request, async (key) => Response.json({ ok: true, data: await listSources(key.orgId) }));
}

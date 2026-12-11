import { z } from "zod";
import { apiError, withKey } from "@/lib/api/http";
import { recordOutcome } from "@/lib/api/outcomes";
import { API_OUTCOMES } from "@/lib/api/rules";

export const dynamic = "force-dynamic";

const body = z.object({
  externalId: z.string().min(1).max(200),
  orgnr: z.string().max(20),
  outcome: z.enum(API_OUTCOMES),
  note: z.string().max(2000).optional(),
  callbackAt: z.iso.datetime({ offset: true }).optional(),
});

export async function POST(request: Request) {
  return withKey(request, async (key) => {
    const parsed = body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return apiError(400, "invalid-body");
    const { note, callbackAt, ...rest } = parsed.data;
    const result = await recordOutcome(key, { ...rest, note: note?.trim() || null, callbackAt: callbackAt ? new Date(callbackAt) : null });
    if (result === "not_found") return apiError(404, "not-found");
    return Response.json({ ok: true, duplicate: result === "duplicate" }, { status: result === "recorded" ? 201 : 200 });
  });
}

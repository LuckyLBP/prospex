import { authenticate, type ApiKey } from "./keys";

export const apiError = (status: number, error: string) => Response.json({ ok: false, error }, { status });

/** Gemensamt för /api/v1: nyckeln, svarsformen och att ett fel aldrig läcker något. */
export async function withKey(request: Request, run: (key: ApiKey, url: URL) => Promise<Response>): Promise<Response> {
  try {
    const key = await authenticate(request.headers.get("authorization"));
    if (!key) return apiError(401, "invalid-api-key");
    return await run(key, new URL(request.url));
  } catch (e) {
    console.error("API-fel", request.method, new URL(request.url).pathname, e);
    return apiError(500, "internal");
  }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function pageSize(value: string | null, fallback = 50, max = 100): number {
  const n = Math.floor(Number(value));
  return n >= 1 ? Math.min(n, max) : fallback;
}

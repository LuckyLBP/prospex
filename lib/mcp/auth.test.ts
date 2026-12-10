import { describe, expect, it, vi } from "vitest";
import { safeNext } from "../safe-next";

vi.mock("@/lib/db", () => ({ pool: {} }));
const { oauthSubject } = await import("./auth");

const issuer = "https://x.supabase.co/auth/v1";

describe("oauthSubject", () => {
  const claims = { iss: issuer, sub: "u1", client_id: "c1", exp: 5 };
  it("godtar en token som getts till en app", () => {
    expect(oauthSubject(claims, issuer)).toEqual({ userId: "u1", clientId: "c1", expiresAt: 5 });
  });
  it("nekar en vanlig inloggningssession, fel utfärdare och tomt", () => {
    expect(oauthSubject({ ...claims, client_id: undefined }, issuer)).toBeNull();
    expect(oauthSubject({ ...claims, iss: "https://annan/auth/v1" }, issuer)).toBeNull();
    expect(oauthSubject(null, issuer)).toBeNull();
  });
});

describe("safeNext", () => {
  it("släpper bara igenom samtyckessidan", () => {
    expect(safeNext("/oauth/consent?authorization_id=abc-123")).toBe("/oauth/consent?authorization_id=abc-123");
    for (const bad of ["https://ond.se", "//ond.se", "/app", "/oauth/consent?authorization_id=a&next=//ond.se", null]) expect(safeNext(bad)).toBeNull();
  });
});

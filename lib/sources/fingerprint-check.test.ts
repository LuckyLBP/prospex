import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ pool: {} }));
const { countCarrying, queryNeedle, traceCandidates } = await import("./fingerprint-check");

describe("queryNeedle", () => {
  it("tar bort citattecken och site:", () => {
    expect(queryNeedle('"files.example.se" site:se')).toBe("files.example.se");
    expect(queryNeedle('href="https://a.se"')).toBe('href="https://a.se"');
  });
});

describe("countCarrying", () => {
  it("räknar sidor med strängen, oavsett versaler", () => {
    expect(countCarrying(["<p>ABC-theme</p>", "<p>annat</p>"], "abc-theme")).toBe(1);
  });
});

describe("traceCandidates", () => {
  const page = (own: string) => `<link href="https://${own}/a.css"><script src="https://cdn.byran.se/x.js"></script><link href="/wp-content/themes/byran-tema/s.css">`;
  it("föreslår det som flera delar men aldrig företagens egna domäner", () => {
    const out = traceCandidates([page("a.se"), page("b.se")], ["a.se", "b.se"]);
    expect(out).toContain("cdn.byran.se");
    expect(out).toContain("themes/byran-tema");
    expect(out).not.toContain("a.se");
  });
});

import { describe, expect, it, vi } from "vitest";
import type { generateText } from "ai";
import { explain, suggestKeywords, type KeywordDeps, type KeywordResult } from "./suggest";

const output: KeywordResult = {
  foretag: [
    { fras: "byggfirma Borås", varfor: "Hittar byggföretag i staden" },
    { fras: " byggfirma  Borås ", varfor: "Dubblett" },
    { fras: "snickare Borås -jobb", varfor: "Utan jobbannonser" },
  ],
  kunder: [{ fras: "badrumsrenovering Borås pris", varfor: "Kunder som jämför pris" }],
  narliggande_orter: ["Ulricehamn", " Ulricehamn ", "Varberg"],
};

const fake = (out: KeywordResult = output, configured = true): KeywordDeps & { generate: ReturnType<typeof vi.fn> } => ({
  generate: vi.fn(async () => ({ output: out })) as unknown as typeof generateText & ReturnType<typeof vi.fn>,
  configured: () => configured,
});

describe("suggestKeywords", () => {
  it("sends the service and area in the prompt and tidies the answer, starting each phrase with a capital", async () => {
    const d = fake();
    const r = await suggestKeywords({ service: " Bygg ", area: "Borås" }, d);
    expect(d.generate.mock.calls[0][0].prompt).toBe("Tjänst: Bygg\nOmråde: Borås");
    expect(r).toEqual({
      ok: true,
      data: {
        foretag: [
          { fras: "Byggfirma Borås", varfor: "Hittar byggföretag i staden" },
          { fras: "Snickare Borås -jobb", varfor: "Utan jobbannonser" },
        ],
        kunder: [{ fras: "Badrumsrenovering Borås pris", varfor: "Kunder som jämför pris" }],
        narliggande_orter: ["Ulricehamn", "Varberg"],
      },
    });
  });

  it("makes no AI call when a field is empty", async () => {
    const d = fake();
    expect(await suggestKeywords({ service: "Bygg", area: "   " }, d)).toMatchObject({ ok: false });
    expect(await suggestKeywords({ service: "", area: "Borås" }, d)).toMatchObject({ ok: false });
    expect(d.generate).not.toHaveBeenCalled();
  });

  it("caps long input before it reaches the model", async () => {
    const d = fake();
    await suggestKeywords({ service: "x".repeat(500), area: "Borås" }, d);
    expect(d.generate.mock.calls[0][0].prompt).toBe(`Tjänst: ${"x".repeat(60)}\nOmråde: Borås`);
  });

  it("says so when AI is not configured, without calling it", async () => {
    const d = fake(output, false);
    expect(await suggestKeywords({ service: "Bygg", area: "Borås" }, d)).toMatchObject({ ok: false });
    expect(d.generate).not.toHaveBeenCalled();
  });

  it("returns an error instead of throwing when the model fails or answers with nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing: KeywordDeps = { generate: vi.fn(async () => { throw new Error("nere"); }) as never, configured: () => true };
    expect(await suggestKeywords({ service: "Bygg", area: "Borås" }, failing)).toMatchObject({ ok: false });
    const empty = fake({ foretag: [], kunder: [], narliggande_orter: [] });
    expect(await suggestKeywords({ service: "Bygg", area: "Borås" }, empty)).toMatchObject({ ok: false });
  });

  it("names a rejected or workspace-less API key, and keeps the generic text for anything else", () => {
    expect(explain(new Error("invalid x-api-key"))).toMatch(/ANTHROPIC_API_KEY/);
    expect(explain(new Error("This key is not scoped to a workspace"))).toMatch(/ANTHROPIC_WORKSPACE_ID/);
    expect(explain(new Error("socket hang up"))).toMatch(/Försök igen/);
  });
});

import { describe, expect, it } from "vitest";
import { enrichDomain, readCapped } from "./site";

describe("enrichDomain", () => {
  it("identifies Prospex on both the homepage and the contact page", async () => {
    const agents: (string | null)[] = [];
    const site = await enrichDomain("tak.se", {
      fetch: async (url, init) => {
        agents.push(new Headers(init?.headers).get("User-Agent"));
        const html = String(url).endsWith("/kontakt") ? "info@tak.se" : "<title>Tak AB</title>";
        return new Response(html, { headers: { "Content-Type": "text/html" } });
      },
    });
    expect(agents).toEqual(["Prospex/1.0 (+https://prospex.se)", "Prospex/1.0 (+https://prospex.se)"]);
    expect(site).toMatchObject({ companyName: "Tak AB", email: "info@tak.se", error: null });
  });

  it("still reports a challenge as a failed visit", async () => {
    const site = await enrichDomain("tak.se", {
      fetch: async () => new Response('<meta http-equiv="refresh" content="0;/challenge">', { headers: { "Content-Type": "text/html" } }),
    });
    expect(site.error).toContain("robotkontroll");
    expect(site.companyName).toBeNull();
  });

  it("does not copy another domain's details after a redirect", async () => {
    const site = await enrichDomain("tak.se", {
      fetch: async () => Object.defineProperty(
        new Response("<title>Hosting AB</title>", { headers: { "Content-Type": "text/html" } }),
        "url", { value: "https://parking.example/" },
      ),
    });
    expect(site.error).toContain("annan domän");
    expect(site.companyName).toBeNull();
  });
});

// En sida i bitar om 100 kB, med en sidfot sist.
const page = (kb: number) => {
  const chunk = new TextEncoder().encode("x".repeat(100_000));
  const footer = new TextEncoder().encode("<footer>Hemsida av Byrån</footer>");
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(c) {
      if (i < kb / 100) {
        i++;
        c.enqueue(chunk);
      } else {
        c.enqueue(footer);
        c.close();
      }
    },
  });
  return new Response(body);
};

describe("readCapped", () => {
  it("stops at 512 kB by default, so the end of a large page is lost", async () => {
    const html = await readCapped(page(700));
    expect(html!.length).toBeLessThan(700_000);
    expect(html).not.toContain("<footer>");
  });
  it("reads a large page to the end with a higher cap", async () => {
    expect(await readCapped(page(700), 2_000_000)).toContain("<footer>Hemsida av Byrån</footer>");
  });
});

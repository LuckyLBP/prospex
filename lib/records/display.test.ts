import { describe, expect, it } from "vitest";
import { companyDisplay } from "./display";

const row = { name: null, domain: "tak.se", website: "https://tak.se", source_url: null };

describe("companyDisplay", () => {
  it("shows a domain-only lead without presenting its website as evidence", () => {
    expect(companyDisplay(row)).toEqual({ name: "tak.se", href: "https://tak.se/", label: "Webbplats" });
  });

  it("prefers the company name and the original source when available", () => {
    expect(companyDisplay({ ...row, name: "Tak AB", source_url: "https://byra.se/kunder" }))
      .toEqual({ name: "Tak AB", href: "https://byra.se/kunder", label: "Källa" });
  });

  it("can identify a website-only row and ignores unsafe links", () => {
    expect(companyDisplay({ ...row, domain: null, source_url: "javascript:alert(1)" }))
      .toMatchObject({ name: "tak.se", label: "Webbplats", href: "https://tak.se/" });
    expect(companyDisplay({ ...row, domain: null, website: "javascript:alert(1)" }).href).toBeNull();
  });
});

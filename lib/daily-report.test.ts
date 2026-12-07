import { describe, expect, it } from "vitest";
import { reportHours, reportSince, sourcePath } from "./daily-report";
import { dailyReportEmail, newCount } from "./email/templates";

const MONDAY = new Date("2026-12-07T06:00:00Z");
const TUESDAY = new Date("2026-12-08T06:00:00Z");
const hoursBefore = (now: Date, since: Date) => (now.getTime() - since.getTime()) / 3600_000;

describe("report period", () => {
  it("covers a day, and the weekend on Mondays", () => {
    expect(reportHours(TUESDAY)).toBe(24);
    expect(reportHours(MONDAY)).toBe(72);
    expect(hoursBefore(TUESDAY, reportSince(TUESDAY, null))).toBe(24);
  });
  it("continues where the last report ended, but never more than a week back", () => {
    expect(reportSince(TUESDAY, MONDAY)).toEqual(MONDAY);
    expect(hoursBefore(TUESDAY, reportSince(TUESDAY, new Date("2026-10-01T06:00:00Z")))).toBe(168);
  });
});

describe("dailyReportEmail", () => {
  const m = dailyReportEmail({ name: "Sam", total: 54, sources: [{ name: "A&B <Byrå>", found: 54, url: "https://prospex.se/app/listor/ab" }, { name: "Tom", found: 0, url: "https://prospex.se/app/leverantorer/tom" }], more: 2, url: "https://prospex.se/app", settingsUrl: "https://prospex.se/app/installningar" });
  it("lists what ran and what was new, escaped, with a way to turn it off", () => {
    expect(m.subject).toBe("54 nya företag i Prospex");
    expect(m.html).toContain("A&amp;B &lt;Byrå&gt;");
    expect(m.html).toContain("/app/installningar");
    expect(m.text).toContain("Tom: inget nytt");
    expect(m.text).toContain("och 2 källor till");
    expect([newCount(0), newCount(1), newCount(2)]).toEqual(["inget nytt", "1 ny", "2 nya"]);
  });
  it("links each source to its own kind of page", () => {
    expect(sourcePath({ slug: "ab", kind: "list" })).toBe("/app/listor/ab");
    expect(sourcePath({ slug: "ab", kind: "supplier" })).toBe("/app/leverantorer/ab");
  });
});

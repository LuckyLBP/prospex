import { describe, expect, it } from "vitest";
import { websiteCity } from "./city";

const company = { name: "Tak & Plåt AB", city: "Visby", postalCode: "62145" };

describe("websiteCity", () => {
  it("uses a postal address belonging to the site's own company", () => {
    expect(websiteCity("Tak och Plåt", [company])).toBe("Visby");
  });

  it("rejects other companies, missing postcodes, ambiguous locations and menu text", () => {
    expect(websiteCity("Tak AB", [company])).toBeNull();
    expect(websiteCity("Tak & Plåt", [{ ...company, postalCode: null }])).toBeNull();
    expect(websiteCity("Tak & Plåt", [company, { ...company, city: "Växjö" }])).toBeNull();
    expect(websiteCity("Tak & Plåt", [{ ...company, city: "Visby Hem" }])).toBeNull();
  });
});

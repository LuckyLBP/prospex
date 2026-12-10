import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", () => ({ pool: {} }));
const { dryStreak, isDry } = await import("./dry");

const run = (recordsNew: number, recordsFound = 10) => ({ recordsNew, recordsFound });

describe("dryStreak", () => {
  it("räknar körningarna utan nytt sedan den senaste som gav något", () => {
    expect(dryStreak([run(0, 2), run(0), run(5), run(0)])).toEqual({ streak: 2, found: 2 });
  });
  it("räknar alla när ingen någonsin gett nytt", () => {
    expect(dryStreak([run(0), run(0), run(0)]).streak).toBe(3);
  });
  it("är noll utan körningar eller när den senaste gav nytt", () => {
    expect(dryStreak([])).toEqual({ streak: 0, found: null });
    expect(dryStreak([run(1), run(0)]).streak).toBe(0);
  });
});

describe("isDry", () => {
  it("flaggar från två körningar, men aldrig en fast lista", () => {
    expect(isDry({ streak: 1, found: 1 }, "publicwww")).toBe(false);
    expect(isDry({ streak: 2, found: 1 }, "publicwww")).toBe(true);
    expect(isDry({ streak: 9, found: 1 }, "domainlist")).toBe(false);
  });
});

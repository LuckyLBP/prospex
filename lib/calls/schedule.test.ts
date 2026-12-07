import { beforeEach, describe, expect, it, vi } from "vitest";

const query = vi.fn();
vi.mock("../db", () => ({ pool: { connect: async () => ({ query, release: () => {} }) } }));

const { KeepDateError, scheduleCallback } = await import("./schedule");

const input = { orgId: "o", user: { id: "u", email: "u@example.invalid" }, companyId: "c", callbackAt: null, hasTime: false };
const wrote = () => query.mock.calls.some(([sql]) => String(sql).startsWith("insert into contacts"));
const withOutcome = (outcome: string | null) =>
  query.mockImplementation(async (sql: string) => ({ rows: sql.startsWith("select name") ? [{ name: "AB" }] : sql.startsWith("select outcome") ? [{ outcome }] : [] }));

describe("scheduleCallback", () => {
  beforeEach(() => {
    query.mockReset();
  });

  it("refuses to remove the date from a Ring igen company", async () => {
    withOutcome("callback");
    await expect(scheduleCallback(input)).rejects.toBeInstanceOf(KeepDateError);
    expect(wrote()).toBe(false);
    expect(query).toHaveBeenCalledWith("rollback");
  });

  it("lets a new date replace it", async () => {
    withOutcome("callback");
    await scheduleCallback({ ...input, callbackAt: new Date("2027-01-01T09:00:00Z") });
    expect(wrote()).toBe(true);
  });

  it("removes the date when the company stays in a queue without it", async () => {
    for (const outcome of [null, "no_answer", "busy"]) {
      query.mockReset();
      withOutcome(outcome);
      await scheduleCallback(input);
      expect(wrote()).toBe(true);
    }
  });
});

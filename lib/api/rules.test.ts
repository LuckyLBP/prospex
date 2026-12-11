import { describe, expect, it } from "vitest";
import { callableForm, formatOrgnr, mergeContact, toCallOutcome } from "./rules";

const org = (code: string, over: Record<string, unknown> = {}) => ({ legalForm: { code, label: code }, active: true, advertisingBlocked: false, proceedings: [], ...over });

describe("callableForm", () => {
  it("lets through AB, HB and KB with a matching number", () => {
    expect(callableForm("556016-0680", org("AB"))).toBe("AB");
    expect(callableForm("969000-0006", org("HB"))).toBe("HB");
    expect(callableForm("969000-0006", org("KB"))).toBe("KB");
  });
  it("never lets a sole proprietor or an unknown form through", () => {
    expect(callableForm("811218-9876", org("AB"))).toBeNull();
    expect(callableForm("811218-****", org("AB"))).toBeNull();
    expect(callableForm("769000-0000", org("EK"))).toBeNull();
    expect(callableForm("556016-0680", null)).toBeNull();
    expect(callableForm("556016-0680", org("HB"))).toBeNull();
  });
  it("leaves out advertising blocks and companies that are winding up", () => {
    expect(callableForm("556016-0680", org("AB", { advertisingBlocked: true }))).toBeNull();
    expect(callableForm("556016-0680", org("AB", { active: false }))).toBeNull();
    expect(callableForm("556016-0680", org("AB", { deregisteredAt: "2025-01-01" }))).toBeNull();
    expect(callableForm("556016-0680", org("AB", { proceedings: [{}] }))).toBeNull();
  });
});

describe("outcomes", () => {
  const state = (outcome: Parameters<typeof mergeContact>[1] | null) => ({ outcome, nextCallbackAt: null, meetingAt: null });
  it("maps the agent's words onto Prospex", () => {
    expect(toCallOutcome("opted_out")).toMatchObject({ outcome: "skip_number", archive: true });
    expect(toCallOutcome("voicemail").outcome).toBe("no_answer");
    expect(toCallOutcome("offer_sent")).toMatchObject({ outcome: "callback", archive: false });
  });
  it("never undoes an opt-out, a customer or what a seller learned", () => {
    expect(mergeContact(state("skip_number"), "customer", null).outcome).toBe("skip_number");
    expect(mergeContact(state("customer"), "not_interested", null).outcome).toBe("customer");
    expect(mergeContact(state("customer"), "skip_number", null).outcome).toBe("skip_number");
    expect(mergeContact(state("meeting_booked"), "no_answer", null).outcome).toBe("meeting_booked");
    expect(mergeContact(state("no_answer"), "not_interested", null).outcome).toBe("not_interested");
    expect(mergeContact(null, "busy", null).outcome).toBe("busy");
  });
  it("formats org numbers the way the catalogue stores them", () => {
    expect(formatOrgnr("5560160680")).toBe("556016-0680");
    expect(formatOrgnr("556016-068")).toBeNull();
  });
});

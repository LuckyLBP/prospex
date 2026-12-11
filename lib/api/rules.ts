// Reglerna för API:et. Rent: ingen databas.
import type { CallOutcome } from "../calls/outcomes";

export const CALLABLE_FORMS = ["AB", "HB", "KB"] as const;
export type CompanyType = (typeof CALLABLE_FORMS)[number];

/**
 * Bolagsformen om företaget får lämnas ut, annars null. Både registrets form och numret måste stämma: en tredje siffra under 2
 * är ett personnummer, alltså en enskild firma, som aldrig lämnas ut.
 */
export function callableForm(orgnr: string | null, organisation: Record<string, unknown> | null): CompanyType | null {
  const digits = orgnr?.replace(/\D/g, "") ?? "";
  if (!organisation || digits.length !== 10 || Number(digits[2]) < 2) return null;
  const code = (organisation.legalForm as { code?: string } | null)?.code as CompanyType | undefined;
  if (!code || !CALLABLE_FORMS.includes(code)) return null;
  if (digits[0] !== (code === "AB" ? "5" : "9")) return null;
  if (organisation.advertisingBlocked === true || organisation.active === false || organisation.deregisteredAt) return null;
  if (Array.isArray(organisation.proceedings) && organisation.proceedings.length > 0) return null;
  return code;
}

/** "5560160680" eller "556016-0680" till formen katalogen sparar. */
export function formatOrgnr(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digits) ? `${digits.slice(0, 6)}-${digits.slice(6)}` : null;
}

export const API_OUTCOMES = [
  "no_answer", "busy", "voicemail", "wrong_number", "callback", "not_interested", "opted_out", "offer_sent", "signed",
] as const;
export type ApiOutcome = (typeof API_OUTCOMES)[number];

/** Utfallet i Prospex. En skickad offert blir "Ring igen" utan datum: då ringer ingen annan in sig mitt i affären. */
export function toCallOutcome(outcome: ApiOutcome): { outcome: CallOutcome; archive: boolean; note: string | null } {
  switch (outcome) {
    case "voicemail": return { outcome: "no_answer", archive: false, note: "Röstbrevlåda" };
    case "wrong_number": return { outcome: "wrong_number", archive: true, note: null };
    case "not_interested": return { outcome: "not_interested", archive: true, note: null };
    case "opted_out": return { outcome: "skip_number", archive: true, note: "Vill inte bli uppringd" };
    case "offer_sent": return { outcome: "callback", archive: false, note: "Offert skickad" };
    case "signed": return { outcome: "customer", archive: true, note: "Offert signerad" };
    default: return { outcome, archive: false, note: null };
  }
}

export type ContactState = { outcome: CallOutcome | null; nextCallbackAt: Date | null; meetingAt: Date | null };

const WEAK = new Set<CallOutcome>(["no_answer", "busy"]);

/**
 * Vad bolagets kontakt ska visa efter ett rapporterat samtal. En spärr ligger alltid kvar, en kund kan bara spärras, och ett
 * obesvarat samtal skriver aldrig över vad en säljare redan vet.
 */
export function mergeContact(current: ContactState | null, next: CallOutcome, callbackAt: Date | null): ContactState {
  const keep = current?.outcome;
  if (current && keep === "skip_number") return current;
  if (current && (keep === "customer" || keep === "existing_customer") && next !== "skip_number") return current;
  if (current && keep && !WEAK.has(keep) && WEAK.has(next)) return current;
  if (WEAK.has(next)) return { outcome: next, nextCallbackAt: current?.nextCallbackAt ?? null, meetingAt: current?.meetingAt ?? null };
  return { outcome: next, nextCallbackAt: next === "callback" ? callbackAt : null, meetingAt: current?.meetingAt ?? null };
}

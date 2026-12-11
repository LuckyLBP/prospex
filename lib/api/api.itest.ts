import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../db";
import { getCompany, listBlocked, listLeads } from "./data";
import { authenticate, createApiKey, revokeApiKey, type ApiKey } from "./keys";
import { recordOutcome } from "./outcomes";

const ORG = "cccccccc-0000-0000-0000-000000000034";
const SLUG = "zz-api-itest";
// Påhittade nummer i en opublicerad källa som bara testbolaget får se.
const companies = [
  { key: "zz-api-ab.se", orgnr: "559900-0001", phone: "+46700000001", form: "AB", blocked: false },
  { key: "zz-api-reklam.se", orgnr: "559900-0019", phone: "+46700000002", form: "AB", blocked: true },
  { key: "zz-api-ek.se", orgnr: "769600-0002", phone: "+46700000003", form: "EK", blocked: false },
];
let key: ApiKey;
let secret: string;

async function clean() {
  await pool.query(`delete from organizations where id = $1`, [ORG]);
  await pool.query(`delete from suppliers where slug = $1`, [SLUG]);
  await pool.query(`delete from companies where dedupe_key = any($1)`, [companies.map((c) => c.key)]);
}

beforeAll(async () => {
  await clean();
  await pool.query(`insert into organizations (id, name, slug) values ($1, 'IT API', 'it-api')`, [ORG]);
  const source = (await pool.query(`insert into suppliers (id, slug, name, kind, published, method) values (gen_random_uuid(), $1, 'API-testkälla', 'supplier', false, 'agency') returning id`, [SLUG])).rows[0].id;
  const user = (await pool.query(`select user_id from profiles limit 1`)).rows[0].user_id;
  await pool.query(`insert into list_requests (domain, supplier_id, org_id, requested_by) values ($1,$2,$3,$4)`, ["zz-api-itest.se", source, ORG, user]);
  for (const c of companies) {
    const registry = { version: 1, organisation: { legalForm: { code: c.form, label: c.form }, advertisingBlocked: c.blocked, active: true, proceedings: [] } };
    const id = (await pool.query(`insert into companies (dedupe_key, name, orgnr, phone, registry) values ($1,$1,$2,$3,$4) returning id`, [c.key, c.orgnr, c.phone, JSON.stringify(registry)])).rows[0].id;
    await pool.query(`insert into company_signals (company_id, supplier_id) values ($1,$2)`, [id, source]);
  }
  const created = await createApiKey(ORG, "Ringello-test");
  secret = created.key;
  key = (await authenticate(`Bearer ${secret}`))!;
});

afterAll(async () => {
  await clean();
  await pool.end();
});

const leads = async () => (await listLeads(ORG, { sources: [SLUG], city: null, cursor: null, limit: 10 })).leads;

describe("API", () => {
  it("authenticates its own key only", async () => {
    expect(key.orgId).toBe(ORG);
    expect(await authenticate(`Bearer ${secret.slice(0, -1)}x`)).toBeNull();
    expect(await authenticate(null)).toBeNull();
  });

  it("hands out only companies it may call", async () => {
    expect((await leads()).map((l) => l.orgnr)).toEqual(["559900-0001"]);
    expect(await getCompany(ORG, "5599000001")).toMatchObject({ companyType: "AB", profile: null });
    expect(await getCompany(ORG, "5599000019")).toBeNull();
  });

  it("records an outcome once, and stops handing the company out", async () => {
    const input = { externalId: "call-1", orgnr: "559900-0001", outcome: "opted_out" as const, note: null, callbackAt: null };
    expect(await recordOutcome(key, input)).toBe("recorded");
    expect(await recordOutcome(key, input)).toBe("duplicate");
    expect(await recordOutcome(key, { ...input, externalId: "call-2", outcome: "no_answer" })).toBe("recorded");
    expect(await leads()).toEqual([]);
    const { blocked } = await listBlocked(ORG, { since: null, cursor: null, limit: 10 });
    expect(blocked).toMatchObject([{ orgnr: "559900-0001", reason: "skip_number", scope: "company" }]);
  });

  it("stops working once revoked", async () => {
    await revokeApiKey(key.id);
    expect(await authenticate(`Bearer ${secret}`)).toBeNull();
  });
});

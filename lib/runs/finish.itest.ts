import { afterAll, expect, it } from "vitest";
import { pool } from "../db";
import { finishCollect } from "./store";

afterAll(() => pool.end());

it("retries at most 25 rediscovered, unnamed, stale failures once per collection", async () => {
  const client = await pool.connect();
  try {
    await client.query("begin");
    // All tables shadow the public schema only in this test's transaction.
    await client.query(`
      create temporary table suppliers (id int, enrich_sites boolean) on commit drop;
      create temporary table scrape_runs (id text, supplier_id int, stage text, status text, cursor text) on commit drop;
      create temporary table company_signals (supplier_id int, company_id int, source_run_id text) on commit drop;
      create temporary table companies (id int, name text, domain text, enriched_at timestamptz, enrich_error text) on commit drop;
      insert into suppliers values (1, true), (2, false);
      insert into scrape_runs values ('current', 1, 'collect', 'running', 'cursor'), ('disabled', 2, 'collect', 'running', null);
      insert into companies select i, case when i=1 then 'Known' end, i || '.se',
        now() - case when i=2 then interval '1 day' else interval '40 days' end,
        case when i<>3 then 'failed' end from generate_series(1,35) i;
      insert into company_signals select case when id=5 then 2 else 1 end, id,
        case when id=4 then 'old' when id=5 then 'disabled' else 'current' end from companies;
    `);
    await finishCollect("current", client);
    await finishCollect("current", client);
    await finishCollect("disabled", client);
    const queued = await client.query("select id from pg_temp.companies where enriched_at is null order by id");
    expect(queued.rows.map(r => r.id)).toEqual(Array.from({ length: 25 }, (_, i) => i + 6));
    const stage = await client.query("select stage, cursor from pg_temp.scrape_runs where id='current'");
    expect(stage.rows[0]).toEqual({ stage: "enrich", cursor: null });
  } finally {
    await client.query("rollback");
    client.release();
  }
});

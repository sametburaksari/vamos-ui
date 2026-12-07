import { PGlite } from "@electric-sql/pglite";
import { afterAll, describe, expect, it } from "vitest";
import { describeDataStore } from "./testing";
import { fromPgPool, postgresStore } from "./postgres";

// One real Postgres (WASM) for the file; every store gets its own table.
let pg: PGlite | undefined;
const db = () => (pg ??= new PGlite());
let n = 0;
afterAll(async () => {
  await pg?.close();
});

describeDataStore("postgres (pglite)", () => postgresStore(fromPgPool(db() as never), { table: `t${++n}` }));

describe("postgresStore", () => {
  it("keys collate as bytes even when the database default collation differs", async () => {
    const s = postgresStore((sql, params) => db().query(sql, params), { table: "coll" });
    await s.put("c", "a", 1);
    expect((await db().query<{ c: string }>(`SELECT collation_name AS c FROM information_schema.columns WHERE table_name = 'coll' AND column_name = 'key'`)).rows[0]?.c).toBe("C");
  });

  it("accepts query functions that return a bare row array (Neon, postgres.js)", async () => {
    const s = postgresStore(async (sql, params) => (await db().query(sql, params)).rows as Record<string, unknown>[], { table: "bare" });
    await s.put("c", "k", { ok: 1 });
    expect((await s.get("c", "k"))?.value).toEqual({ ok: 1 });
    expect((await s.list("c")).items).toHaveLength(1);
  });

  it("calls the close hook", async () => {
    let closed = false;
    const s = postgresStore(async () => [], { close: async () => void (closed = true) });
    await s.close?.();
    expect(closed).toBe(true);
  });
});

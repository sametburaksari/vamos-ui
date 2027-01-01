/**
 * Cloudflare D1 DataStore. D1 is SQLite, so the table, ordering (BINARY = UTF-8 bytes) and the
 * single-statement compare-and-set are the same as the SQLite adapter. The table is created on
 * first use (or run the statement below as a migration).
 *
 *   // wrangler.toml:  [[d1_databases]]  binding = "DB"  database_name = "site"  database_id = "…"
 *   import { d1Store } from "@vamos-ui/react/data";
 *   export default {
 *     async fetch(req: Request, env: { DB: D1Database }) {
 *       const store = d1Store(env.DB);
 *       …
 *     },
 *   };
 *
 *   -- migration (optional):
 *   CREATE TABLE IF NOT EXISTS vamos_data (collection TEXT NOT NULL, key TEXT NOT NULL,
 *     value TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL,
 *     PRIMARY KEY (collection, key));
 *
 * Uses only `prepare(sql).bind(...).all()` and `prepare(sql).run()`.
 */
import type { DataStore } from "./types";
import { sqlStore, type SqlRow, type SqlStoreOptions } from "./sql";

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  all(): Promise<{ results?: unknown[] }>;
  run(): Promise<unknown>;
}

/** The part of the Workers `D1Database` binding this adapter uses. */
export interface D1DatabaseLike {
  prepare(sql: string): D1PreparedStatementLike;
}

export function d1Store(db: D1DatabaseLike, opts: SqlStoreOptions = {}): DataStore {
  return sqlStore(
    "d1",
    "sqlite",
    {
      async query(sql, params) {
        const res = await db.prepare(sql).bind(...params).all();
        return (res.results ?? []) as SqlRow[];
      },
      async exec(sql) {
        await db.prepare(sql).run();
      },
    },
    opts,
  );
}

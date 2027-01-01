/**
 * Postgres DataStore (Vercel/Neon, Supabase, any Postgres). Takes a query function
 * `(sql, params) => Promise<{ rows } | rows[]>` with `$1…` placeholders, so every client fits:
 *
 *   // node-postgres (pg)
 *   import { Pool } from "pg";
 *   import { postgresStore, fromPgPool } from "@vamos-ui/react/data";
 *   const pool = new Pool({ connectionString: process.env.DATABASE_URL });
 *   export const store = postgresStore(fromPgPool(pool));
 *
 *   // Neon serverless (HTTP, works on the edge)
 *   import { neon } from "@neondatabase/serverless";
 *   const sql = neon(process.env.DATABASE_URL!);
 *   export const store = postgresStore((text, params) => sql.query(text, params));
 *
 *   // postgres.js
 *   import postgres from "postgres";
 *   const sql = postgres(process.env.DATABASE_URL!);
 *   export const store = postgresStore((text, params) => sql.unsafe(text, params as never[]));
 *
 * The table is created on first use. `collection` and `key` use `COLLATE "C"` so keys sort in
 * byte order like every other adapter (the database's default collation would not). Each
 * compare-and-set is one statement (`UPDATE … WHERE version = $n`, `INSERT … ON CONFLICT DO
 * NOTHING`), which Postgres keeps correct under concurrent transactions at READ COMMITTED.
 *
 * Migrating an existing table by hand:
 *   CREATE TABLE IF NOT EXISTS vamos_data (collection TEXT COLLATE "C" NOT NULL,
 *     key TEXT COLLATE "C" NOT NULL, value TEXT NOT NULL, version INTEGER NOT NULL,
 *     updated_at TEXT NOT NULL, PRIMARY KEY (collection, key));
 */
import type { DataStore } from "./types";
import { sqlStore, toDollarParams, type SqlRow, type SqlStoreOptions } from "./sql";

export type PostgresQuery = (sql: string, params: unknown[]) => Promise<{ rows: SqlRow[] } | SqlRow[]>;

export interface PostgresStoreOptions extends SqlStoreOptions {
  /** Called by `store.close()` (e.g. `() => pool.end()`). */
  close?: () => Promise<void>;
}

export function postgresStore(query: PostgresQuery, opts: PostgresStoreOptions = {}): DataStore {
  const run = async (sql: string, params: unknown[]) => {
    const res = await query(toDollarParams(sql), params);
    return Array.isArray(res) ? res : res.rows;
  };
  return sqlStore(
    "postgres",
    "postgres",
    {
      query: run,
      async exec(sql) {
        await run(sql, []);
      },
    },
    opts,
  );
}

/** The part of a `pg` `Pool` (or `Client`) this helper uses. */
export interface PgPoolLike {
  query(text: string, values?: unknown[]): Promise<{ rows: SqlRow[] }>;
}

/** Query function for `postgresStore` from a node-postgres `Pool` or `Client`. */
export function fromPgPool(pool: PgPoolLike): PostgresQuery {
  return (sql, params) => pool.query(sql, params);
}

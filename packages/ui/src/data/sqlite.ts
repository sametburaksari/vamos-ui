/**
 * SQLite DataStore — Node-only (`@vamos-ui/react/data/sqlite`). For a VPS, a single server or
 * local development with a file that survives restarts.
 *
 * Works with Node's built-in `node:sqlite` (Node 22.5+) and with better-sqlite3 (or any object
 * with the same synchronous `prepare(sql).all(...params)` / `exec(sql)` shape). The table is
 * created on first use.
 *
 *   import { DatabaseSync } from "node:sqlite";
 *   import { sqliteStore } from "@vamos-ui/react/data/sqlite";
 *
 *   const db = new DatabaseSync("./data/site.db");
 *   db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;"); // several processes
 *   export const store = sqliteStore(db);
 *
 *   // better-sqlite3:
 *   import Database from "better-sqlite3";
 *   export const store = sqliteStore(new Database("./data/site.db"));
 *
 * Keys sort in byte order: SQLite's default BINARY collation compares the UTF-8 bytes. Every
 * compare-and-set is a single statement, so several processes can share one database file.
 * `close()` does not close the database you passed in (pass `{ closeDb: true }` for that).
 */
import type { DataStore } from "./types";
import { sqlStore, type SqlRow, type SqlStoreOptions } from "./sql";

/** The part of `node:sqlite` `DatabaseSync` / better-sqlite3 `Database` this adapter uses. */
export interface SqliteDatabaseLike {
  prepare(sql: string): { all(...params: never[]): unknown[] };
  exec(sql: string): unknown;
  close?(): unknown;
}

export interface SqliteStoreOptions extends SqlStoreOptions {
  /** Close the database handle on `store.close()`. Default false. */
  closeDb?: boolean;
}

export function sqliteStore(db: SqliteDatabaseLike, opts: SqliteStoreOptions = {}): DataStore {
  const cache = new Map<string, { all(...params: never[]): unknown[] }>();
  const stmt = (sql: string) => {
    let s = cache.get(sql);
    if (!s) cache.set(sql, (s = db.prepare(sql)));
    return s;
  };
  return sqlStore(
    "sqlite",
    "sqlite",
    {
      async query(sql, params) {
        return stmt(sql).all(...(params as never[])) as SqlRow[];
      },
      async exec(sql) {
        db.exec(sql);
      },
    },
    {
      ...opts,
      close: async () => {
        cache.clear();
        if (opts.closeDb) db.close?.();
      },
    },
  );
}

// SQL core shared by the SQLite, D1 and Postgres adapters (internal). One table:
//
//   collection TEXT, key TEXT  -- primary key (collection, key), binary / "C" collation
//   value      TEXT            -- JSON text
//   version    INTEGER         -- 1 after the first write, +1 per write
//   updated_at TEXT            -- ISO time of the last write
//
// Compare-and-set is a single statement each time (UPDATE ... WHERE version = ?, INSERT ... ON
// CONFLICT DO NOTHING, or an upsert), so it stays correct with several processes on one database.
// Prefixes are range scans (key >= prefix AND key < successor), never LIKE.
import { assertCollection, assertKey, clampLimit, DataConflictError, encodeCursor, type DataRecord, type DataStore, type ListOptions, type ListResult, type PutOptions } from "./types";
import { assertIfVersion, keyRange, toJson } from "./internal";

export type SqlRow = Record<string, unknown>;

export interface SqlRunner {
  /** Runs a statement with `?` placeholders and returns its rows (RETURNING rows for writes). */
  query(sql: string, params: unknown[]): Promise<SqlRow[]>;
  /** Runs a DDL statement. */
  exec(sql: string): Promise<void>;
}

export interface SqlStoreOptions {
  /** Table name (letters, digits, `_`). Default `vamos_data`. */
  table?: string;
  /** Clock, for tests. */
  now?: () => Date;
}

const TABLE_RE = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

export function sqlStore(kind: string, dialect: "sqlite" | "postgres", runner: SqlRunner, opts: SqlStoreOptions & { close?: () => Promise<void> } = {}): DataStore {
  const t = opts.table ?? "vamos_data";
  if (!TABLE_RE.test(t)) throw new TypeError(`data: invalid table name "${t}"`);
  const now = opts.now ?? (() => new Date());
  // Postgres compares with the column collation, so "C" gives byte order; SQLite's default
  // BINARY collation compares the UTF-8 bytes (memcmp).
  const keyType = dialect === "postgres" ? `TEXT COLLATE "C"` : "TEXT";
  const ddl = `CREATE TABLE IF NOT EXISTS ${t} (collection ${keyType} NOT NULL, key ${keyType} NOT NULL, value TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (collection, key))`;

  let ready: Promise<void> | undefined;
  const ensure = () =>
    (ready ??= runner.exec(ddl).catch(async (e) => {
      // Two processes creating the table at once can race on Postgres; retry once before failing.
      try {
        await runner.exec(ddl);
      } catch {
        ready = undefined;
        throw e;
      }
    }));
  const q = async (sql: string, params: unknown[]) => {
    await ensure();
    return runner.query(sql, params);
  };
  const currentVersion = async (collection: string, key: string) => {
    const rows = await q(`SELECT version FROM ${t} WHERE collection = ? AND key = ?`, [collection, key]);
    return rows[0] ? Number(rows[0].version) : 0;
  };
  const toRecord = <T>(row: SqlRow): DataRecord<T> => ({
    key: String(row.key),
    value: JSON.parse(String(row.value)) as T,
    version: Number(row.version),
    updatedAt: String(row.updated_at),
  });

  return {
    kind,
    atomic: true,
    async get<T>(collection: string, key: string): Promise<DataRecord<T> | null> {
      assertCollection(collection);
      assertKey(key);
      const rows = await q(`SELECT key, value, version, updated_at FROM ${t} WHERE collection = ? AND key = ?`, [collection, key]);
      return rows[0] ? toRecord<T>(rows[0]) : null;
    },
    async put<T>(collection: string, key: string, value: T, o?: PutOptions): Promise<DataRecord<T>> {
      assertCollection(collection);
      assertKey(key);
      assertIfVersion(o?.ifVersion);
      const json = toJson(value);
      const at = now().toISOString();
      let rows: SqlRow[];
      if (o?.ifVersion === undefined) {
        rows = await q(
          `INSERT INTO ${t} (collection, key, value, version, updated_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT (collection, key) DO UPDATE SET value = excluded.value, version = ${t}.version + 1, updated_at = excluded.updated_at RETURNING version`,
          [collection, key, json, at],
        );
      } else if (o.ifVersion === 0) {
        rows = await q(`INSERT INTO ${t} (collection, key, value, version, updated_at) VALUES (?, ?, ?, 1, ?) ON CONFLICT (collection, key) DO NOTHING RETURNING version`, [collection, key, json, at]);
      } else {
        rows = await q(`UPDATE ${t} SET value = ?, version = version + 1, updated_at = ? WHERE collection = ? AND key = ? AND version = ? RETURNING version`, [json, at, collection, key, o.ifVersion]);
      }
      if (!rows[0]) throw new DataConflictError(collection, key, o!.ifVersion!, await currentVersion(collection, key));
      return { key, value: JSON.parse(json) as T, version: Number(rows[0].version), updatedAt: at };
    },
    async delete(collection: string, key: string, o?: PutOptions): Promise<boolean> {
      assertCollection(collection);
      assertKey(key);
      assertIfVersion(o?.ifVersion);
      if (o?.ifVersion === 0) {
        // "Must not exist": nothing to delete either way; conflict when it does exist.
        const cur = await currentVersion(collection, key);
        if (cur !== 0) throw new DataConflictError(collection, key, 0, cur);
        return false;
      }
      const cas = o?.ifVersion !== undefined;
      const rows = await q(`DELETE FROM ${t} WHERE collection = ? AND key = ?${cas ? " AND version = ?" : ""} RETURNING version`, cas ? [collection, key, o!.ifVersion] : [collection, key]);
      if (rows[0]) return true;
      if (cas) throw new DataConflictError(collection, key, o!.ifVersion!, await currentVersion(collection, key));
      return false;
    },
    async list<T>(collection: string, o: ListOptions = {}): Promise<ListResult<T>> {
      assertCollection(collection);
      const limit = clampLimit(o.limit);
      const r = keyRange(o);
      let sql = `SELECT key, value, version, updated_at FROM ${t} WHERE collection = ?`;
      const params: unknown[] = [collection];
      if (r.lower) {
        sql += r.lower.inclusive ? " AND key >= ?" : " AND key > ?";
        params.push(r.lower.key);
      }
      if (r.upper !== undefined) {
        sql += " AND key < ?";
        params.push(r.upper);
      }
      sql += ` ORDER BY key ${o.reverse ? "DESC" : "ASC"} LIMIT ?`;
      params.push(limit + 1);
      const rows = await q(sql, params);
      const items = rows.slice(0, limit).map((row) => toRecord<T>(row));
      return { items, cursor: rows.length > limit ? encodeCursor(items[items.length - 1]!.key) : undefined };
    },
    close: opts.close,
  };
}

/** Rewrites `?` placeholders to `$1, $2, …` (our statements never contain a literal `?`). */
export function toDollarParams(sql: string): string {
  let i = 0;
  return sql.replace(/\?/g, () => `$${++i}`);
}

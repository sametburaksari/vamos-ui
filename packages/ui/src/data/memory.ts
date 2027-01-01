import { assertCollection, assertKey, clampLimit, DataConflictError, decodeCursor, encodeCursor, type DataRecord, type DataStore, type ListOptions, type ListResult, type PutOptions } from "./types";

/**
 * In-process store: tests, `next dev`, demos. Not shared between server instances and lost on
 * restart. Values are deep-copied in and out (JSON), like every other adapter.
 */
export function memoryStore(opts: { now?: () => Date } = {}): DataStore {
  const now = opts.now ?? (() => new Date());
  const cols = new Map<string, Map<string, { json: string; version: number; updatedAt: string }>>();
  const col = (name: string) => {
    let m = cols.get(name);
    if (!m) cols.set(name, (m = new Map()));
    return m;
  };
  const check = (collection: string, key: string, current: number, o?: PutOptions) => {
    if (o?.ifVersion !== undefined && o.ifVersion !== current) throw new DataConflictError(collection, key, o.ifVersion, current);
  };
  return {
    kind: "memory",
    atomic: true,
    async get<T>(collection: string, key: string): Promise<DataRecord<T> | null> {
      assertCollection(collection);
      assertKey(key);
      const e = col(collection).get(key);
      return e ? { key, value: JSON.parse(e.json) as T, version: e.version, updatedAt: e.updatedAt } : null;
    },
    async put<T>(collection: string, key: string, value: T, o?: PutOptions): Promise<DataRecord<T>> {
      assertCollection(collection);
      assertKey(key);
      const m = col(collection);
      const cur = m.get(key);
      check(collection, key, cur?.version ?? 0, o);
      const json = JSON.stringify(value);
      if (json === undefined) throw new TypeError("data: value must be JSON-serializable");
      const rec = { json, version: (cur?.version ?? 0) + 1, updatedAt: now().toISOString() };
      m.set(key, rec);
      return { key, value: JSON.parse(json) as T, version: rec.version, updatedAt: rec.updatedAt };
    },
    async delete(collection: string, key: string, o?: PutOptions): Promise<boolean> {
      assertCollection(collection);
      assertKey(key);
      const m = col(collection);
      const cur = m.get(key);
      check(collection, key, cur?.version ?? 0, o);
      return m.delete(key);
    },
    async list<T>(collection: string, o: ListOptions = {}): Promise<ListResult<T>> {
      assertCollection(collection);
      const limit = clampLimit(o.limit);
      const after = o.cursor ? decodeCursor(o.cursor) : undefined;
      let keys = [...col(collection).keys()].filter((k) => (!o.prefix || k.startsWith(o.prefix)) && (o.start === undefined || byteCompare(k, o.start) >= 0) && (o.end === undefined || byteCompare(k, o.end) < 0));
      keys.sort(byteCompare);
      if (o.reverse) keys.reverse();
      if (after !== undefined) keys = keys.filter((k) => (o.reverse ? byteCompare(k, after) < 0 : byteCompare(k, after) > 0));
      const page = keys.slice(0, limit);
      const m = col(collection);
      const items = page.map((key) => {
        const e = m.get(key)!;
        return { key, value: JSON.parse(e.json) as T, version: e.version, updatedAt: e.updatedAt };
      });
      return { items, cursor: keys.length > limit ? encodeCursor(page[page.length - 1]!) : undefined };
    },
  };
}

/** Byte-order (UTF-8 code unit) comparison every adapter must match: SQL `COLLATE BINARY` / `C`. */
export function byteCompare(a: string, b: string): number {
  if (a === b) return 0;
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  const n = Math.min(ea.length, eb.length);
  for (let i = 0; i < n; i++) if (ea[i] !== eb[i]) return ea[i]! - eb[i]!;
  return ea.length - eb.length;
}

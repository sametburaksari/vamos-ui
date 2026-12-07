import { DataConflictError, isConflict, type DataRecord, type DataStore, type ListOptions } from "./types";

export interface UpdateOptions {
  /** Attempts before giving up on repeated conflicts. Default 8. */
  retries?: number;
}

/**
 * Read-modify-write with compare-and-set, retried on conflict. `fn` receives the current value
 * (null when missing) and returns the next value, or `undefined` to leave the record unchanged
 * (the current record is returned). Keep `fn` pure: it can run more than once.
 */
export async function updateRecord<T>(
  store: DataStore,
  collection: string,
  key: string,
  fn: (current: T | null, record: DataRecord<T> | null) => T | undefined,
  opts: UpdateOptions = {},
): Promise<DataRecord<T> | null> {
  const retries = opts.retries ?? 8;
  let last: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const rec = await store.get<T>(collection, key);
    const next = fn(rec ? rec.value : null, rec);
    if (next === undefined) return rec;
    try {
      return await store.put<T>(collection, key, next, { ifVersion: rec ? rec.version : 0 });
    } catch (e) {
      if (!isConflict(e)) throw e;
      last = e;
      // Small jittered backoff so competing writers spread out.
      await new Promise((r) => setTimeout(r, Math.random() * Math.min(50, 2 ** attempt)));
    }
  }
  throw last instanceof DataConflictError ? last : new Error("data: update gave up after repeated conflicts");
}

/** Every record of a collection (or prefix), following cursors. For small collections and admin exports. */
export async function listAll<T>(store: DataStore, collection: string, opts: Omit<ListOptions, "cursor" | "limit"> = {}): Promise<DataRecord<T>[]> {
  const out: DataRecord<T>[] = [];
  let cursor: string | undefined;
  do {
    const page = await store.list<T>(collection, { ...opts, limit: 1000, cursor });
    out.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return out;
}

/** Wraps a store so every collection name gets a prefix (several sites in one database). */
export function namespaced(store: DataStore, prefix: string): DataStore {
  const c = (name: string) => `${prefix}${name}`;
  return {
    kind: store.kind,
    atomic: store.atomic,
    get: (col, key) => store.get(c(col), key),
    put: (col, key, value, opts) => store.put(c(col), key, value, opts),
    delete: (col, key, opts) => store.delete(c(col), key, opts),
    list: (col, opts) => store.list(c(col), opts),
    close: store.close ? () => store.close!() : undefined,
  };
}

/** Sortable, unique id: time prefix (base36 ms) + random tail. `newId("ord")` → "ord_lq2x8k1a_9f3k2m". */
export function newId(prefix?: string): string {
  const time = Date.now().toString(36).padStart(9, "0");
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  const tail = Array.from(bytes, (b) => (b % 36).toString(36)).join("");
  return prefix ? `${prefix}_${time}_${tail}` : `${time}_${tail}`;
}

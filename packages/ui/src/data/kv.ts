/**
 * Cloudflare Workers KV DataStore — NOT atomic (`atomic: false`).
 *
 *   // wrangler.toml:  [[kv_namespaces]]  binding = "KV"  id = "…"
 *   import { kvStore } from "@vamos-ui/react/data";
 *   const store = kvStore(env.KV);
 *
 * Limits, by design of Workers KV:
 * - `ifVersion` is checked best effort (read, compare, write): two writers at the same moment can
 *   both win, and KV is eventually consistent across locations (up to ~60 s). Use it for content
 *   (pages, media metadata, settings) — never for stock, orders or payment idempotency; use D1,
 *   Postgres, SQLite or Upstash for those.
 * - `list` scans the KV key list for the collection (and prefix): forward pages stop early, but
 *   `reverse`, `start` and deep cursors walk from the beginning, and values are fetched one `get`
 *   per item. Fine for hundreds of records, slow for many thousands.
 * - KV keys are at most 512 bytes: `<prefix><collection>:<key>` must fit.
 *
 * Each KV entry holds `"<version>|<updatedAt>|<json>"` under `<prefix><collection>:<key>`.
 */
import { assertCollection, assertKey, clampLimit, DataConflictError, encodeCursor, type DataRecord, type DataStore, type ListOptions, type ListResult, type PutOptions } from "./types";
import { byteCompare } from "./memory";
import { assertIfVersion, inRange, keyRange, packRecord, toJson, unpackRecord } from "./internal";

/** The part of the Workers `KVNamespace` binding this adapter uses. */
export interface KVNamespaceLike {
  get(key: string, type: "text"): Promise<string | null>;
  put(key: string, value: string): Promise<unknown>;
  delete(key: string): Promise<unknown>;
  list(opts: { prefix?: string; cursor?: string; limit?: number }): Promise<{ keys: { name: string }[]; list_complete: boolean; cursor?: string }>;
}

export interface KvStoreOptions {
  /** Prefix for every KV key. Default `vamos:`. */
  prefix?: string;
  now?: () => Date;
}

export function kvStore(kv: KVNamespaceLike, opts: KvStoreOptions = {}): DataStore {
  const prefix = opts.prefix ?? "vamos:";
  const now = opts.now ?? (() => new Date());
  const base = (collection: string) => `${prefix}${collection}:`;
  const read = async <T>(collection: string, key: string): Promise<DataRecord<T> | null> => {
    const packed = await kv.get(base(collection) + key, "text");
    if (packed == null) return null;
    const r = unpackRecord(packed);
    return { key, value: JSON.parse(r.json) as T, version: r.version, updatedAt: r.updatedAt };
  };
  const check = (collection: string, key: string, current: number, o?: PutOptions) => {
    if (o?.ifVersion !== undefined && o.ifVersion !== current) throw new DataConflictError(collection, key, o.ifVersion, current);
  };

  return {
    kind: "kv",
    atomic: false,
    async get<T>(collection: string, key: string) {
      assertCollection(collection);
      assertKey(key);
      return read<T>(collection, key);
    },
    async put<T>(collection: string, key: string, value: T, o?: PutOptions) {
      assertCollection(collection);
      assertKey(key);
      assertIfVersion(o?.ifVersion);
      const json = toJson(value);
      const cur = await read(collection, key);
      check(collection, key, cur?.version ?? 0, o);
      const version = (cur?.version ?? 0) + 1;
      const at = now().toISOString();
      await kv.put(base(collection) + key, packRecord(version, at, json));
      return { key, value: JSON.parse(json) as T, version, updatedAt: at };
    },
    async delete(collection: string, key: string, o?: PutOptions) {
      assertCollection(collection);
      assertKey(key);
      assertIfVersion(o?.ifVersion);
      const cur = await read(collection, key);
      check(collection, key, cur?.version ?? 0, o);
      if (!cur) return false;
      await kv.delete(base(collection) + key);
      return true;
    },
    async list<T>(collection: string, o: ListOptions = {}): Promise<ListResult<T>> {
      assertCollection(collection);
      const limit = clampLimit(o.limit);
      const r = keyRange(o);
      const b = base(collection);
      // KV lists in UTF-8 byte order; collect matching keys, stopping early when going forward.
      let names: string[] = [];
      let cursor: string | undefined;
      scan: do {
        const page = await kv.list({ prefix: b + (o.prefix ?? ""), cursor, limit: 1000 });
        for (const { name } of page.keys) {
          const key = name.slice(b.length);
          if (!o.reverse && r.upper !== undefined && byteCompare(key, r.upper) >= 0) break scan;
          if (!inRange(key, r)) continue;
          names.push(key);
          if (!o.reverse && names.length > limit) break scan;
        }
        cursor = page.list_complete ? undefined : page.cursor;
      } while (cursor);
      names.sort(byteCompare);
      if (o.reverse) names.reverse();
      const more = names.length > limit;
      names = names.slice(0, limit);
      const recs = await Promise.all(names.map((k) => read<T>(collection, k)));
      // A key listed but already gone (deleted meanwhile, or KV lag) is skipped.
      const items = recs.filter((x): x is DataRecord<T> => x !== null);
      return { items, cursor: more ? encodeCursor(names[names.length - 1]!) : undefined };
    },
  };
}

/**
 * Upstash Redis DataStore over the REST API (plain `fetch`, so it runs on Vercel, Workers, Deno
 * and Node). Compare-and-set runs as a Lua script (EVAL), which Redis executes atomically.
 *
 *   import { upstashStore } from "@vamos-ui/react/data";
 *   export const store = upstashStore({
 *     url: process.env.UPSTASH_REDIS_REST_URL!,
 *     token: process.env.UPSTASH_REDIS_REST_TOKEN!,
 *   });
 *
 * Layout per collection (the `{…}` hash tag keeps both keys in one cluster slot):
 *   <prefix>{<collection>}:h  HASH  key -> "<version>|<updatedAt>|<json>"
 *   <prefix>{<collection>}:z  ZSET  every key with score 0, so ZRANGEBYLEX lists in byte order
 * Lists read the index and the values in one script, so a page is a consistent snapshot.
 */
import { assertCollection, assertKey, clampLimit, DataConflictError, encodeCursor, type DataRecord, type DataStore, type ListOptions, type ListResult, type PutOptions } from "./types";
import { assertIfVersion, keyRange, toJson, unpackRecord } from "./internal";

export interface UpstashStoreOptions {
  /** REST URL (UPSTASH_REDIS_REST_URL). */
  url: string;
  /** REST token (UPSTASH_REDIS_REST_TOKEN). */
  token: string;
  /** Prefix for every Redis key. Default `vamos:`. */
  prefix?: string;
  /** Custom fetch (tests, proxies). */
  fetch?: typeof fetch;
  now?: () => Date;
}

// KEYS[1] hash, KEYS[2] zset; ARGV[1] key, ARGV[2] expected version (-1 = any), ARGV[3] time, ARGV[4] json.
// Returns {1, newVersion} or {0, currentVersion}.
export const UPSTASH_PUT_SCRIPT = `local cur = redis.call('HGET', KEYS[1], ARGV[1])
local ver = 0
if cur then ver = tonumber(string.match(cur, '^(%d+)|')) end
local want = tonumber(ARGV[2])
if want >= 0 and want ~= ver then return {0, ver} end
ver = ver + 1
redis.call('HSET', KEYS[1], ARGV[1], ver .. '|' .. ARGV[3] .. '|' .. ARGV[4])
redis.call('ZADD', KEYS[2], 0, ARGV[1])
return {1, ver}`;

// KEYS[1] hash, KEYS[2] zset; ARGV[1] key, ARGV[2] expected version (-1 = any).
// Returns {1, deletedVersion (0 = nothing)} or {0, currentVersion}.
export const UPSTASH_DELETE_SCRIPT = `local cur = redis.call('HGET', KEYS[1], ARGV[1])
local ver = 0
if cur then ver = tonumber(string.match(cur, '^(%d+)|')) end
local want = tonumber(ARGV[2])
if want >= 0 and want ~= ver then return {0, ver} end
if not cur then return {1, 0} end
redis.call('HDEL', KEYS[1], ARGV[1])
redis.call('ZREM', KEYS[2], ARGV[1])
return {1, ver}`;

// KEYS[1] hash, KEYS[2] zset; ARGV[1] min, ARGV[2] max (ZRANGEBYLEX syntax), ARGV[3] "1" = reverse,
// ARGV[4] count. Returns {keys, packedValues}.
export const UPSTASH_LIST_SCRIPT = `local ks
if ARGV[3] == '1' then
  ks = redis.call('ZREVRANGEBYLEX', KEYS[2], ARGV[2], ARGV[1], 'LIMIT', 0, tonumber(ARGV[4]))
else
  ks = redis.call('ZRANGEBYLEX', KEYS[2], ARGV[1], ARGV[2], 'LIMIT', 0, tonumber(ARGV[4]))
end
if #ks == 0 then return {{}, {}} end
return {ks, redis.call('HMGET', KEYS[1], unpack(ks))}`;

export function upstashStore(opts: UpstashStoreOptions): DataStore {
  const prefix = opts.prefix ?? "vamos:";
  const now = opts.now ?? (() => new Date());
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const url = opts.url.replace(/\/+$/, "");
  const keys = (collection: string) => [`${prefix}{${collection}}:h`, `${prefix}{${collection}}:z`];

  async function command<R>(args: (string | number)[]): Promise<R> {
    const res = await doFetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${opts.token}`, "content-type": "application/json" },
      body: JSON.stringify(args),
    });
    let body: { result?: unknown; error?: string };
    try {
      body = (await res.json()) as typeof body;
    } catch {
      throw new Error(`data: upstash HTTP ${res.status}`);
    }
    if (!res.ok || body.error) throw new Error(`data: upstash ${body.error ?? `HTTP ${res.status}`}`);
    return body.result as R;
  }
  const evalScript = (script: string, collection: string, args: (string | number)[]) => command<unknown>(["EVAL", script, 2, ...keys(collection), ...args]);
  const toRecord = <T>(key: string, packed: string): DataRecord<T> => {
    const r = unpackRecord(packed);
    return { key, value: JSON.parse(r.json) as T, version: r.version, updatedAt: r.updatedAt };
  };

  return {
    kind: "upstash",
    atomic: true,
    async get<T>(collection: string, key: string) {
      assertCollection(collection);
      assertKey(key);
      const packed = await command<string | null>(["HGET", keys(collection)[0]!, key]);
      return packed == null ? null : toRecord<T>(key, packed);
    },
    async put<T>(collection: string, key: string, value: T, o?: PutOptions) {
      assertCollection(collection);
      assertKey(key);
      assertIfVersion(o?.ifVersion);
      const json = toJson(value);
      const at = now().toISOString();
      const [ok, ver] = (await evalScript(UPSTASH_PUT_SCRIPT, collection, [key, o?.ifVersion ?? -1, at, json])) as [number, number];
      if (Number(ok) !== 1) throw new DataConflictError(collection, key, o!.ifVersion!, Number(ver));
      return { key, value: JSON.parse(json) as T, version: Number(ver), updatedAt: at };
    },
    async delete(collection: string, key: string, o?: PutOptions) {
      assertCollection(collection);
      assertKey(key);
      assertIfVersion(o?.ifVersion);
      const [ok, ver] = (await evalScript(UPSTASH_DELETE_SCRIPT, collection, [key, o?.ifVersion ?? -1])) as [number, number];
      if (Number(ok) !== 1) throw new DataConflictError(collection, key, o!.ifVersion!, Number(ver));
      return Number(ver) > 0;
    },
    async list<T>(collection: string, o: ListOptions = {}): Promise<ListResult<T>> {
      assertCollection(collection);
      const limit = clampLimit(o.limit);
      const r = keyRange(o);
      const min = r.lower ? `${r.lower.inclusive ? "[" : "("}${r.lower.key}` : "-";
      const max = r.upper !== undefined ? `(${r.upper}` : "+";
      const [ks, vs] = (await evalScript(UPSTASH_LIST_SCRIPT, collection, [min, max, o.reverse ? "1" : "0", limit + 1])) as [string[], (string | null)[]];
      const items: DataRecord<T>[] = [];
      for (let i = 0; i < Math.min(ks.length, limit); i++) if (vs[i] != null) items.push(toRecord<T>(ks[i]!, vs[i]!));
      return { items, cursor: ks.length > limit ? encodeCursor(ks[limit - 1]!) : undefined };
    },
  };
}

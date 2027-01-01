// Test-only fakes for the data adapters (excluded from the npm build by the `_fixtures*` rule).
//
// Limits, on purpose:
// - fakeD1: real SQLite (node:sqlite) behind the D1 surface the adapter uses (prepare/bind/all/run).
//   It yields to the event loop before each statement so concurrent calls interleave, but it is
//   one connection: no D1 replication, no session/bookmark semantics, no size limits.
// - fakeUpstash: a `fetch` that understands only the commands upstashStore sends (HGET and EVAL of
//   its three scripts). The scripts are NOT run as Lua here — their behaviour is re-implemented in
//   JS and each runs in one synchronous step (modelling Redis' atomic scripts). The Lua text itself
//   is checked against a real redis-server by redisFetch when one is installed.
// - fakeKV: strongly consistent, in-memory Workers KV (get text / put / delete / list with prefix,
//   cursor and a configurable page size). Real KV is eventually consistent and slower.
import { byteCompare } from "./memory";
import { UPSTASH_DELETE_SCRIPT, UPSTASH_LIST_SCRIPT, UPSTASH_PUT_SCRIPT } from "./upstash";
import type { D1DatabaseLike, D1PreparedStatementLike } from "./d1";
import type { KVNamespaceLike } from "./kv";

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

export function fakeD1(db: { prepare(sql: string): { all(...p: never[]): unknown[]; run(...p: never[]): unknown } }): D1DatabaseLike & { statements: string[] } {
  const statements: string[] = [];
  const stmt = (sql: string, params: unknown[]): D1PreparedStatementLike => ({
    bind: (...values: unknown[]) => {
      // D1 rejects undefined bindings (D1_TYPE_ERROR).
      if (values.some((v) => v === undefined)) throw new TypeError("D1_TYPE_ERROR: Type 'undefined' not supported");
      return stmt(sql, values);
    },
    async all() {
      await tick();
      statements.push(sql);
      return { results: db.prepare(sql).all(...(params as never[])), success: true, meta: {} };
    },
    async run() {
      await tick();
      statements.push(sql);
      return { success: true, meta: db.prepare(sql).run(...(params as never[])) };
    },
  });
  return { prepare: (sql) => stmt(sql, []), statements };
}

// ---- Upstash ---------------------------------------------------------------------------------

function lexMatch(member: string, min: string, max: string): boolean {
  const lo = (b: string) => b === "-" || (b !== "+" && (b[0] === "[" ? byteCompare(member, b.slice(1)) >= 0 : byteCompare(member, b.slice(1)) > 0));
  const hi = (b: string) => b === "+" || (b !== "-" && (b[0] === "[" ? byteCompare(member, b.slice(1)) <= 0 : byteCompare(member, b.slice(1)) < 0));
  return lo(min) && hi(max);
}

export function fakeUpstash(token = "test-token") {
  const hashes = new Map<string, Map<string, string>>();
  const zsets = new Map<string, Set<string>>();
  const hash = (k: string) => hashes.get(k) ?? hashes.set(k, new Map()).get(k)!;
  const zset = (k: string) => zsets.get(k) ?? zsets.set(k, new Set()).get(k)!;
  const versionOf = (packed: string | undefined) => (packed ? Number(packed.slice(0, packed.indexOf("|"))) : 0);
  const commands: string[] = [];

  function run(args: unknown[]): unknown {
    const [cmd, ...rest] = args.map((a) => String(a));
    commands.push(cmd!.toUpperCase());
    switch (cmd!.toUpperCase()) {
      case "HGET":
        return hashes.get(rest[0]!)?.get(rest[1]!) ?? null;
      case "EVAL": {
        const [script, numkeys, ...more] = rest;
        const keys = more.slice(0, Number(numkeys));
        const argv = more.slice(Number(numkeys));
        const [h, z] = [hash(keys[0]!), zset(keys[1]!)];
        if (script === UPSTASH_PUT_SCRIPT) {
          const cur = h.get(argv[0]!);
          let ver = versionOf(cur);
          const want = Number(argv[1]);
          if (want >= 0 && want !== ver) return [0, ver];
          ver += 1;
          h.set(argv[0]!, `${ver}|${argv[2]}|${argv[3]}`);
          z.add(argv[0]!);
          return [1, ver];
        }
        if (script === UPSTASH_DELETE_SCRIPT) {
          const cur = h.get(argv[0]!);
          const ver = versionOf(cur);
          const want = Number(argv[1]);
          if (want >= 0 && want !== ver) return [0, ver];
          if (cur === undefined) return [1, 0];
          h.delete(argv[0]!);
          z.delete(argv[0]!);
          return [1, ver];
        }
        if (script === UPSTASH_LIST_SCRIPT) {
          const [min, max, reverse, count] = argv;
          let ks = [...z].filter((m) => lexMatch(m, min!, max!)).sort(byteCompare);
          if (reverse === "1") ks.reverse();
          ks = ks.slice(0, Number(count));
          return [ks, ks.map((k) => h.get(k) ?? null)];
        }
        throw new Error("ERR unknown script");
      }
      default:
        throw new Error(`ERR unknown command '${cmd}'`);
    }
  }

  const fetchFn = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    await tick();
    if (new Headers(init?.headers).get("authorization") !== `Bearer ${token}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
    if (init?.method !== "POST") return Response.json({ error: "method" }, { status: 405 });
    try {
      return Response.json({ result: run(JSON.parse(String(init.body)) as unknown[]) });
    } catch (e) {
      return Response.json({ error: (e as Error).message }, { status: 400 });
    }
  };
  return { fetch: fetchFn as typeof fetch, hashes, zsets, commands };
}

// ---- Workers KV ------------------------------------------------------------------------------

export function fakeKV(opts: { pageSize?: number } = {}): KVNamespaceLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  const pageSize = opts.pageSize ?? 1000;
  return {
    data,
    async get(key, type) {
      await tick();
      if (type !== "text") throw new Error("fakeKV: only text");
      return data.get(key) ?? null;
    },
    async put(key, value) {
      await tick();
      if (new TextEncoder().encode(key).length > 512) throw new Error("KV PUT failed: 414 UTF-8 encoded length of key exceeds 512 bytes");
      data.set(key, value);
    },
    async delete(key) {
      await tick();
      data.delete(key);
    },
    async list({ prefix = "", cursor, limit = 1000 }) {
      await tick();
      const names = [...data.keys()].filter((k) => k.startsWith(prefix)).sort(byteCompare);
      const from = cursor ? Number(cursor) : 0;
      const n = Math.min(limit, pageSize);
      const page = names.slice(from, from + n);
      const done = from + n >= names.length;
      return { keys: page.map((name) => ({ name })), list_complete: done, cursor: done ? undefined : String(from + n) };
    },
  };
}

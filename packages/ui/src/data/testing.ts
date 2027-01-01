/**
 * Conformance suite every DataStore adapter must pass (`@vamos-ui/react/data/testing`). Imports
 * vitest, so use it from test files only:
 *
 *   import { describeDataStore } from "@vamos-ui/react/data/testing";
 *   describeDataStore("sqlite", async () => sqliteStore(new DatabaseSync(":memory:")));
 */
import { describe, expect, it } from "vitest";
import { isConflict, type DataStore } from "./types";
import { listAll, updateRecord } from "./helpers";

export function describeDataStore(name: string, factory: () => Promise<DataStore> | DataStore, opts: { atomic?: boolean } = {}) {
  const atomic = opts.atomic ?? true;
  describe(`DataStore conformance: ${name}`, () => {
    const make = async () => factory();

    it("get returns null for a missing key; put/get round-trips JSON", async () => {
      const s = await make();
      expect(await s.get("things", "a")).toBeNull();
      const rec = await s.put("things", "a", { n: 1, list: [1, "x", null], nested: { ok: true }, text: "Çağrı ğüşıöç 🙂" });
      expect(rec.version).toBe(1);
      expect(rec.key).toBe("a");
      expect(typeof rec.updatedAt).toBe("string");
      expect(Number.isNaN(Date.parse(rec.updatedAt))).toBe(false);
      const got = await s.get<{ n: number; text: string }>("things", "a");
      expect(got?.value).toEqual({ n: 1, list: [1, "x", null], nested: { ok: true }, text: "Çağrı ğüşıöç 🙂" });
      expect(got?.version).toBe(1);
      await s.close?.();
    });

    it("versions grow by one per write and collections are separate", async () => {
      const s = await make();
      await s.put("a", "k", 1);
      const r2 = await s.put("a", "k", 2);
      expect(r2.version).toBe(2);
      expect(await s.get("b", "k")).toBeNull();
      await s.put("b", "k", "other");
      expect((await s.get("a", "k"))?.value).toBe(2);
      await s.close?.();
    });

    it("primitive values (number, string, boolean, null, array) round-trip", async () => {
      const s = await make();
      for (const [k, v] of [["n", 42], ["s", "str"], ["b", false], ["z", null], ["arr", [3, 2, 1]]] as const) {
        await s.put("prims", k, v);
        expect((await s.get("prims", k))?.value).toEqual(v);
      }
      await s.close?.();
    });

    it("ifVersion: 0 creates only when missing; mismatches throw a conflict", async () => {
      const s = await make();
      await s.put("cas", "k", "first", { ifVersion: 0 });
      let err: unknown;
      try {
        await s.put("cas", "k", "second", { ifVersion: 0 });
      } catch (e) {
        err = e;
      }
      expect(isConflict(err)).toBe(true);
      await s.put("cas", "k", "second", { ifVersion: 1 });
      err = undefined;
      try {
        await s.put("cas", "k", "third", { ifVersion: 1 });
      } catch (e) {
        err = e;
      }
      expect(isConflict(err)).toBe(true);
      expect((await s.get("cas", "k"))?.value).toBe("second");
      await s.close?.();
    });

    it("delete returns whether something was deleted and honours ifVersion", async () => {
      const s = await make();
      expect(await s.delete("del", "nope")).toBe(false);
      await s.put("del", "k", 1);
      let err: unknown;
      try {
        await s.delete("del", "k", { ifVersion: 5 });
      } catch (e) {
        err = e;
      }
      expect(isConflict(err)).toBe(true);
      expect(await s.delete("del", "k", { ifVersion: 1 })).toBe(true);
      expect(await s.get("del", "k")).toBeNull();
      // Re-created keys start again at version 1.
      expect((await s.put("del", "k", 2)).version).toBe(1);
      await s.close?.();
    });

    it("list orders by key (byte order), filters by prefix/start/end, pages with cursors, reverses", async () => {
      const s = await make();
      const keys = ["b", "a", "a/2", "a/10", "c", "B", "ä", "a/1"];
      for (const k of keys) await s.put("lst", k, k);
      const all = await s.list<string>("lst");
      expect(all.items.map((i) => i.key)).toEqual(["B", "a", "a/1", "a/10", "a/2", "b", "c", "ä"]);
      expect(all.cursor).toBeUndefined();
      const pre = await s.list("lst", { prefix: "a/" });
      expect(pre.items.map((i) => i.key)).toEqual(["a/1", "a/10", "a/2"]);
      const range = await s.list("lst", { start: "a/10", end: "c" });
      expect(range.items.map((i) => i.key)).toEqual(["a/10", "a/2", "b"]);
      const rev = await s.list("lst", { prefix: "a", reverse: true });
      expect(rev.items.map((i) => i.key)).toEqual(["a/2", "a/10", "a/1", "a"]);
      // paging
      const p1 = await s.list("lst", { limit: 3 });
      expect(p1.items.map((i) => i.key)).toEqual(["B", "a", "a/1"]);
      expect(p1.cursor).toBeTruthy();
      const p2 = await s.list("lst", { limit: 3, cursor: p1.cursor });
      expect(p2.items.map((i) => i.key)).toEqual(["a/10", "a/2", "b"]);
      const p3 = await s.list("lst", { limit: 3, cursor: p2.cursor });
      expect(p3.items.map((i) => i.key)).toEqual(["c", "ä"]);
      expect(p3.cursor).toBeUndefined();
      const r1 = await s.list("lst", { limit: 2, reverse: true });
      const r2 = await s.list("lst", { limit: 2, reverse: true, cursor: r1.cursor });
      expect([...r1.items, ...r2.items].map((i) => i.key)).toEqual(["ä", "c", "b", "a/2"]);
      expect(await listAll(s, "lst", { prefix: "a" })).toHaveLength(4);
      // an empty collection lists nothing
      expect((await s.list("empty")).items).toEqual([]);
      await s.close?.();
    });

    it("list items carry versions and values", async () => {
      const s = await make();
      await s.put("lv", "x", { a: 1 });
      await s.put("lv", "x", { a: 2 });
      const { items } = await s.list<{ a: number }>("lv");
      expect(items[0]).toMatchObject({ key: "x", value: { a: 2 }, version: 2 });
      await s.close?.();
    });

    it("rejects invalid collection names and keys", async () => {
      const s = await make();
      await expect(s.put("Bad Name", "k", 1)).rejects.toThrow();
      await expect(s.put("ok", "", 1)).rejects.toThrow();
      await expect(s.get("ok", "x".repeat(600))).rejects.toThrow();
      await s.close?.();
    });

    it("keys with quotes, percent, underscore and unicode are stored verbatim", async () => {
      const s = await make();
      const odd = ["it's", 'say "hi"', "100%", "a_b", "%_", "şehir/İstanbul", "x;DROP TABLE t;--"];
      for (const k of odd) await s.put("odd", k, k);
      for (const k of odd) expect((await s.get("odd", k))?.value).toBe(k);
      // prefix with LIKE wildcards must not act as wildcards
      expect((await s.list("odd", { prefix: "%" })).items.map((i) => i.key)).toEqual(["%_"]);
      expect((await s.list("odd", { prefix: "a_" })).items.map((i) => i.key)).toEqual(["a_b"]);
      await s.close?.();
    });

    it("byte order holds beyond the BMP (UTF-8 bytes, not UTF-16 code units) for sort, start/end and prefix", async () => {
      const s = await make();
      // UTF-16 would sort "🙂" (D83D…) before "～" (FF5E); UTF-8 bytes put it after (F0… > EF…).
      const keys = ["～", "🙂", "a🙂", "a～", "a\u{10FFFF}", "b"];
      for (const k of keys) await s.put("utf", k, k);
      expect((await s.list("utf")).items.map((i) => i.key)).toEqual(["a～", "a🙂", "a\u{10FFFF}", "b", "～", "🙂"]);
      expect((await s.list("utf", { start: "～" })).items.map((i) => i.key)).toEqual(["～", "🙂"]);
      expect((await s.list("utf", { end: "🙂" })).items.map((i) => i.key)).toEqual(["a～", "a🙂", "a\u{10FFFF}", "b", "～"]);
      expect((await s.list("utf", { prefix: "a" })).items.map((i) => i.key)).toEqual(["a～", "a🙂", "a\u{10FFFF}"]);
      expect((await s.list("utf", { prefix: "a", reverse: true, limit: 2 })).items.map((i) => i.key)).toEqual(["a\u{10FFFF}", "a🙂"]);
      await s.close?.();
    });

    it("prefix, start, end and cursor combine; delete with ifVersion 0 on an existing key conflicts and keeps it", async () => {
      const s = await make();
      for (const k of ["p/a", "p/b", "p/c", "p/d", "p0", "q"]) await s.put("mix", k, k);
      const p1 = await s.list("mix", { prefix: "p/", start: "p/b", end: "p/d", limit: 1 });
      expect(p1.items.map((i) => i.key)).toEqual(["p/b"]);
      const p2 = await s.list("mix", { prefix: "p/", start: "p/b", end: "p/d", limit: 1, cursor: p1.cursor });
      expect(p2.items.map((i) => i.key)).toEqual(["p/c"]);
      expect(p2.cursor).toBeUndefined();
      // start before the prefix does not widen it
      expect((await s.list("mix", { prefix: "p/", start: "a" })).items).toHaveLength(4);
      // an empty range
      expect((await s.list("mix", { start: "z" })).items).toEqual([]);
      let err: unknown;
      try {
        await s.delete("mix", "q", { ifVersion: 0 });
      } catch (e) {
        err = e;
      }
      expect(isConflict(err)).toBe(true);
      expect(await s.get("mix", "q")).not.toBeNull();
      expect(await s.delete("mix", "missing", { ifVersion: 0 })).toBe(false);
      await s.close?.();
    });

    if (atomic) {
      it("compare-and-set is atomic under concurrent updates (no lost increments)", async () => {
        const s = await make();
        await s.put("ctr", "n", 0);
        await Promise.all(Array.from({ length: 25 }, () => updateRecord<number>(s, "ctr", "n", (v) => (v ?? 0) + 1, { retries: 200 })));
        expect((await s.get("ctr", "n"))?.value).toBe(25);
        expect((await s.get("ctr", "n"))?.version).toBe(26);
        await s.close?.();
      });

      it("only one of many concurrent creates with ifVersion 0 wins", async () => {
        const s = await make();
        const results = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => s.put("once", "k", i, { ifVersion: 0 })));
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
        expect(results.filter((r) => r.status === "rejected").every((r) => isConflict((r as PromiseRejectedResult).reason))).toBe(true);
        await s.close?.();
      });
    }
  });
}

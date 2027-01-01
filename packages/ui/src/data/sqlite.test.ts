import { describe, expect, it } from "vitest";
import { describeDataStore } from "./testing";
import { sqliteStore } from "./sqlite";
import { keyRange, prefixSuccessor } from "./internal";
import { encodeCursor } from "./types";

// node:sqlite through getBuiltinModule: the jsdom test environment cannot bundle the import itself.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

describeDataStore("sqlite (node:sqlite)", () => sqliteStore(new DatabaseSync(":memory:"), { closeDb: true }));

describe("sqliteStore", () => {
  it("shares one file between two stores (two connections) and keeps CAS correct", async () => {
    const db1 = new DatabaseSync(":memory:");
    const a = sqliteStore(db1);
    const b = sqliteStore(db1, {});
    await a.put("c", "k", 1);
    await expect(b.put("c", "k", 2, { ifVersion: 0 })).rejects.toMatchObject({ code: "conflict", actual: 1 });
    expect((await b.put("c", "k", 2, { ifVersion: 1 })).version).toBe(2);
    expect((await a.get("c", "k"))?.value).toBe(2);
  });

  it("uses a custom table, rejects unsafe table names and does not close a borrowed db", async () => {
    const db = new DatabaseSync(":memory:");
    const s = sqliteStore(db, { table: "site_records" });
    await s.put("x", "k", true);
    expect(db.prepare("SELECT count(*) AS n FROM site_records").get()).toMatchObject({ n: 1 });
    await s.close?.();
    expect(db.prepare("SELECT count(*) AS n FROM site_records").get()).toMatchObject({ n: 1 });
    expect(() => sqliteStore(db, { table: "x; DROP TABLE y" })).toThrow();
  });

  it("rejects non-integer ifVersion", async () => {
    const s = sqliteStore(new DatabaseSync(":memory:"));
    await expect(s.put("c", "k", 1, { ifVersion: -1 })).rejects.toThrow(TypeError);
    await expect(s.put("c", "k", 1, { ifVersion: 1.5 })).rejects.toThrow(TypeError);
  });
});

describe("key ranges", () => {
  it("prefixSuccessor increments the last code point and skips surrogates", () => {
    expect(prefixSuccessor("a/")).toBe("a0");
    expect(prefixSuccessor("a퟿")).toBe("a");
    expect(prefixSuccessor("a\u{10FFFF}")).toBe("b");
    expect(prefixSuccessor("\u{10FFFF}")).toBeUndefined();
    expect(prefixSuccessor("x🙂")).toBe("x🙃");
  });

  it("keyRange takes the tightest bounds; cursors are exclusive", () => {
    expect(keyRange({ prefix: "p/", start: "p/b" })).toEqual({ lower: { key: "p/b", inclusive: true }, upper: "p0" });
    expect(keyRange({ start: "b", cursor: encodeCursor("b") })).toEqual({ lower: { key: "b", inclusive: false }, upper: undefined });
    expect(keyRange({ end: "m", reverse: true, cursor: encodeCursor("f") })).toEqual({ lower: undefined, upper: "f" });
  });
});

import { describe, expect, it } from "vitest";
import { describeDataStore } from "./testing";
import { d1Store } from "./d1";
import { fakeD1 } from "./_fixtures";

// node:sqlite through getBuiltinModule: the jsdom test environment cannot bundle the import itself.
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

describeDataStore("d1 (fake over node:sqlite)", () => d1Store(fakeD1(new DatabaseSync(":memory:"))));

describe("d1Store", () => {
  it("creates the table once and never binds undefined", async () => {
    const db = fakeD1(new DatabaseSync(":memory:"));
    const s = d1Store(db);
    await Promise.all([s.put("a", "1", 1), s.put("a", "2", 2), s.get("a", "1")]);
    await s.list("a", { prefix: "1" });
    await s.delete("a", "1", { ifVersion: 1 });
    expect(db.statements.filter((x) => x.startsWith("CREATE TABLE"))).toHaveLength(1);
    expect(db.statements.some((x) => /LIKE/i.test(x))).toBe(false);
  });
});

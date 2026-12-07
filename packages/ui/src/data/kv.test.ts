import { describe, expect, it } from "vitest";
import { describeDataStore } from "./testing";
import { kvStore } from "./kv";
import { fakeKV } from "./_fixtures";

describeDataStore("kv (fake, best-effort CAS)", () => kvStore(fakeKV()), { atomic: false });
describeDataStore("kv (fake, 2-key list pages)", () => kvStore(fakeKV({ pageSize: 2 })), { atomic: false });

describe("kvStore", () => {
  it("is marked non-atomic and stores packed records under the prefix", async () => {
    const kv = fakeKV();
    const s = kvStore(kv, { prefix: "a:" });
    expect(s.atomic).toBe(false);
    await s.put("pages", "home", { x: 1 });
    expect([...kv.data.keys()]).toEqual(["a:pages:home"]);
    expect(kv.data.get("a:pages:home")).toMatch(/^1\|\d{4}-.*\|\{"x":1\}$/);
  });

  it("does not see other collections that share a name prefix", async () => {
    const s = kvStore(fakeKV());
    await s.put("page", "a", 1);
    await s.put("pages", "b", 2);
    expect((await s.list("page")).items.map((i) => i.key)).toEqual(["a"]);
  });
});

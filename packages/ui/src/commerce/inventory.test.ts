import { memoryStore } from "../data/memory";
import { createInventory, mergeStockLines } from "./inventory";

const clock = (start = Date.parse("2026-12-07T10:00:00Z")) => {
  let t = start;
  return { now: () => new Date(t), advance: (s: number) => void (t += s * 1000) };
};

describe("inventory", () => {
  it("20 concurrent single-unit reservations for 5 units: exactly 5 succeed", async () => {
    const inv = createInventory(memoryStore());
    await inv.set("MUG-SAND", { onHand: 5 });
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => inv.reserve([{ sku: "MUG-SAND", qty: 1 }], `ORD${i}`)));
    expect(results.filter((r) => r.ok)).toHaveLength(5);
    const level = (await inv.get("MUG-SAND"))!;
    expect(level.reserved).toBe(5);
    expect(Object.keys(level.holds)).toHaveLength(5);
    expect(await inv.available("MUG-SAND")).toBe(0);
    for (const r of results.filter((r) => !r.ok)) expect(r).toEqual({ ok: false, shortages: [{ sku: "MUG-SAND", requested: 1, available: 0 }] });
  });

  it("concurrent multi-line orders never oversell either SKU and roll back partial holds", async () => {
    const inv = createInventory(memoryStore());
    await inv.set("A", { onHand: 3 });
    await inv.set("B", { onHand: 10 });
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => inv.reserve([{ sku: "B", qty: 1 }, { sku: "A", qty: 1 }], `M${i}`)));
    const ok = results.filter((r) => r.ok).length;
    expect(ok).toBe(3);
    expect((await inv.get("A"))!.reserved).toBe(3);
    // Orders that could not get A released their hold on B: nothing leaks.
    expect((await inv.get("B"))!.reserved).toBe(3);
    expect(await inv.reservations()).toHaveLength(3);
  });

  it("rolls back earlier lines when a later line is short and lists every shortage", async () => {
    const inv = createInventory(memoryStore());
    await inv.set("A", { onHand: 5 });
    await inv.set("B", { onHand: 1 });
    await inv.set("C", { onHand: 0 });
    const r = await inv.reserve([{ sku: "A", qty: 2 }, { sku: "B", qty: 2 }, { sku: "C", qty: 1 }], "X1");
    expect(r).toEqual({ ok: false, shortages: [{ sku: "B", requested: 2, available: 1 }, { sku: "C", requested: 1, available: 0 }] });
    expect((await inv.get("A"))!.reserved).toBe(0);
    expect(await inv.reservation("X1")).toBeNull();
  });

  it("reserve is idempotent per order; commit takes stock once and logs a sale", async () => {
    const c = clock();
    const inv = createInventory(memoryStore(), { now: c.now });
    await inv.set("A", { onHand: 4 });
    await inv.reserve([{ sku: "A", qty: 1 }, { sku: "A", qty: 1 }], "O1");
    const again = await inv.reserve([{ sku: "A", qty: 2 }], "O1");
    expect(again.ok).toBe(true);
    expect((await inv.get("A"))!.reserved).toBe(2);
    c.advance(1);
    const first = await inv.commit("O1");
    expect(first).toEqual({ committed: [{ sku: "A", qty: 2 }], late: false, oversold: [] });
    expect(await inv.commit("O1", [{ sku: "A", qty: 2 }])).toEqual({ committed: [], late: false, oversold: [] });
    expect(await inv.get("A")).toMatchObject({ onHand: 2, reserved: 0, holds: {} });
    const moves = await inv.movements("A");
    expect(moves.items.map((m) => [m.reason, m.delta, m.onHand, m.ref])).toEqual([
      ["sale", -2, 2, "O1"],
      ["set", 4, 4, undefined],
    ]);
    // Committed orders cannot be released.
    expect(await inv.release("O1")).toEqual([]);
  });

  it("release gives stock back; sweepExpired releases only expired holds", async () => {
    const c = clock();
    const inv = createInventory(memoryStore(), { now: c.now });
    await inv.set("A", { onHand: 3 });
    await inv.reserve([{ sku: "A", qty: 1 }], "SHORT", 60);
    await inv.reserve([{ sku: "A", qty: 1 }], "LONG", 3600);
    await inv.reserve([{ sku: "A", qty: 1 }], "CANCEL", 3600);
    expect(await inv.release("CANCEL")).toEqual(["A"]);
    expect(await inv.release("CANCEL")).toEqual([]);
    c.advance(120);
    expect(await inv.sweepExpired()).toEqual(["SHORT"]);
    expect((await inv.get("A"))!.reserved).toBe(1);
    expect(Object.keys((await inv.get("A"))!.holds)).toEqual(["LONG"]);
  });

  it("a payment after the reservation expired commits late and reports overselling", async () => {
    const c = clock();
    const inv = createInventory(memoryStore(), { now: c.now });
    await inv.set("A", { onHand: 1 });
    await inv.reserve([{ sku: "A", qty: 1 }], "SLOW", 60);
    c.advance(61);
    await inv.sweepExpired();
    expect((await inv.reserve([{ sku: "A", qty: 1 }], "FAST")).ok).toBe(true);
    const r = await inv.commit("SLOW", [{ sku: "A", qty: 1 }]);
    expect(r).toEqual({ committed: [{ sku: "A", qty: 1 }], late: true, oversold: ["A"] });
    expect(await inv.get("A")).toMatchObject({ onHand: 0, reserved: 1 });
    // Retrying the late commit does not take it again.
    expect((await inv.commit("SLOW", [{ sku: "A", qty: 1 }])).committed).toEqual([]);
  });

  it("finishes a commit interrupted half-way (todo list) on the next sweep", async () => {
    const store = memoryStore();
    const inv = createInventory(store);
    await inv.set("A", { onHand: 5 });
    await inv.set("B", { onHand: 5 });
    await inv.reserve([{ sku: "A", qty: 1 }, { sku: "B", qty: 2 }], "HALF");
    // Simulate a crash after claiming the commit: state committed, nothing taken yet.
    const rec = (await store.get<{ lines: { sku: string }[] }>("stock_reservations", "HALF"))!;
    await store.put("stock_reservations", "HALF", { ...rec.value, state: "committed", todo: ["A", "B"] }, { ifVersion: rec.version });
    await inv.sweepExpired();
    expect(await inv.get("A")).toMatchObject({ onHand: 4, reserved: 0 });
    expect(await inv.get("B")).toMatchObject({ onHand: 3, reserved: 0 });
    expect((await inv.reservation("HALF"))!.todo).toEqual([]);
  });

  it("untracked SKUs are unlimited by default and out of stock with untracked: deny", async () => {
    expect((await createInventory(memoryStore()).reserve([{ sku: "NONE", qty: 99 }], "U1")).ok).toBe(true);
    expect(await createInventory(memoryStore()).available("NONE")).toBe(Infinity);
    expect((await createInventory(memoryStore(), { untracked: "deny" }).reserve([{ sku: "NONE", qty: 1 }], "U2")).ok).toBe(false);
  });

  it("backorders sell below zero; adjust refuses negatives otherwise and writes the ledger", async () => {
    const inv = createInventory(memoryStore());
    await inv.set("PRE", { onHand: 0, allowBackorder: true });
    expect((await inv.reserve([{ sku: "PRE", qty: 3 }], "B1")).ok).toBe(true);
    await inv.commit("B1");
    expect((await inv.get("PRE"))!.onHand).toBe(-3);
    await inv.set("A", { onHand: 2 });
    await expect(inv.adjust("A", -3, "damage")).rejects.toThrow(/below zero/);
    await inv.adjust("A", 10, "restock", { ref: "PO-7", by: "ops@example.com" });
    expect((await inv.movements("A", { limit: 1 })).items[0]).toMatchObject({ delta: 10, reason: "restock", ref: "PO-7", by: "ops@example.com", onHand: 12 });
    await expect(inv.adjust("A", 0, "x")).rejects.toThrow();
  });

  it("lowStock lists SKUs at or under their threshold, lowest first", async () => {
    const inv = createInventory(memoryStore());
    await inv.set("A", { onHand: 10, lowStockAt: 3 });
    await inv.set("B", { onHand: 2, lowStockAt: 3 });
    await inv.set("C", { onHand: 4, lowStockAt: 3 });
    await inv.set("D", { onHand: 0 });
    await inv.reserve([{ sku: "C", qty: 2 }], "L1");
    expect((await inv.lowStock()).map((l) => [l.sku, l.available])).toEqual([
      ["B", 2],
      ["C", 2],
    ]);
  });

  it("mergeStockLines merges duplicates and rejects bad quantities", () => {
    expect(mergeStockLines([{ sku: "B", qty: 1 }, { sku: "A", qty: 2 }, { sku: "B", qty: 3 }])).toEqual([{ sku: "A", qty: 2 }, { sku: "B", qty: 4 }]);
    expect(() => mergeStockLines([{ sku: "A", qty: 0 }])).toThrow();
    expect(() => mergeStockLines([{ sku: "", qty: 1 }])).toThrow();
  });
});

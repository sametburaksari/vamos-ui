import { memoryStore } from "../data/memory";
import type { OrderSnapshot, PaidOrder } from "./order";
import { canTransition, createOrderRepo, dataOrderStore, ORDER_STATUSES, ORDER_TRANSITIONS, OrderTransitionError, REFUND_HOLD_MS, RefundInProgressError, type OrderChange } from "./orders";
import type { Quote } from "./pricing";

const quote: Quote = {
  currency: "TRY",
  lines: [
    { productId: "mug", variantId: "sand", sku: "MUG-SAND", name: "Mug · Sand", category: "Kitchen", itemType: "PHYSICAL", unit: 300_00, qty: 2, total: 600_00, discount: 60_00, vatRate: 20, vat: 90_00 },
    { productId: "bowl", name: "Bowl", category: "Kitchen", itemType: "PHYSICAL", unit: 100_00, qty: 1, total: 100_00, discount: 10_00, vatRate: 20, vat: 15_00 },
  ],
  subtotal: 700_00,
  discount: 70_00,
  coupon: { code: "TEN", kind: "percent" },
  shipping: 50_00,
  shippingLabel: "Shipping",
  vatByRate: { "20": 113_33 },
  vat: 113_33,
  total: 680_00,
  physical: true,
};

const snap = (id: string, createdAt: string, email = "deniz@example.com", name = "Deniz"): OrderSnapshot => ({
  v: 1,
  id,
  createdAt,
  locale: "tr",
  quote,
  buyer: { name, surname: "Kaya", email, phone: "05320000000", address: "Rıhtım Caddesi 14", city: "İstanbul" },
});

const paid = (s: OrderSnapshot): PaidOrder => ({ ...s, paidAt: s.createdAt, provider: "iyzico", paymentId: "pay-1", paidPrice: "680.0" });

describe("orders", () => {
  it("every status is in the transition table and final states have no exits", () => {
    expect(Object.keys(ORDER_TRANSITIONS).sort()).toEqual([...ORDER_STATUSES].sort());
    expect(ORDER_TRANSITIONS.cancelled).toEqual([]);
    expect(ORDER_TRANSITIONS.refunded).toEqual([]);
    expect(canTransition("pending_payment", "shipped")).toBe(false);
    expect(canTransition("shipped", "delivered")).toBe(true);
  });

  it("pending → paid via recordPayment once; events reach onEvent", async () => {
    const events: OrderChange[] = [];
    const orders = createOrderRepo(memoryStore(), { onEvent: (c) => void events.push(c) });
    const s = snap("VB-1", "2026-12-01T10:00:00.000Z");
    expect((await orders.createPending(s)).created).toBe(true);
    expect((await orders.createPending(s)).created).toBe(false);
    const first = await orders.recordPayment(paid(s));
    expect(first.created).toBe(true);
    expect(first.order).toMatchObject({ status: "paid", payment: { provider: "iyzico", paymentId: "pay-1" } });
    expect((await orders.recordPayment(paid(s))).created).toBe(false);
    expect(events.map((e) => [e.event.type, e.event.to])).toEqual([
      ["created", "pending_payment"],
      ["payment", undefined],
      ["status", "paid"],
    ]);
    // Concurrent duplicate notifications: exactly one "first".
    const s2 = snap("VB-2", "2026-12-01T11:00:00.000Z");
    await orders.createPending(s2);
    const dup = await Promise.all(Array.from({ length: 5 }, () => orders.recordPayment(paid(s2))));
    expect(dup.filter((d) => d.created)).toHaveLength(1);
    // Paid straight away when there was no pending order.
    const s3 = snap("VB-3", "2026-12-01T12:00:00.000Z");
    const direct = await Promise.all([orders.recordPayment(paid(s3)), orders.recordPayment(paid(s3))]);
    expect(direct.filter((d) => d.created)).toHaveLength(1);
  });

  it("enforces the status machine and records the timeline, tracking and delivery", async () => {
    let t = Date.parse("2026-12-02T09:00:00Z");
    const orders = createOrderRepo(memoryStore(), { now: () => new Date((t += 1000)) });
    const s = snap("VB-1", "2026-12-01T10:00:00.000Z");
    await orders.recordPayment(paid(s));
    await expect(orders.transition("VB-1", "delivered")).rejects.toBeInstanceOf(OrderTransitionError);
    await orders.transition("VB-1", "processing", { by: "ops@example.com" });
    const shipped = await orders.setTracking("VB-1", { carrier: "aras", number: "1234567890" });
    expect(shipped.status).toBe("shipped");
    expect(shipped.tracking).toMatchObject({ carrier: "aras", number: "1234567890", url: "https://kargotakip.araskargo.com.tr/mainpage.aspx?code=1234567890" });
    const delivered = await orders.transition("VB-1", "delivered");
    expect(delivered.deliveredAt).toBeDefined();
    await expect(orders.transition("VB-1", "cancelled")).rejects.toThrow(/cannot go from delivered to cancelled/);
    expect(delivered.timeline.map((e) => e.to ?? e.type)).toEqual(["paid", "payment", "processing", "tracking", "shipped", "delivered"]);
    await expect(orders.transition("NOPE", "paid")).rejects.toMatchObject({ code: "not-found" });
  });

  it("refunds move to partially_refunded then refunded and never exceed the total", async () => {
    const orders = createOrderRepo(memoryStore());
    await orders.recordPayment(paid(snap("VB-1", "2026-12-01T10:00:00.000Z")));
    expect((await orders.addRefund("VB-1", { amount: 100_00 })).status).toBe("partially_refunded");
    expect((await orders.addRefund("VB-1", { amount: 80_00 })).status).toBe("partially_refunded");
    await expect(orders.addRefund("VB-1", { amount: 600_00 })).rejects.toThrow(/exceed/);
    const done = await orders.addRefund("VB-1", { amount: 500_00, ref: "r-3" });
    expect([done.status, done.refunded, done.refunds.length]).toEqual(["refunded", 680_00, 3]);
  });

  it("a refund hold lets one refund through at a time, keeps its reference on retry and expires", async () => {
    let t = Date.parse("2026-12-01T10:00:00Z");
    const orders = createOrderRepo(memoryStore(), { now: () => new Date(t) });
    await orders.recordPayment(paid(snap("VB-1", "2026-12-01T10:00:00.000Z")));
    const tries = await Promise.allSettled(Array.from({ length: 4 }, () => orders.holdRefund("VB-1", 100_00)));
    const won = tries.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    expect(won).toHaveLength(1);
    for (const r of tries) if (r.status === "rejected") expect(r.reason).toBeInstanceOf(RefundInProgressError);

    await orders.releaseRefundHold("VB-1", "someone-else"); // not the live hold: ignored
    await expect(orders.holdRefund("VB-1", 100_00)).rejects.toBeInstanceOf(RefundInProgressError);
    await orders.releaseRefundHold("VB-1", won[0]!.key);
    const second = await orders.holdRefund("VB-1", 100_00);
    expect(second.reference).toBe(won[0]!.reference);

    t += REFUND_HOLD_MS; // the request died: the hold no longer blocks
    const third = await orders.holdRefund("VB-1", 100_00);
    const done = await orders.addRefund("VB-1", { amount: 100_00, holdKey: third.key });
    expect(done.refundHold).toBeUndefined();
    expect((await orders.holdRefund("VB-1", 580_00)).reference).not.toBe(third.reference);
    await expect(orders.holdRefund("VB-1", 0)).rejects.toBeInstanceOf(RangeError);
  });

  it("a payment that arrives after the unpaid order was cancelled reopens it once; a refunded one stays closed", async () => {
    const orders = createOrderRepo(memoryStore());
    const s = snap("VB-1", "2026-12-01T10:00:00.000Z");
    await orders.createPending(s);
    await orders.transition("VB-1", "cancelled");
    const late = await Promise.all([orders.recordPayment(paid(s)), orders.recordPayment(paid(s))]);
    expect(late.filter((r) => r.created)).toHaveLength(1);
    const o = (await orders.get("VB-1"))!;
    expect(o).toMatchObject({ status: "paid", payment: { paymentId: "pay-1" } });
    expect(o.cancelledAt).toBeUndefined();
    await orders.addRefund("VB-1", { amount: quote.total });
    expect((await orders.recordPayment(paid(s))).created).toBe(false);
    expect((await orders.get("VB-1"))!.status).toBe("refunded");
  });

  it("notes are internal; lookup needs the right email and hides notes", async () => {
    const orders = createOrderRepo(memoryStore());
    await orders.recordPayment(paid(snap("VB-ABC", "2026-12-01T10:00:00.000Z", "Deniz@Example.com")));
    await orders.addNote("VB-ABC", "Customer called about gift wrap", "ops@example.com");
    expect((await orders.get("VB-ABC"))!.notes[0]).toMatchObject({ text: "Customer called about gift wrap", by: "ops@example.com" });
    const view = await orders.lookup("vb-abc", " deniz@example.COM ");
    expect(view).toMatchObject({ id: "VB-ABC", status: "paid" });
    expect(JSON.stringify(view)).not.toContain("gift wrap");
    expect(JSON.stringify(view)).not.toContain("ops@example.com");
    expect(await orders.lookup("VB-ABC", "someone@example.com")).toBeNull();
    expect(await orders.lookup("VB-NOPE", "deniz@example.com")).toBeNull();
  });

  it("lists newest first with status, date, text and email filters and cursors", async () => {
    const orders = createOrderRepo(memoryStore());
    for (let i = 0; i < 12; i++) {
      const s = snap(`VB-${String(i).padStart(2, "0")}`, `2026-12-${String(i + 1).padStart(2, "0")}T10:00:00.000Z`, i % 3 === 0 ? "ayse@example.com" : "deniz@example.com", i % 3 === 0 ? "Ayşe" : "Deniz");
      if (i % 2) await orders.recordPayment(paid(s));
      else await orders.createPending(s);
    }
    expect((await orders.list({ limit: 3 })).items.map((o) => o.id)).toEqual(["VB-11", "VB-10", "VB-09"]);
    const page1 = await orders.list({ status: "paid", limit: 4 });
    expect(page1.items.map((o) => o.id)).toEqual(["VB-11", "VB-09", "VB-07", "VB-05"]);
    const page2 = await orders.list({ status: "paid", limit: 4, cursor: page1.cursor });
    expect(page2.items.map((o) => o.id)).toEqual(["VB-03", "VB-01"]);
    expect(page2.cursor).toBeUndefined();
    expect((await orders.list({ from: "2026-12-03T00:00:00Z", to: "2026-12-05T00:00:00Z" })).items.map((o) => o.id)).toEqual(["VB-03", "VB-02"]);
    expect((await orders.list({ q: "AYŞE" })).items.map((o) => o.id)).toEqual(["VB-09", "VB-06", "VB-03", "VB-00"]);
    expect((await orders.list({ q: "ayse@example.com", status: "paid" })).items.map((o) => o.id)).toEqual(["VB-09", "VB-03"]);
    expect((await orders.byEmail("AYSE@example.com")).length).toBe(4);
    // Status changes reach the index.
    await orders.transition("VB-11", "processing");
    expect((await orders.list({ status: "processing" })).items.map((o) => o.id)).toEqual(["VB-11"]);
  });

  it("cancelStale cancels abandoned pending orders; reindex repairs the indexes", async () => {
    const store = memoryStore();
    const orders = createOrderRepo(store);
    await orders.createPending(snap("VB-OLD", "2026-12-01T10:00:00.000Z"));
    await orders.createPending(snap("VB-NEW", "2026-12-05T10:00:00.000Z"));
    await orders.recordPayment(paid(snap("VB-PAID", "2026-12-01T09:00:00.000Z")));
    expect(await orders.cancelStale(new Date("2026-12-03T00:00:00Z"))).toEqual(["VB-OLD"]);
    // Simulate a crash that lost an index write and left a stray one.
    await store.delete("orders_by_time", "2026-12-05T10:00:00.000Z|VB-NEW");
    await store.put("orders_by_time", "2026-01-01T00:00:00.000Z|GHOST", { id: "GHOST" });
    expect(await orders.reindex()).toBe(3);
    expect((await orders.list()).items.map((o) => [o.id, o.status])).toEqual([
      ["VB-NEW", "pending_payment"],
      ["VB-OLD", "cancelled"],
      ["VB-PAID", "paid"],
    ]);
  });

  it("dataOrderStore implements OrderStore with expiry and a once-only paid marker", async () => {
    let t = 1_000_000;
    const os = dataOrderStore(memoryStore(), { now: () => t });
    const s = snap("VB1", "2026-12-01T10:00:00.000Z");
    await os.put("VB1", s, 60);
    expect((await os.get("VB1"))?.id).toBe("VB1");
    const marks = await Promise.all([os.markPaid("VB1"), os.markPaid("VB1"), os.markPaid("VB1")]);
    expect(marks.filter(Boolean)).toHaveLength(1);
    t += 61_000;
    expect(await os.get("VB1")).toBeNull();
    expect(await os.markPaid("VB1")).toBe(false);
    t += 31 * 24 * 3600 * 1000;
    expect(await os.markPaid("VB1")).toBe(true); // marker expired
    await os.put("VB2", s, 60);
    await os.delete("VB2");
    expect(await os.get("VB2")).toBeNull();
  });
});

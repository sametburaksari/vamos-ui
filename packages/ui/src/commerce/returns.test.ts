import fc from "fast-check";
import { memoryStore } from "../data/memory";
import { createInventory } from "./inventory";
import type { PaidOrder } from "./order";
import { createOrderRepo } from "./orders";
import type { Quote } from "./pricing";
import { allocateDiscount, chargedPerLine, createReturnRepo, refundForReturn, unitShareRefund, type ReturnRequest } from "./returns";

const quote: Quote = {
  currency: "TRY",
  lines: [
    { productId: "mug", sku: "MUG", name: "Mug", category: "Kitchen", itemType: "PHYSICAL", unit: 333_33, qty: 3, total: 999_99, discount: 100_00, vatRate: 20, vat: 150_00 },
    { productId: "bowl", sku: "BOWL", name: "Bowl", category: "Kitchen", itemType: "PHYSICAL", unit: 100_01, qty: 1, total: 100_01, discount: 10_00, vatRate: 20, vat: 15_00 },
  ],
  subtotal: 1100_00,
  discount: 110_00,
  coupon: { code: "TEN", kind: "percent" },
  shipping: 59_90,
  shippingLabel: "Shipping",
  vatByRate: { "20": 165_00 },
  vat: 165_00,
  total: 1049_90,
  physical: true,
};

const paidOrder = (id: string): PaidOrder => ({
  v: 1,
  id,
  createdAt: "2026-12-01T10:00:00.000Z",
  locale: "en",
  quote,
  buyer: { name: "Deniz", surname: "Kaya", email: "deniz@example.com", phone: "05320000000", address: "Rıhtım Caddesi 14", city: "İstanbul" },
  paidAt: "2026-12-01T10:00:00.000Z",
  provider: "paytr",
});

describe("refund arithmetic", () => {
  it("allocateDiscount is exact and deterministic (largest remainder, ties to the lower index)", () => {
    expect(allocateDiscount([100, 100, 100], 100)).toEqual([34, 33, 33]);
    expect(allocateDiscount([1, 2, 3], 0)).toEqual([0, 0, 0]);
    expect(allocateDiscount([999_99, 100_01], 110_00)).toEqual([100_00, 10_00]);
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 10_000_000 }), { minLength: 1, maxLength: 30 }), fc.integer({ min: 0, max: 1_000_000 }), (totals, d) => {
        const shares = allocateDiscount(totals, d);
        return shares.reduce((s, x) => s + x, 0) === d && shares.every((x) => x >= 0) && JSON.stringify(shares) === JSON.stringify(allocateDiscount(totals, d));
      }),
    );
  });

  it("chargedPerLine uses the quote's shares, or re-allocates for quotes without them", () => {
    expect(chargedPerLine(quote)).toEqual([899_99, 90_01]);
    const old = { ...quote, lines: quote.lines.map((l) => ({ ...l, discount: 0 })) };
    expect(chargedPerLine(old).reduce((s, x) => s + x, 0)).toBe(1100_00 - 110_00);
  });

  it("unit shares add up to the line's charge whatever the return sequence", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 5_000_000 }), fc.array(fc.integer({ min: 1, max: 5 }), { minLength: 1, maxLength: 10 }), (charged, parts) => {
        const qty = parts.reduce((s, p) => s + p, 0);
        let already = 0;
        let sum = 0;
        for (const p of parts) {
          sum += unitShareRefund(charged, qty, already, p);
          already += p;
        }
        return sum === charged;
      }),
    );
  });

  it("refundForReturn: goods per unit, shipping only on the full return by default, never the COD fee", () => {
    expect(refundForReturn(quote, [{ lineIndex: 0, qty: 1 }])).toEqual({ goods: 299_99, shipping: 0, total: 299_99 });
    const prev = [{ lineIndex: 0, qty: 1 }];
    expect(refundForReturn(quote, [{ lineIndex: 0, qty: 2 }, { lineIndex: 1, qty: 1 }], { previous: prev })).toEqual({ goods: 600_00 + 90_01, shipping: 59_90, total: 749_91 });
    expect(refundForReturn(quote, [{ lineIndex: 1, qty: 1 }], { shippingRule: "always" }).shipping).toBe(59_90);
    expect(refundForReturn(quote, [{ lineIndex: 0, qty: 3 }, { lineIndex: 1, qty: 1 }], { shippingRule: "never" }).total).toBe(990_00);
    expect(refundForReturn({ ...quote, shipping: 99_80, codFee: 39_90 }, [{ lineIndex: 0, qty: 3 }, { lineIndex: 1, qty: 1 }]).shipping).toBe(59_90);
    expect(() => refundForReturn(quote, [{ lineIndex: 7, qty: 1 }])).toThrow();
  });
});

describe("returns", () => {
  const setup = async (status: "delivered" | "paid" = "delivered") => {
    let t = Date.parse("2026-12-02T10:00:00Z");
    const clock = { now: () => new Date(t), advanceDays: (d: number) => void (t += d * 86_400_000) };
    const store = memoryStore();
    const inventory = createInventory(store, { now: clock.now });
    await inventory.set("MUG", { onHand: 0 });
    const orders = createOrderRepo(store, { now: clock.now });
    const events: string[] = [];
    const returns = createReturnRepo(store, { orders, inventory, now: clock.now, onEvent: (r: ReturnRequest, o) => void events.push(`${r.status}:${o.status}`) });
    await orders.recordPayment(paidOrder("VB-1"));
    if (status === "delivered") {
      await orders.setTracking("VB-1", { carrier: "yurtici", number: "111" });
      await orders.transition("VB-1", "delivered");
    }
    return { store, inventory, orders, returns, clock, events };
  };

  it("request → approve → receive (restock) → refunded, with the order following", async () => {
    const { orders, returns, inventory, events } = await setup();
    const r = await returns.request({ orderNumber: "VB-1", email: "DENIZ@example.com", lines: [{ lineIndex: 0, qty: 2 }], reason: "too big" });
    if (!r.ok) throw new Error(r.code);
    expect((await orders.get("VB-1"))!.status).toBe("return_requested");
    const approved = await returns.approve(r.ret.id, { by: "ops@example.com" });
    expect(approved.refundAmount).toBe(599_99); // two of three units of a line charged 899.99: floor(89999 × 2 / 3)
    const received = await returns.receive(r.ret.id);
    expect(received.restocked).toBe(true);
    expect((await inventory.get("MUG"))!.onHand).toBe(2);
    expect((await orders.get("VB-1"))!.status).toBe("returned");
    const refunded = await returns.markRefunded(r.ret.id, { ref: "RET1" });
    expect(refunded.status).toBe("refunded");
    const order = (await orders.get("VB-1"))!;
    expect([order.status, order.refunded]).toEqual(["partially_refunded", approved.refundAmount]);
    expect(await returns.markRefunded(r.ret.id)).toMatchObject({ status: "refunded" }); // idempotent
    expect((await orders.get("VB-1"))!.refunds).toHaveLength(1);
    expect(events).toEqual(["requested:return_requested", "approved:return_requested", "received:returned", "refunded:partially_refunded"]);
    expect((await returns.list()).map((x) => x.id)).toEqual([r.ret.id]);
  });

  it("rejects requests with a wrong email, before delivery, after 14 days, or for more than was bought", async () => {
    const { returns, clock } = await setup();
    const base = { orderNumber: "VB-1", email: "deniz@example.com", reason: "changed my mind" };
    expect(await returns.request({ ...base, email: "x@example.com", lines: [{ lineIndex: 0, qty: 1 }] })).toEqual({ ok: false, code: "not-found" });
    expect(await returns.request({ ...base, lines: [{ lineIndex: 0, qty: 4 }] })).toEqual({ ok: false, code: "nothing-left" });
    expect(await returns.request({ ...base, lines: [{ lineIndex: 9, qty: 1 }] })).toEqual({ ok: false, code: "bad-lines" });
    expect(await returns.request({ ...base, lines: [] })).toEqual({ ok: false, code: "bad-lines" });
    const first = await returns.request({ ...base, lines: [{ lineIndex: 0, qty: 2 }] });
    expect(first.ok).toBe(true);
    expect(await returns.request({ ...base, lines: [{ lineIndex: 0, qty: 2 }] })).toEqual({ ok: false, code: "nothing-left" });
    clock.advanceDays(14.01);
    expect(await returns.request({ ...base, lines: [{ lineIndex: 1, qty: 1 }] })).toEqual({ ok: false, code: "window-closed" });
    const undelivered = await setup("paid");
    expect(await undelivered.returns.request({ ...base, lines: [{ lineIndex: 0, qty: 1 }] })).toEqual({ ok: false, code: "not-delivered" });
  });

  it("a rejected return frees its quantities and puts the order back to delivered", async () => {
    const { returns, orders } = await setup();
    const r = await returns.request({ orderNumber: "VB-1", email: "deniz@example.com", lines: [{ lineIndex: 0, qty: 3 }, { lineIndex: 1, qty: 1 }], reason: "damaged" });
    if (!r.ok) throw new Error(r.code);
    await returns.reject(r.ret.id, { message: "Used item" });
    expect((await orders.get("VB-1"))!.status).toBe("delivered");
    await expect(returns.receive(r.ret.id)).rejects.toThrow(/cannot go/);
    const again = await returns.request({ orderNumber: "VB-1", email: "deniz@example.com", lines: [{ lineIndex: 0, qty: 3 }, { lineIndex: 1, qty: 1 }], reason: "damaged" });
    if (!again.ok) throw new Error(again.code);
    const approved = await returns.approve(again.ret.id);
    // The whole order: every line's charge plus the shipping.
    expect(approved.refundAmount).toBe(quote.total);
    await returns.markRefunded(again.ret.id);
    expect((await orders.get("VB-1"))!.status).toBe("refunded");
  });
});

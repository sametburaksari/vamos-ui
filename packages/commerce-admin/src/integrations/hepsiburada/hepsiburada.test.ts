import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { createOrderRepo } from "@vamos-ui/react/commerce/server";
import { syncMarketplaceOrders } from "../shared/marketplace";
import { hepsiburada, hepsiburadaEnv, type HepsiburadaOptions } from "./adapter";
import { hepsiburadaDateParam, mapOrders, parseHepsiburadaDate } from "./mapping";
import { createHepsiburadaSandbox } from "./sandbox";

const NOW = new Date("2026-12-07T09:00:00Z");
const DAY = 86_400_000;
const MERCHANT = "00000000-0000-4000-8000-000000000001";

function setup(extra: Partial<HepsiburadaOptions> = {}) {
  const sb = createHepsiburadaSandbox({ now: NOW });
  const uploads: string[] = [];
  const adapter = hepsiburada({ merchantId: MERCHANT, username: "test-user", password: "test-password", fetch: sb.fetch, now: () => NOW, retry: { sleep: async () => {} }, onUpload: (id) => void uploads.push(id), ...extra });
  return { sb, adapter, uploads };
}

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("hepsiburada", () => {
  it("parses and writes Istanbul dates", () => {
    expect(parseHepsiburadaDate("2026-12-07T12:00:00")).toBe(Date.parse("2026-12-07T09:00:00Z"));
    expect(parseHepsiburadaDate("2026-12-07T12:00:00+03:00")).toBe(Date.parse("2026-12-07T09:00:00Z"));
    expect(hepsiburadaDateParam(Date.parse("2026-12-07T09:00:00Z"))).toBe("2026-12-07 12:00");
  });

  it("pulls every order once across the five lists, oldest first", async () => {
    const { sb, adapter } = setup();
    const orders = await collect(adapter.pullOrders({ since: new Date(NOW.getTime() - 40 * DAY).toISOString() }));
    expect(orders).toHaveLength(sb.orders.length);
    const times = orders.map((o) => o.updatedAt);
    expect([...times].sort()).toEqual(times);
    const shipped = sb.orders.find((o) => o.state === "shipped")!;
    const mapped = orders.find((o) => o.externalId === shipped.orderNumber)!;
    expect(mapped).toMatchObject({ status: "shipped", tracking: { carrier: "hepsijet", number: `HJ${shipped.orderNumber}` } });
    expect(mapped.order.id).toBe(`HB-${shipped.orderNumber}`);
    const expected = shipped.lines.reduce((s, l) => s + Math.round(l.totalPrice!.amount * 100), 0);
    expect(mapped.order.quote.total).toBe(expected);
    expect(mapped.order.buyer.email).toMatch(/@example\.com$/);
    expect(orders.find((o) => o.externalId === sb.orders.find((x) => x.state === "cancelled")!.orderNumber)!.status).toBe("cancelled");
  });

  it("lets a later list win when a line appears twice", () => {
    const line = { id: "l1", orderNumber: "1", orderDate: "2026-12-01T10:00:00", quantity: 1, price: { amount: 10 }, totalPrice: { amount: 10 } };
    const [o] = mapOrders([
      { line, status: "Open", rank: 0 },
      { line, status: "Delivered", rank: 3, trackingNumber: "T1", cargoCompany: "Aras Kargo" },
    ]);
    expect(o).toMatchObject({ status: "delivered", tracking: { carrier: "aras", number: "T1" } });
    expect(o!.order.quote.lines).toHaveLength(1);
  });

  it("syncs into the order repo idempotently", async () => {
    const { sb, adapter } = setup();
    const repo = createOrderRepo(memoryStore(), { now: () => NOW });
    const since = new Date(NOW.getTime() - 40 * DAY).toISOString();
    const r1 = await syncMarketplaceOrders({ adapter, orders: repo, since });
    expect(r1).toMatchObject({ created: sb.orders.length, errors: [] });
    const r2 = await syncMarketplaceOrders({ adapter, orders: repo, since });
    expect(r2).toMatchObject({ created: 0, updated: 0 });
    const delivered = sb.orders.find((o) => o.state === "delivered")!;
    expect((await repo.get(`HB-${delivered.orderNumber}`))!.status).toBe("delivered");
  });

  it("uploads stock and prices for mapped and looked-up SKUs", async () => {
    const { sb, adapter, uploads } = setup();
    const [a, b] = sb.listings;
    await adapter.saveMappings([{ sku: "MY-TOWEL", externalId: a!.hepsiburadaSku, quantityCap: 4 }]);
    expect(await adapter.pushStock([{ sku: "MY-TOWEL", quantity: 9 }, { sku: b!.merchantSku, quantity: 2 }, { sku: "NOPE", quantity: 1 }])).toEqual([{ sku: "NOPE", error: "no Hepsiburada listing for this SKU" }]);
    expect(sb.listings[0]!.availableStock).toBe(4);
    expect(sb.listings[1]!.availableStock).toBe(2);
    expect(await adapter.pushPrices([{ sku: "MY-TOWEL", price: 199_90, listPrice: 249_90 }, { sku: b!.merchantSku, price: 0 }])).toEqual([{ sku: b!.merchantSku, error: "price must be positive minor units" }]);
    expect(sb.listings[0]!.price).toBe(199.9);
    expect(uploads).toHaveLength(2);
    expect(sb.uploads[0]!.items[0]).toEqual({ hepsiburadaSku: a!.hepsiburadaSku, merchantSku: "MY-TOWEL", availableStock: 4 });
  });

  it("lists listings and finds one by SKU", async () => {
    const { sb, adapter } = setup();
    expect(await adapter.listListings()).toHaveLength(sb.listings.length);
    expect(await adapter.findListing(sb.listings[2]!.merchantSku)).toMatchObject({ externalId: sb.listings[2]!.hepsiburadaSku });
    expect(await adapter.findListing("NOPE")).toBeNull();
  });

  it("maps auth errors and checks its configuration", async () => {
    const { adapter } = setup({ password: "invalid" });
    await expect(adapter.listListings()).rejects.toMatchObject({ code: "auth_invalid", provider: "hepsiburada" });
    expect(() => hepsiburada({ merchantId: "abc", username: "u", password: "p" })).toThrow(/HEPSIBURADA_MERCHANT_ID/);
    expect(hepsiburadaEnv({ HEPSIBURADA_MERCHANT_ID: MERCHANT, HEPSIBURADA_USERNAME: "u", HEPSIBURADA_PASSWORD: "p", HEPSIBURADA_MODE: "test" })).toEqual({ merchantId: MERCHANT, username: "u", password: "p", environment: "test" });
  });
});

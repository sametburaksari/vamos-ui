import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { createInventory, createOrderRepo } from "@vamos-ui/react/commerce/server";
import { autoMap, syncMarketplaceOrders } from "../shared/marketplace";
import { IntegrationError } from "../shared/errors";
import { trendyol, trendyolEnv, type TrendyolOptions } from "./adapter";
import { createTrendyolSandbox } from "./sandbox";

const NOW = new Date("2026-12-07T09:00:00Z");
const DAY = 86_400_000;

function setup(extra: Partial<TrendyolOptions> = {}) {
  const sb = createTrendyolSandbox({ now: NOW });
  const batches: string[] = [];
  const adapter = trendyol({
    sellerId: "100001",
    apiKey: "test-key",
    apiSecret: "test-secret",
    fetch: sb.fetch,
    now: () => NOW,
    retry: { sleep: async () => {} },
    onBatch: (id) => void batches.push(id),
    ...extra,
  });
  return { sb, adapter, batches };
}

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of it) out.push(x);
  return out;
}

describe("trendyol", () => {
  it("pulls packages in two-week windows, oldest first, skipping Awaiting", async () => {
    const { sb, adapter } = setup();
    const orders = await collect(adapter.pullOrders({ since: new Date(NOW.getTime() - 40 * DAY).toISOString() }));
    expect(orders).toHaveLength(sb.orders.length - 1);
    expect(orders.map((o) => o.externalStatus)).not.toContain("Awaiting");
    const times = orders.map((o) => o.updatedAt);
    expect([...times].sort()).toEqual(times);
    const windows = sb.calls.filter((c) => c.path.endsWith("/orders"));
    expect(windows.length).toBeGreaterThanOrEqual(3);
    for (const w of windows) expect(Number(w.query.endDate) - Number(w.query.startDate)).toBeLessThanOrEqual(14 * DAY);
    const first = orders[0]!;
    const pkg = sb.orders.find((p) => String(p.id) === first.externalId)!;
    expect(first.order.id).toBe(`TY-${pkg.id}`);
    expect(first.order.quote.total).toBe(Math.round(pkg.totalPrice * 100));
    expect(first.order.provider).toBe("trendyol");
  });

  it("syncs into the order repo idempotently and follows status changes", async () => {
    const { sb, adapter } = setup();
    const store = memoryStore();
    const repo = createOrderRepo(store, { now: () => NOW });
    const inventory = createInventory(store, { now: () => NOW });
    const since = new Date(NOW.getTime() - 40 * DAY).toISOString();
    const r1 = await syncMarketplaceOrders({ adapter, orders: repo, inventory, since });
    expect(r1.errors).toEqual([]);
    expect(r1.created).toBe(sb.orders.length - 1);
    const delivered = sb.orders.find((p) => p.status === "Delivered")!;
    const stored = (await repo.get(`TY-${delivered.id}`))!;
    expect(stored.status).toBe("delivered");
    expect(stored.tracking).toMatchObject({ number: String(delivered.cargoTrackingNumber) });
    expect((await repo.get(`TY-${sb.orders.find((p) => p.status === "Returned")!.id}`))!.status).toBe("returned");
    expect((await repo.get(`TY-${sb.orders.find((p) => p.status === "UnSupplied")!.id}`))!.status).toBe("cancelled");
    const sku = delivered.lines[0]!.merchantSku!;
    expect((await inventory.get(sku))!.onHand).toBeLessThan(0);

    const r2 = await syncMarketplaceOrders({ adapter, orders: repo, inventory, since });
    expect(r2).toMatchObject({ created: 0, updated: 0, errors: [] });

    const created = sb.orders.find((p) => p.status === "Created")!;
    created.status = "Shipped";
    created.cargoTrackingNumber = 7_339_999_999;
    created.cargoProviderName = "Yurtiçi Kargo";
    created.lastModifiedDate = NOW.getTime() - 1000;
    const r3 = await syncMarketplaceOrders({ adapter, orders: repo, since: r2.newest ?? since });
    expect(r3.updated).toBeGreaterThanOrEqual(1);
    expect((await repo.get(`TY-${created.id}`))!).toMatchObject({ status: "shipped", tracking: { carrier: "yurtici", number: "7339999999" } });
  });

  it("pushes stock through mappings, stock-code lookup and quantity caps", async () => {
    const { sb, adapter, batches } = setup();
    const [a, b] = sb.products;
    await adapter.saveMappings([{ sku: "STORE-A", externalId: a!.barcode, quantityCap: 5 }]);
    const errors = await adapter.pushStock([
      { sku: "STORE-A", quantity: 12 },
      { sku: b!.stockCode!, quantity: 3 },
      { sku: "NOPE", quantity: 1 },
      { sku: b!.stockCode!, quantity: 30_000 },
    ]);
    expect(errors).toEqual([
      { sku: "NOPE", error: "no Trendyol listing for this SKU" },
      { sku: b!.stockCode!, error: "quantity must be 0-20000" },
    ]);
    expect(batches).toHaveLength(1);
    expect(sb.products[0]!.quantity).toBe(5);
    expect(sb.products[1]!.quantity).toBe(3);
  });

  it("pushes prices with list price = sale price when there is no strike-through", async () => {
    const { sb, adapter } = setup();
    const [a, b] = sb.products;
    await adapter.saveMappings([{ sku: "STORE-B", externalId: b!.barcode, price: 199_90 }]);
    const errors = await adapter.pushPrices([
      { sku: a!.stockCode!, price: 229_90, listPrice: 279_90 },
      { sku: "STORE-B", price: 150_00 },
      { sku: a!.stockCode!, price: 300_00, listPrice: 200_00 },
    ]);
    expect(errors).toEqual([{ sku: a!.stockCode!, error: "sale price cannot exceed the list price" }]);
    expect(sb.products[0]).toMatchObject({ salePrice: 229.9, listPrice: 279.9 });
    expect(sb.products[1]).toMatchObject({ salePrice: 199.9, listPrice: 199.9 });
  });

  it("lists listings and auto-maps store products by barcode and SKU", async () => {
    const { sb, adapter } = setup();
    const listings = await adapter.listListings();
    expect(listings).toHaveLength(sb.products.length);
    const [a, b] = sb.products;
    const result = autoMap(listings, [
      { sku: "MY-MUG", barcode: a!.barcode, variants: [] },
      { sku: undefined, variants: [{ id: "v1", sku: b!.stockCode!, options: {} }, { id: "v2", sku: "LOCAL-ONLY", options: {} }] },
    ]);
    expect(result.mappings).toEqual([
      { sku: "MY-MUG", externalId: a!.barcode },
      { sku: b!.stockCode!, externalId: b!.barcode },
    ]);
    expect(result.unmatchedSkus).toEqual(["LOCAL-ONLY"]);
    expect(await adapter.findListing(b!.stockCode!)).toMatchObject({ externalId: b!.barcode });
  });

  it("retries 429 and maps 401 to auth_invalid without leaking the secret", async () => {
    const { sb, adapter } = setup();
    sb.failNext("/products", 429, 1, { "retry-after": "0" });
    expect((await adapter.listListings()).length).toBeGreaterThan(0);
    const bad = setup({ apiSecret: "invalid-secret" }).adapter;
    const err = await bad.listListings().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IntegrationError);
    expect(err).toMatchObject({ code: "auth_invalid", status: 401 });
    expect(String((err as Error).message)).not.toContain("invalid-secret");
  });

  it("needs credentials and reads env names", () => {
    expect(() => trendyol({ sellerId: "", apiKey: "k", apiSecret: "s" })).toThrow(/TRENDYOL_SELLER_ID/);
    expect(trendyolEnv({ TRENDYOL_SELLER_ID: "1", TRENDYOL_API_KEY: "k", TRENDYOL_API_SECRET: "s" })).toEqual({ sellerId: "1", apiKey: "k", apiSecret: "s" });
  });
});

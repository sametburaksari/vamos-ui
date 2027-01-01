// End to end: builder's admin API with the commerce extension, memoryStore and real Requests.
import { describe, expect, it } from "vitest";
import { priceCart } from "@vamos-ui/react/commerce";
import { createInventory, createOrderRepo, type InvoiceProvider, type IssuedInvoice, type MarketplaceAdapter, type StoredOrder } from "@vamos-ui/react/commerce/server";
import { adminHarness, failOf, paidOrder, tokenFrom, ORIGIN, BASE } from "../test-fixtures";
import { commerceAdmin, type CommerceAdminOptions } from "./extension";
import { storeCatalog } from "./config";
import type { PaymentRefunder } from "./refunders";

const CRON = "cron-secret-cron-secret-0123";

function fakeRefunder(provider = "iyzico", o: { fail?: boolean; slow?: boolean } = {}) {
  const calls: { kind: "refund" | "cancel"; order: string; amount?: number }[] = [];
  const r: PaymentRefunder = {
    provider,
    async refund({ order, amount }) {
      calls.push({ kind: "refund", order: order.id, amount });
      if (o.slow) await new Promise((r) => setTimeout(r, 25));
      return o.fail ? { ok: false, error: "Insufficient balance" } : { ok: true, ref: `ref-${calls.length}` };
    },
    async cancel({ order }) {
      calls.push({ kind: "cancel", order: order.id });
      if (o.slow) await new Promise((r) => setTimeout(r, 25));
      return { ok: true, ref: `void-${order.id}` };
    },
  };
  return { r, calls };
}

async function boot(extra: Partial<CommerceAdminOptions> = {}) {
  const refunder = fakeRefunder();
  const sent: { to: string; subject: string }[] = [];
  const env = adminHarness((now) => [commerceAdmin({ now, cronSecret: CRON, refunders: [refunder.r], mail: { send: async (m) => void sent.push({ to: m.to, subject: m.subject }), siteName: "Linden Goods" }, ...extra })]);
  const { client, fetch } = env.browser();
  await client.setup({ email: "owner@shop.example", name: "Deniz Aksoy", password: "correct horse battery", siteName: "Linden Goods" });
  return { ...env, client, fetch, refunder, sent };
}

/** A product with a size × colour matrix, stock on every SKU. */
async function seedProduct(client: Awaited<ReturnType<typeof boot>>["client"]) {
  const created = await client.request<{ product: { id: string; variants: { id: string; sku: string }[] }; version: number }>("POST", "/commerce/products", {
    name: "Linen shirt",
    price: 899_90,
    status: "active",
    categories: ["Shirts"],
    options: [
      { name: "Size", values: ["S", "M"] },
      { name: "Colour", values: ["Sand", "Ink"] },
    ],
    variants: [
      { sku: "SHIRT-S-SAND", options: { Size: "S", Colour: "Sand" } },
      { sku: "SHIRT-M-SAND", options: { Size: "M", Colour: "Sand" } },
      { sku: "SHIRT-S-INK", options: { Size: "S", Colour: "Ink" }, price: 949_90 },
      { sku: "SHIRT-M-INK", options: { Size: "M", Colour: "Ink" }, price: 949_90 },
    ],
  });
  for (const v of created.product.variants) await client.request("PUT", `/commerce/inventory/${encodeURIComponent(v.sku)}`, { onHand: 5, lowStockAt: 2 });
  return created.product;
}

describe("commerceAdmin API", () => {
  it("products, stock, a paid order, statuses, tracking, return and refunds", async () => {
    const env = await boot();
    const { client, store } = env;
    const session = await client.session();
    expect(session.nav.map((n) => n.id)).toEqual(expect.arrayContaining(["commerce.overview", "commerce.orders", "commerce.settings"]));
    expect(session.permissions).toContain("*");

    const product = await seedProduct(client);
    const got = await client.request<{ product: { variants: unknown[] }; version: number; stock: Record<string, { onHand: number } | null> }>("GET", `/commerce/products/${product.id}`);
    expect(got.product.variants).toHaveLength(4);
    expect(got.stock["SHIRT-M-INK"]?.onHand).toBe(5);
    // Stale edits are refused; a fresh one goes through.
    await client.request("PATCH", `/commerce/products/${product.id}`, { description: "Washed linen.", baseVersion: got.version });
    expect(await failOf(client.request("PATCH", `/commerce/products/${product.id}`, { description: "Old copy", baseVersion: got.version }))).toMatchObject({ status: 409, code: "conflict" });
    expect(await failOf(client.request("POST", "/commerce/products", { name: "Copy", price: 100_00, variants: [{ sku: "SHIRT-S-SAND", options: {} }] }))).toMatchObject({ status: 409 });
    expect(await failOf(client.request("POST", "/commerce/products", { name: "", price: -1 }))).toMatchObject({ status: 400, code: "validation_failed" });
    const list = await client.request<{ id: string; stock: number | null; variants: number }[]>("GET", "/commerce/products?q=linen");
    expect(list).toEqual([expect.objectContaining({ id: product.id, stock: 20, variants: 4 })]);

    // Manual stock adjustment with a ledger entry.
    await client.request("POST", "/commerce/inventory/SHIRT-S-SAND/adjust", { delta: -1, reason: "damage" });
    const ledger = await client.request<{ level: { onHand: number }; movements: { reason: string; by?: string }[]; owner: { name: string } }>("GET", "/commerce/inventory/SHIRT-S-SAND");
    expect(ledger.level.onHand).toBe(4);
    expect(ledger.movements[0]).toMatchObject({ reason: "damage", by: "owner@shop.example" });
    expect(ledger.owner.name).toBe("Linen shirt");

    // The storefront prices from the same store; a paid order comes in through the store-core repos.
    const catalog = await storeCatalog(store);
    const priced = priceCart(catalog, [
      { productId: product.id, variantId: product.variants[0]!.id, qty: 2 },
      { productId: product.id, variantId: product.variants[2]!.id, qty: 1 },
    ]);
    if (!priced.ok) throw new Error("priceCart failed");
    const inventory = createInventory(store, { now: env.now });
    const orders = createOrderRepo(store, { now: env.now });
    await inventory.reserve([{ sku: "SHIRT-S-SAND", qty: 2 }, { sku: "SHIRT-S-INK", qty: 1 }], "ORD-1", 900);
    await orders.recordPayment(paidOrder("ORD-1", priced.quote, env.now().toISOString()));
    await inventory.commit("ORD-1");
    expect((await inventory.get("SHIRT-S-SAND"))?.onHand).toBe(2);

    // List, filter and search.
    const byStatus = await client.request<{ items: { id: string }[] }>("GET", "/commerce/orders?status=paid,processing");
    expect(byStatus.items.map((o) => o.id)).toEqual(["ORD-1"]);
    expect((await client.request<{ items: unknown[] }>("GET", "/commerce/orders?status=shipped")).items).toEqual([]);
    expect((await client.request<{ items: unknown[] }>("GET", "/commerce/orders?q=ada.yilmaz@example.com")).items).toHaveLength(1);

    const detail = await client.request<{ transitions: string[]; refundable: number; refund: { available: boolean; cancel: boolean }; version: number }>("GET", "/commerce/orders/ORD-1");
    expect(detail.transitions).toContain("processing");
    expect(detail.refundable).toBe(priced.quote.total);
    expect(detail.refund).toEqual({ provider: "iyzico", available: true, cancel: true });

    await client.request("POST", "/commerce/orders/ORD-1/status", { to: "processing", baseVersion: detail.version });
    expect(await failOf(client.request("POST", "/commerce/orders/ORD-1/status", { to: "processing", baseVersion: detail.version }))).toMatchObject({ status: 409 });
    expect(await failOf(client.request("POST", "/commerce/orders/ORD-1/status", { to: "delivered" }))).toMatchObject({ status: 409, code: "conflict" });
    await client.request("POST", "/commerce/orders/ORD-1/notes", { text: "Gift wrap requested." });
    const shipped = await client.request<{ order: StoredOrder }>("POST", "/commerce/orders/ORD-1/tracking", { carrier: "yurtici", number: "123456789012" });
    expect(shipped.order.status).toBe("shipped");
    expect(shipped.order.tracking?.url).toBe("https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=123456789012");
    expect(env.sent.map((m) => m.subject)).toEqual(expect.arrayContaining([expect.stringMatching(/kargoya verildi/)]));
    await client.request("POST", "/commerce/orders/ORD-1/status", { to: "delivered" });

    // Packing slip and receipt are printable HTML; the CSV export is a download.
    const slip = await env.fetch(`${BASE}/commerce/orders/ORD-1/packing-slip`);
    expect(slip.headers.get("content-type")).toMatch(/text\/html/);
    const slipText = await slip.text();
    expect(slipText).toContain("SHIRT-S-SAND");
    expect(slipText).not.toContain("899");
    expect(await (await env.fetch(`${BASE}/commerce/orders/ORD-1/receipt?lang=en`)).text()).toContain("This is not a tax invoice.");
    const csv = await (await env.fetch(`${BASE}/commerce/export/orders`)).text();
    expect(csv.split("\r\n")[1]).toMatch(/^ORD-1,.*,delivered,Ada Yılmaz,ada.yilmaz@example.com,/);

    // Return one shirt: approve fixes the amount, receive restocks, refund goes through the provider.
    const ret = await client.request<{ id: string; status: string }>("POST", "/commerce/returns", { orderId: "ORD-1", lines: [{ lineIndex: 0, qty: 1 }], reason: "size" });
    expect(ret.status).toBe("requested");
    expect(await failOf(client.request("POST", `/commerce/returns/${ret.id}/refund`, {}))).toMatchObject({ status: 409 });
    const approved = await client.request<{ refundAmount: number }>("POST", `/commerce/returns/${ret.id}/approve`, {});
    expect(approved.refundAmount).toBe(899_90);
    await client.request("POST", `/commerce/returns/${ret.id}/receive`, {});
    expect((await inventory.get("SHIRT-S-SAND"))?.onHand).toBe(3);
    const refunded = await client.request<{ status: string; refundRef: string }>("POST", `/commerce/returns/${ret.id}/refund`, {});
    expect(refunded).toMatchObject({ status: "refunded", refundRef: "ref-1" });
    expect(env.refunder.calls).toEqual([{ kind: "refund", order: "ORD-1", amount: 899_90 }]);
    const after = await client.request<{ order: StoredOrder; refundable: number }>("GET", "/commerce/orders/ORD-1");
    expect(after.order.status).toBe("partially_refunded");
    expect(after.refundable).toBe(priced.quote.total - 899_90);
    expect(await failOf(client.request("POST", "/commerce/orders/ORD-1/refund", { amount: after.refundable + 1 }))).toMatchObject({ status: 400 });
    await client.request("POST", "/commerce/orders/ORD-1/refund", { amount: 100_00, manual: true, ref: "bank-transfer" });
    expect(env.refunder.calls).toHaveLength(1);

    await client.request("POST", "/commerce/inventory/SHIRT-S-INK/adjust", { delta: -3, reason: "count" });
    const overview = await client.request<{ ordersToday: number; revenueToday: number; series: { revenue: number }[]; lowStock: { sku: string }[] }>("GET", "/commerce/overview");
    expect(overview.ordersToday).toBe(1);
    expect(overview.revenueToday).toBe(priced.quote.total);
    expect(overview.series).toHaveLength(14);
    expect(overview.lowStock.map((l) => l.sku)).toEqual(["SHIRT-S-INK"]);
    expect(env.errors).toEqual([]);
  });

  it("cancels a paid order: voids the payment, restocks, and refuses provider failures", async () => {
    const env = await boot();
    const product = await seedProduct(env.client);
    const catalog = await storeCatalog(env.store);
    const q = priceCart(catalog, [{ productId: product.id, variantId: product.variants[1]!.id, qty: 2 }]);
    if (!q.ok) throw new Error("price");
    const inventory = createInventory(env.store, { now: env.now });
    const orders = createOrderRepo(env.store, { now: env.now });
    await inventory.reserve([{ sku: "SHIRT-M-SAND", qty: 2 }], "ORD-2");
    await orders.recordPayment(paidOrder("ORD-2", q.quote, env.now().toISOString()));
    await inventory.commit("ORD-2");
    expect((await inventory.get("SHIRT-M-SAND"))?.onHand).toBe(3);

    const res = await env.client.request<{ order: StoredOrder }>("POST", "/commerce/orders/ORD-2/cancel", { reason: "Buyer asked" });
    expect(res.order.status).toBe("refunded");
    expect(res.order.refunds[0]).toMatchObject({ amount: q.quote.total, ref: "void-ORD-2" });
    expect(env.refunder.calls).toEqual([{ kind: "cancel", order: "ORD-2" }]);
    expect((await inventory.get("SHIRT-M-SAND"))?.onHand).toBe(5);
    expect(await failOf(env.client.request("POST", "/commerce/orders/ORD-2/cancel", {}))).toMatchObject({ status: 409 });

    // A PayTR order without a PayTR refunder: the API says so instead of pretending.
    await orders.recordPayment(paidOrder("ORD-3", q.quote, env.now().toISOString(), { provider: "paytr" }));
    expect(await failOf(env.client.request("POST", "/commerce/orders/ORD-3/refund", { amount: 1000 }))).toMatchObject({ status: 400, message: expect.stringMatching(/No refund connection/) });
  });

  it("parallel refunds, cancels and return refunds reach the provider once; a refused refund can be retried", async () => {
    const slow = fakeRefunder("iyzico", { slow: true });
    const env = await boot({ refunders: [slow.r] });
    const product = await seedProduct(env.client);
    const catalog = await storeCatalog(env.store);
    const q = priceCart(catalog, [{ productId: product.id, variantId: product.variants[1]!.id, qty: 2 }]);
    if (!q.ok) throw new Error("price");
    const inventory = createInventory(env.store, { now: env.now });
    const orders = createOrderRepo(env.store, { now: env.now });
    const pay = async (id: string) => {
      await inventory.reserve([{ sku: "SHIRT-M-SAND", qty: 2 }], id);
      await orders.recordPayment(paidOrder(id, q.quote, env.now().toISOString()));
      await inventory.commit(id);
    };
    const twice = async (path: string, body: unknown) => (await Promise.all([failOf(env.client.request("POST", path, body)), failOf(env.client.request("POST", path, body))])).map((r) => r.status).sort();

    await pay("ORD-A");
    expect(await twice("/commerce/orders/ORD-A/refund", { amount: 100_00 })).toEqual([200, 409]);
    expect(slow.calls).toEqual([{ kind: "refund", order: "ORD-A", amount: 100_00 }]);
    expect((await orders.get("ORD-A"))!).toMatchObject({ refunded: 100_00 });
    expect((await orders.get("ORD-A"))!.refundHold).toBeUndefined();

    await pay("ORD-B");
    slow.calls.length = 0;
    expect(await twice("/commerce/orders/ORD-B/cancel", {})).toEqual([200, 409]);
    expect(slow.calls).toEqual([{ kind: "cancel", order: "ORD-B" }]);
    expect((await inventory.get("SHIRT-M-SAND"))?.onHand).toBe(3); // 5 - 2 (ORD-A); ORD-B put back once

    await pay("ORD-C");
    await orders.setTracking("ORD-C", { carrier: "yurtici", number: "111" });
    await orders.transition("ORD-C", "delivered");
    const ret = await env.client.request<{ id: string }>("POST", "/commerce/returns", { orderId: "ORD-C", lines: [{ lineIndex: 0, qty: 1 }], reason: "size" });
    await env.client.request("POST", `/commerce/returns/${ret.id}/approve`, {});
    await env.client.request("POST", `/commerce/returns/${ret.id}/receive`, {});
    slow.calls.length = 0;
    await twice(`/commerce/returns/${ret.id}/refund`, {});
    expect(slow.calls).toHaveLength(1);
    expect((await orders.get("ORD-C"))!.refunds).toHaveLength(1);
    // Delivered goods are with the buyer: a partly refunded order cannot be cancelled and restocked.
    expect(await failOf(env.client.request("POST", "/commerce/orders/ORD-C/cancel", {}))).toMatchObject({ status: 409 });
    expect(slow.calls).toHaveLength(1);

    // The provider refuses: the hold is dropped, so the next attempt is not blocked.
    const down = fakeRefunder("iyzico", { fail: true });
    const env2 = await boot({ refunders: [down.r] });
    const orders2 = createOrderRepo(env2.store, { now: env2.now });
    await orders2.recordPayment(paidOrder("ORD-D", q.quote, env2.now().toISOString()));
    for (let i = 0; i < 2; i++) expect(await failOf(env2.client.request("POST", "/commerce/orders/ORD-D/refund", { amount: 10_00 }))).toMatchObject({ status: 400 });
    expect(down.calls).toHaveLength(2);
    expect((await orders2.get("ORD-D"))!).toMatchObject({ refunded: 0, status: "paid" });
  });

  it("enforces permissions: editors are refused, shop managers get the store", async () => {
    const env = await boot();
    await env.client.users.invite({ email: "editor@shop.example", name: "Ece", role: "editor" });
    await env.client.users.invite({ email: "shop@shop.example", name: "Mert", role: "shop_manager" });
    const { client: editor } = env.browser();
    await editor.acceptInvite(tokenFrom(env.mail[0]!.text), "blue river stones");
    const { client: shop } = env.browser();
    await shop.acceptInvite(tokenFrom(env.mail[1]!.text), "maple syrup pancakes");

    for (const [method, path, body] of [
      ["GET", "/commerce/orders"],
      ["GET", "/commerce/overview"],
      ["POST", "/commerce/products", { name: "X", price: 100 }],
      ["PUT", "/commerce/settings", { settings: {} }],
      ["GET", "/commerce/export/orders"],
    ] as const) {
      expect(await failOf(editor.request(method, path, body)), `${method} ${path}`).toMatchObject({ status: 403, code: "forbidden" });
    }
    expect((await editor.session()).nav.map((n) => n.id)).not.toContain("commerce.orders");

    expect(await shop.request("GET", "/commerce/orders")).toEqual({ items: [] });
    const p = await shop.request<{ product: { id: string } }>("POST", "/commerce/products", { name: "Clay cup", price: 250_00 });
    expect(p.product.id).toMatch(/^prd_/);
    expect((await shop.session()).nav.map((n) => n.id)).toEqual(expect.arrayContaining(["commerce.orders", "commerce.products", "commerce.settings"]));

    // A site can narrow the defaults.
    const narrow = adminHarness([commerceAdmin({ roles: { "commerce.settings": [], "commerce.orders": [] } })]);
    const { client: o } = narrow.browser();
    await o.setup({ email: "owner@shop.example", name: "Deniz Aksoy", password: "correct horse battery", siteName: "Linden Goods" });
    await o.users.invite({ email: "shop@shop.example", name: "Mert", role: "shop_manager" });
    const { client: s2 } = narrow.browser();
    await s2.acceptInvite(tokenFrom(narrow.mail[0]!.text), "maple syrup pancakes");
    expect(await failOf(s2.request("PUT", "/commerce/settings", { settings: {} }))).toMatchObject({ status: 403 });
    expect(await failOf(s2.request("POST", "/commerce/orders/X/notes", { text: "hi" }))).toMatchObject({ status: 403 });
    expect(await s2.request("GET", "/commerce/settings")).toMatchObject({ settings: { currency: "TRY" } });
  });

  it("settings, shipping and coupons: validated, versioned, no secrets stored", async () => {
    const env = await boot();
    const { client } = env;
    const s0 = await client.request<{ settings: { currency: string; returns: { windowDays: number } }; version: number }>("GET", "/commerce/settings");
    expect(s0).toMatchObject({ settings: { currency: "TRY", returns: { windowDays: 14 } }, version: 0 });
    const saved = await client.request<{ version: number }>("PUT", "/commerce/settings", { settings: { ...s0.settings, orderPrefix: "LG", notifications: { delivered: false } }, baseVersion: 0 });
    expect(saved.version).toBe(1);
    expect(await failOf(client.request("PUT", "/commerce/settings", { settings: s0.settings, baseVersion: 0 }))).toMatchObject({ status: 409 });
    expect(await failOf(client.request("PUT", "/commerce/settings", { settings: { ...s0.settings, iyzicoSecretKey: "sk-live-123" } }))).toMatchObject({ status: 400, code: "validation_failed" });
    const stored = JSON.stringify(await env.store.get("commerce_config", "settings"));
    expect(stored).not.toContain("sk-live");
    const meta = await client.request<Record<string, unknown>>("GET", "/commerce/meta");
    expect(JSON.stringify(meta)).not.toMatch(/secret|apiKey|password/i);
    expect(meta).toMatchObject({ refunds: [{ provider: "iyzico", cancel: true }], invoices: { configured: false }, marketplaces: [], cron: true });

    const ship = await client.request<{ version: number; config: { methods: unknown[] } }>("PUT", "/commerce/shipping", {
      config: {
        methods: [{ id: "standard", label: "Standard", rate: { kind: "desi", tiers: [{ upTo: 3, amount: 79_90 }, { upTo: 10, amount: 119_90 }] }, freeOver: 1500_00, codFee: 39_90, carrier: "aras" }],
        carriers: { enabled: ["aras", "yurtici"], custom: [{ id: "bike", name: "Bike courier", trackingUrl: "https://courier.example/t/{code}" }], default: "aras" },
      },
    });
    expect(ship.config.methods).toHaveLength(1);
    expect(await failOf(client.request("PUT", "/commerce/shipping", { config: { methods: [{ id: "x", label: "X", rate: { kind: "weight", tiers: [{ upTo: 5, amount: 1 }, { upTo: 2, amount: 2 }] } }] } }))).toMatchObject({ status: 400 });
    const meta2 = await client.request<{ carriers: { id: string }[]; defaultCarrier: string }>("GET", "/commerce/meta");
    expect(meta2.carriers.map((c) => c.id)).toEqual(["yurtici", "aras", "bike"]);
    expect(meta2.defaultCarrier).toBe("aras");

    await client.request("PUT", "/commerce/coupons/YAZ10", { code: "YAZ10", kind: "percent", value: 10, minSubtotal: 500_00 });
    await client.request("PUT", "/commerce/coupons/OLD", { code: "OLD", kind: "amount", value: 50_00, active: false });
    expect(await failOf(client.request("PUT", "/commerce/coupons/BAD", { code: "BAD", kind: "percent", value: 150 }))).toMatchObject({ status: 400 });
    // Rename keeps one record.
    await client.request("PUT", "/commerce/coupons/YAZ10", { code: "SUMMER10", kind: "percent", value: 10 });
    expect((await client.request<{ code: string }[]>("GET", "/commerce/coupons")).map((c) => c.code).sort()).toEqual(["OLD", "SUMMER10"]);
    const catalog = await storeCatalog(env.store);
    expect(catalog.coupons?.map((c) => c.code)).toEqual(["SUMMER10"]);
    expect(catalog.shippingRules?.methods[0]?.id).toBe("standard");
    await client.request("DELETE", "/commerce/coupons/OLD");
    expect(await failOf(client.request("DELETE", "/commerce/coupons/OLD"))).toMatchObject({ status: 404 });
  });

  it("cron: secret checked, stale orders cancelled, holds released, marketplaces and invoices run", async () => {
    const pulled: string[] = [];
    const pushed: { sku: string; quantity: number }[][] = [];
    const market: MarketplaceAdapter = {
      id: "bazaar",
      name: "Bazaar",
      async *pullOrders() {
        yield* pulledOrders;
      },
      async pushStock(items) {
        pushed.push(items);
        return [];
      },
      async pushPrices() {
        return [];
      },
      async listMappings() {
        return [{ sku: "SHIRT-M-INK", externalId: "B-1", quantityCap: 3 }];
      },
      async saveMappings() {},
    };
    const issued: string[] = [];
    const invoices: InvoiceProvider = {
      id: "test-earsiv",
      async issue({ order }) {
        issued.push(order.id);
        return { id: `inv-${order.id}`, number: `LGA2026${String(issued.length).padStart(9, "0")}`, kind: "e-arsiv", issuedAt: new Date().toISOString(), total: order.quote.total, status: "pending" } satisfies IssuedInvoice;
      },
      async cancel(id) {
        return { id, number: "", kind: "e-arsiv", issuedAt: "", total: 0, status: "cancelled" };
      },
      async getPdf() {
        return new TextEncoder().encode("%PDF-1.4 test");
      },
      async get(id) {
        return { id, number: "LGA2026000000001", kind: "e-arsiv", issuedAt: "", total: 0, status: "issued" };
      },
    };
    let pulledOrders: { externalId: string; marketplace: string; order: ReturnType<typeof paidOrder> }[] = [];
    const env = await boot({ marketplaces: [market], invoiceProvider: invoices });
    const product = await seedProduct(env.client);
    const catalog = await storeCatalog(env.store);
    const q = priceCart(catalog, [{ productId: product.id, variantId: product.variants[3]!.id, qty: 1 }]);
    if (!q.ok) throw new Error("price");
    const inventory = createInventory(env.store, { now: env.now });
    const orders = createOrderRepo(env.store, { now: env.now });
    await orders.createPending({ v: 1, id: "ORD-P", createdAt: env.now().toISOString(), locale: "en", quote: q.quote, buyer: paidOrder("x", q.quote, "").buyer });
    await inventory.reserve([{ sku: "SHIRT-M-INK", qty: 1 }], "ORD-P", 3600 * 5);
    pulledOrders = [{ externalId: "B-900", marketplace: "bazaar", order: paidOrder("MP-900", q.quote, env.now().toISOString()) }];

    const cron = (headers: Record<string, string>) => env.api(new Request(`${ORIGIN}/admin/api/commerce/cron`, { headers }));
    expect((await cron({})).status).toBe(401);
    expect((await cron({ "x-commerce-cron-secret": "wrong" })).status).toBe(401);
    // POST needs the CSRF header like every write; GET with a bearer token is what Vercel Cron sends.
    expect((await env.api(new Request(`${ORIGIN}/admin/api/commerce/cron`, { method: "POST", headers: { "x-commerce-cron-secret": CRON } }))).status).toBe(403);

    env.tick(4 * 3600_000); // past the 180-minute payment window
    const res = await cron({ authorization: `Bearer ${CRON}` });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { staleOrders: string[]; marketplaces: Record<string, { created: number; pushed: number }>; invoices: { issued: number } };
    expect(body.staleOrders).toEqual(["ORD-P"]);
    expect((await orders.get("ORD-P"))?.status).toBe("cancelled");
    expect((await inventory.get("SHIRT-M-INK"))?.reserved).toBe(0);
    expect(body.marketplaces.bazaar).toMatchObject({ created: 1, pushed: 1 });
    expect((await orders.get("MP-900"))?.status).toBe("paid");
    expect((await inventory.get("SHIRT-M-INK"))?.onHand).toBe(4);
    expect(pushed).toEqual([[{ sku: "SHIRT-M-INK", quantity: 3 }]]);
    expect(body.invoices.issued).toBe(0); // auto-issue is off by default

    // Pulling the same order again is harmless.
    await env.client.request("POST", "/commerce/marketplaces/bazaar/sync", {});
    expect((await inventory.get("SHIRT-M-INK"))?.onHand).toBe(4);
    const mps = await env.client.request<{ id: string; state: { created: number } }[]>("GET", "/commerce/marketplaces");
    expect(mps[0]).toMatchObject({ id: "bazaar", state: { created: 0 } });

    // Invoices: issue by hand (idempotent), PDF, then auto-issue + refresh from the cron.
    const inv = await env.client.request<IssuedInvoice>("POST", "/commerce/orders/MP-900/invoice", {});
    expect(inv.status).toBe("pending");
    expect((await env.client.request<IssuedInvoice>("POST", "/commerce/orders/MP-900/invoice", {})).id).toBe(inv.id);
    const pdf = await env.fetch(`${BASE}/commerce/orders/MP-900/invoice/pdf`);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    const s = await env.client.request<{ settings: Record<string, unknown> }>("GET", "/commerce/settings");
    await env.client.request("PUT", "/commerce/settings", { settings: { ...s.settings, invoices: { autoIssue: true } } });
    await orders.recordPayment(paidOrder("ORD-9", q.quote, env.now().toISOString()));
    env.tick(4 * 3600_000);
    const again = (await (await cron({ "x-commerce-cron-secret": CRON })).json()) as { invoices: { issued: number; refreshed: number } };
    expect(again.invoices).toMatchObject({ issued: 1, refreshed: 1 });
    expect(issued).toEqual(["MP-900", "ORD-9"]);
    const third = (await (await cron({ "x-commerce-cron-secret": CRON })).json()) as { invoices: { issued: number } };
    expect(third.invoices.issued).toBe(0);
    expect(env.errors).toEqual([]);
  });

  it("is off without a cron secret and rejects short secrets", async () => {
    const env = adminHarness([commerceAdmin()]);
    expect((await env.api(new Request(`${ORIGIN}/admin/api/commerce/cron`, { headers: { "x-commerce-cron-secret": "anything" } }))).status).toBe(404);
    expect(() => commerceAdmin({ cronSecret: "short" })).toThrow(/24 characters/);
  });

  it("nav: one localized store group, a distinct icon per item", () => {
    const fakeMarket = { id: "mkt", name: "Market" } as unknown as MarketplaceAdapter;
    const fakeInvoices = { id: "inv" } as unknown as InvoiceProvider;
    const nav = commerceAdmin({ marketplaces: [fakeMarket], invoiceProvider: fakeInvoices }).nav ?? [];
    expect(nav.map((n) => n.id)).toEqual(["overview", "orders", "products", "inventory", "returns", "coupons", "shipping", "settings", "marketplaces", "invoices"]);
    expect(nav.every((n) => n.group === "commerce")).toBe(true);
    expect(nav[0]!.groupLabel).toEqual({ en: "Store", tr: "Mağaza" });
    const icons = nav.map((n) => n.icon);
    expect(icons.every(Boolean)).toBe(true);
    expect(new Set(icons).size).toBe(icons.length);
  });
});

import { createHmac } from "node:crypto";
import { memoryStore } from "../data/memory";
import { iyzicoSignature } from "../payments/iyzico";
import { createCheckout } from "./checkout";
import { createInventory } from "./inventory";
import type { PaidOrder } from "./order";
import { createOrderRepo, dataOrderStore } from "./orders";
import { createPaytrCheckout } from "./paytr-checkout";
import type { Catalog } from "./pricing";

const IYZ = { apiKey: "sandbox-fixtureApiKey0000000000000000", secretKey: "sandbox-fixtureSecretKey000000000000" };
const SECRET = "test-order-secret-0123456789abcdefghij";
const PAYTR = { merchantId: "100000", merchantKey: "fixtureMerchantKey", merchantSalt: "fixtureMerchantSalt" };
const hmacB64 = (key: string, msg: string) => createHmac("sha256", key).update(msg, "utf8").digest("base64");

const catalog: Catalog = {
  currency: "TRY",
  shipping: { flat: 79_90, label: "Kargo" },
  products: [
    { id: "mug", name: "Mug", price: 300_00, variants: [{ id: "sand", name: "Sand", sku: "MUG-SAND" }] },
    { id: "bowl", name: "Bowl", price: 100_00 },
  ],
};
const buyer = { name: "Deniz", surname: "Kaya", email: "deniz@example.com", phone: "0532 000 00 00", address: "Rıhtım Caddesi 14 Daire 3", city: "İstanbul" };

/** iyzico fake answering signed responses; one session per test. */
function fakeIyzico(paymentStatus = "SUCCESS") {
  let conversationId = "";
  let initBody: Record<string, unknown> = {};
  const fetch = async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    if (path.endsWith("/initialize/auth/ecom")) {
      conversationId = String(body.conversationId);
      initBody = body;
      return Response.json({ status: "success", token: "tok-1", conversationId, paymentPageUrl: "https://sandbox-cpp.iyzipay.com?token=tok-1", signature: await iyzicoSignature(IYZ.secretKey, [conversationId, "tok-1"]) });
    }
    const price = String(initBody.price);
    const res = { status: "success", paymentStatus, paymentId: "pay-9", currency: "TRY", basketId: conversationId, conversationId, paidPrice: price, price, token: "tok-1", installment: 1 };
    const trim = (p: string) => p.replace(/0+$/, "").replace(/\.$/, "");
    return Response.json({ ...res, signature: await iyzicoSignature(IYZ.secretKey, [res.paymentStatus, res.paymentId, res.currency, res.basketId, res.conversationId, trim(res.paidPrice), trim(res.price), res.token]) });
  };
  return { fetch };
}

const setupDb = async () => {
  const store = memoryStore();
  const inventory = createInventory(store);
  const orders = createOrderRepo(store);
  await inventory.set("MUG-SAND", { onHand: 1 });
  return { store, inventory, orders };
};

const startReq = (body: unknown) => new Request("https://shop.test/api/checkout", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://shop.test" }, body: JSON.stringify(body) });
const cbReq = (cookie: string) => new Request("https://shop.test/api/checkout/callback", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie }, body: "token=tok-1" });
const cookiePair = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;

describe("createCheckout with inventory and orders", () => {
  it("stores a custom provider name on the paid order", async () => {
    const db = await setupDb();
    const notified: PaidOrder[] = [];
    const checkout = createCheckout({ catalog, iyzico: { ...IYZ, fetch: fakeIyzico().fetch }, orderSecret: SECRET, inventory: db.inventory, orders: db.orders, provider: "test payment", notify: (o) => void notified.push(o), log: () => {} });
    const res = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    const { order } = (await res.json()) as { order: string };
    await checkout.callback(cbReq(cookiePair(res)));
    expect((await db.orders.get(order))!).toMatchObject({ status: "paid", payment: { provider: "test payment" } });
    expect(notified[0]!.provider).toBe("test payment");
  });

  it("reserves on start, refuses when sold out, commits and stores the paid order once", async () => {
    const db = await setupDb();
    const notified: PaidOrder[] = [];
    const checkout = createCheckout({ catalog, iyzico: { ...IYZ, fetch: fakeIyzico().fetch }, orderSecret: SECRET, inventory: db.inventory, orders: db.orders, notify: (o) => void notified.push(o), log: () => {} });
    const res = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    expect(res.status).toBe(200);
    const { order } = (await res.json()) as { order: string };
    expect((await db.inventory.get("MUG-SAND"))!.reserved).toBe(1);
    expect((await db.orders.get(order))!.status).toBe("pending_payment");

    const sold = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    expect(sold.status).toBe(409);
    expect(await sold.json()).toEqual({ error: "out-of-stock", shortages: [{ sku: "MUG-SAND", requested: 1, available: 0 }] });

    const done = await checkout.callback(cbReq(cookiePair(res)));
    expect(done.headers.get("location")).toContain(`order=${order}`);
    expect(await db.inventory.get("MUG-SAND")).toMatchObject({ onHand: 0, reserved: 0 });
    expect((await db.orders.get(order))!).toMatchObject({ status: "paid", payment: { provider: "iyzico", paymentId: "pay-9" } });
    expect(notified).toHaveLength(1);
    // The same callback again with the cookie (a replay): no second notify, no second stock move.
    await checkout.callback(cbReq(cookiePair(res)));
    expect(notified).toHaveLength(1);
    expect((await db.inventory.get("MUG-SAND"))!.onHand).toBe(0);
  });

  it("a declined payment releases the stock and cancels the pending order", async () => {
    const db = await setupDb();
    const checkout = createCheckout({ catalog, iyzico: { ...IYZ, fetch: fakeIyzico("FAILURE").fetch }, orderSecret: SECRET, inventory: db.inventory, orders: db.orders, log: () => {} });
    const res = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    const { order } = (await res.json()) as { order: string };
    const done = await checkout.callback(cbReq(cookiePair(res)));
    expect(done.headers.get("location")).toContain("reason=declined");
    expect((await db.inventory.get("MUG-SAND"))!.reserved).toBe(0);
    expect((await db.orders.get(order))!.status).toBe("cancelled");
  });

  it("a paid callback without the cookie is matched with the stored order", async () => {
    const db = await setupDb();
    const notified: PaidOrder[] = [];
    const orphans: unknown[] = [];
    const checkout = createCheckout({ catalog, iyzico: { ...IYZ, fetch: fakeIyzico().fetch }, orderSecret: SECRET, inventory: db.inventory, orders: db.orders, notify: (o) => void notified.push(o), onOrphanPayment: (i) => void orphans.push(i), log: () => {} });
    const res = await checkout.start(startReq({ lines: [{ productId: "bowl", qty: 2 }], buyer }));
    const { order } = (await res.json()) as { order: string };
    await checkout.callback(cbReq(""));
    expect(orphans).toEqual([]);
    expect(notified.map((o) => o.id)).toEqual([order]);
    expect((await db.orders.get(order))!.status).toBe("paid");
  });

  it("the provider refusing the start releases the hold", async () => {
    const db = await setupDb();
    const refuse = async () => Response.json({ status: "failure", errorMessage: "nope" });
    const checkout = createCheckout({ catalog, iyzico: { ...IYZ, fetch: refuse }, orderSecret: SECRET, inventory: db.inventory, orders: db.orders, log: () => {} });
    expect((await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }))).status).toBe(502);
    expect((await db.inventory.get("MUG-SAND"))!.reserved).toBe(0);
    expect((await db.orders.list()).items.map((o) => o.status)).toEqual(["cancelled"]);
  });
});

describe("createPaytrCheckout with inventory and orders", () => {
  const paytrFetch = async () => Response.json({ status: "success", token: "fixturetoken123" });
  const notification = (fields: Record<string, string>) =>
    new Request("https://shop.test/api/checkout/paytr-notify", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...fields, hash: hmacB64(PAYTR.merchantKey, fields.merchant_oid! + PAYTR.merchantSalt + fields.status! + fields.total_amount!) }).toString(),
    });

  const setup = async () => {
    const db = await setupDb();
    const notified: PaidOrder[] = [];
    const checkout = createPaytrCheckout({ catalog, paytr: { ...PAYTR, fetch: paytrFetch }, store: dataOrderStore(db.store), inventory: db.inventory, orders: db.orders, notify: (o) => void notified.push(o), log: () => {} });
    return { ...db, checkout, notified };
  };

  it("success: commits, stores paid and notifies once across retries", async () => {
    const { checkout, inventory, orders, notified } = await setup();
    const res = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    const { order } = (await res.json()) as { order: string };
    expect((await inventory.get("MUG-SAND"))!.reserved).toBe(1);
    const fields = { merchant_oid: order, status: "success", total_amount: "37990", payment_amount: "37990" };
    expect(await (await checkout.notify(notification(fields))).text()).toBe("OK");
    expect(await (await checkout.notify(notification(fields))).text()).toBe("OK");
    expect(notified).toHaveLength(1);
    expect(await inventory.get("MUG-SAND")).toMatchObject({ onHand: 0, reserved: 0 });
    expect((await orders.get(order))!).toMatchObject({ status: "paid", payment: { provider: "paytr", paidPrice: "379.90" } });
  });

  it("failed: releases and cancels; sold out answers 409 and keeps nothing", async () => {
    const { checkout, inventory, orders } = await setup();
    const res = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    const { order } = (await res.json()) as { order: string };
    const sold = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    expect(sold.status).toBe(409);
    await checkout.notify(notification({ merchant_oid: order, status: "failed", total_amount: "37990", failed_reason_code: "2" }));
    expect((await inventory.get("MUG-SAND"))!.reserved).toBe(0);
    expect((await orders.get(order))!.status).toBe("cancelled");
    expect((await orders.list()).items).toHaveLength(1);
  });

  it("a database failure while recording the payment answers 503 so PayTR retries", async () => {
    const { checkout, inventory } = await setup();
    const res = await checkout.start(startReq({ lines: [{ productId: "mug", variantId: "sand", qty: 1 }], buyer }));
    const { order } = (await res.json()) as { order: string };
    const commit = inventory.commit;
    inventory.commit = async () => {
      throw new Error("database down");
    };
    const fields = { merchant_oid: order, status: "success", total_amount: "37990" };
    expect((await checkout.notify(notification(fields))).status).toBe(503);
    inventory.commit = commit;
    expect(await (await checkout.notify(notification(fields))).text()).toBe("OK");
    expect((await inventory.get("MUG-SAND"))!.onHand).toBe(0);
  });
});

import { memoryStore } from "../data/memory";
import type { PaidOrder } from "./order";
import { createOrderRepo, type StoredOrder } from "./orders";
import type { Quote } from "./pricing";
import { createReturnRepo } from "./returns";
import { orderStatusMessage, resendStatusNotifier, statusNotifier, type SendMail } from "./status-notify";

const quote: Quote = {
  currency: "TRY",
  lines: [{ productId: "mug", name: "Mug", category: "Kitchen", itemType: "PHYSICAL", unit: 300_00, qty: 1, total: 300_00, discount: 0, vatRate: 20, vat: 50_00 }],
  subtotal: 300_00,
  discount: 0,
  shipping: 0,
  shippingLabel: "Shipping",
  vatByRate: { "20": 50_00 },
  vat: 50_00,
  total: 300_00,
  physical: true,
};

const paid = (locale: "tr" | "en"): PaidOrder => ({
  v: 1,
  id: "VB-7",
  createdAt: "2026-12-01T10:00:00.000Z",
  locale,
  quote,
  buyer: { name: "Deniz <b>", surname: "Kaya", email: "deniz@example.com", phone: "05320000000", address: "Rıhtım Caddesi 14", city: "İstanbul" },
  paidAt: "2026-12-01T10:00:00.000Z",
  provider: "iyzico",
});

describe("status emails", () => {
  it("renders TR and EN text + escaped HTML with the tracking link", async () => {
    const orders = createOrderRepo(memoryStore());
    await orders.recordPayment(paid("tr"));
    const order = await orders.setTracking("VB-7", { carrier: "yurtici", number: "998877" });
    const m = orderStatusMessage("shipped", order, { siteName: "Example Shop", trackUrl: (o) => `https://shop.example/track?n=${o.id}` });
    expect(m.subject).toBe("Example Shop · Siparişiniz kargoya verildi · VB-7");
    expect(m.to).toBe("deniz@example.com");
    expect(m.text).toContain("Yurtiçi Kargo: 998877");
    expect(m.text).toContain("Kargo takip: https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=998877");
    expect(m.html).toContain("Deniz &lt;b&gt;");
    expect(m.html).not.toContain("<b>,");
    const en = orderStatusMessage("refunded", { ...order, locale: "en", refunds: [{ id: "r", at: "", amount: 120_50 }] } as StoredOrder);
    expect(en.subject).toBe("Your refund is on its way · VB-7");
    expect(en.text).toContain("Amount: ");
    expect(en.text).toContain("120.50");
  });

  it("statusNotifier sends one email per relevant order and return event", async () => {
    const sent: { to: string; subject: string }[] = [];
    const send: SendMail = async (m) => void sent.push({ to: m.to, subject: m.subject });
    const mail = statusNotifier(send, { skip: ["paid"] });
    const store = memoryStore();
    const orders = createOrderRepo(store, { onEvent: mail.orders });
    const returns = createReturnRepo(store, { orders, onEvent: mail.returns });
    await orders.recordPayment(paid("en"));
    await orders.addNote("VB-7", "internal");
    await orders.transition("VB-7", "processing");
    await orders.setTracking("VB-7", { carrier: "aras", number: "1" });
    await orders.transition("VB-7", "delivered");
    const r = await returns.request({ orderNumber: "VB-7", email: "deniz@example.com", lines: [{ lineIndex: 0, qty: 1 }], reason: "size" });
    if (!r.ok) throw new Error(r.code);
    await returns.reject(r.ret.id, { message: "Outside our policy." });
    expect(sent.map((s) => s.subject)).toEqual(["Your order has shipped · VB-7", "Your order was delivered · VB-7", "We received your return request · VB-7", "About your return request · VB-7"]);
  });

  it("resendStatusNotifier posts to Resend; a mail failure never breaks the order change", async () => {
    const bodies: Record<string, unknown>[] = [];
    const fetch = (async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response(null, { status: bodies.length === 1 ? 200 : 500 });
    }) as typeof globalThis.fetch;
    const mail = resendStatusNotifier({ apiKey: "re_test", from: "Shop <orders@shop.example>", to: "orders@shop.example", fetch });
    const logs: string[] = [];
    const orders = createOrderRepo(memoryStore(), { onEvent: mail.orders, log: (m) => void logs.push(m) });
    await orders.recordPayment(paid("tr"));
    expect(bodies[0]).toMatchObject({ from: "Shop <orders@shop.example>", to: "deniz@example.com", reply_to: "orders@shop.example", subject: "Siparişiniz alındı · VB-7" });
    await orders.transition("VB-7", "cancelled");
    expect((await orders.get("VB-7"))!.status).toBe("cancelled");
    expect(logs).toEqual(["onEvent failed"]);
  });
});

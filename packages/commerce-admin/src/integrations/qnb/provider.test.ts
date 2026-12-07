import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import type { StoredOrder } from "@vamos-ui/react/commerce/server";
import { quoteFromLines } from "../shared/money";
import { IntegrationError } from "../shared/errors";
import { createQnbFake } from "./fake";
import { qnbEarsiv, qnbEarsivEnv, type QnbEarsivOptions } from "./provider";

// Fictional seller and buyers; credentials are placeholders for the fake.
const NOW = new Date("2026-12-07T09:00:00Z");

function order(id: string, buyer: Partial<StoredOrder["buyer"]> = {}): StoredOrder {
  const quote = quoteFromLines(
    [
      { sku: "MUG-SAND", name: "Stoneware mug · Sand", qty: 2, unit: 349_90, discount: 69_98, vatRate: 20 },
      { sku: "BOOK-1", name: "Glaze handbook", qty: 1, unit: 249_90, discount: 0, vatRate: 10 },
    ],
    { currency: "TRY", shipping: { amount: 79_90, vatRate: 20 } },
  );
  return {
    v: 1,
    id,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    locale: "tr",
    quote,
    buyer: { name: "Deniz", surname: "Örnek", email: "deniz@example.net", phone: "+905550000000", address: "Deneme Sk. 3", city: "Bolu", district: "Merkez", ...buyer },
    status: "paid",
    refunds: [],
    refunded: 0,
    timeline: [],
    notes: [],
  };
}

function setup(extra: Partial<QnbEarsivOptions> = {}) {
  const fake = createQnbFake({ eInvoiceUsers: ["9876543210"], now: () => NOW });
  const sleeps: number[] = [];
  const provider = qnbEarsiv({
    username: "test-user",
    password: "test-password",
    vkn: "1234567890",
    series: "ABC",
    seller: { name: "Örnek Seramik Atölyesi Ltd. Şti.", taxOffice: "Merkez", address: { district: "Odunpazarı", city: "Eskişehir" }, email: "fatura@example.com" },
    fetch: fake.fetch,
    now: () => NOW,
    sleep: async (ms) => void sleeps.push(ms),
    store: memoryStore(),
    ...extra,
  });
  return { fake, provider, sleeps };
}

describe("qnbEarsiv", () => {
  it("issues an invoice whose XML total equals the order total, idempotently", async () => {
    const { fake, provider } = setup();
    const o = order("VB-261207-AAAA");
    const first = await provider.issue({ order: o });
    expect(first).toMatchObject({ kind: "e-arsiv", status: "issued", number: "ABC2026000000001", total: o.quote.total });
    expect(first.id).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/);
    const xml = fake.invoices.get(first.id)!.xml;
    expect(xml).toContain(`<cbc:PayableAmount currencyID="TRY">${(o.quote.total / 100).toFixed(2)}</cbc:PayableAmount>`);
    expect(xml).toContain("<cbc:ElectronicMail>deniz@example.net</cbc:ElectronicMail>");
    expect(xml).toContain("Sipariş No: VB-261207-AAAA");
    const again = await provider.issue({ order: o });
    expect(again).toEqual(first);
    expect(fake.calls.filter((c) => c === "faturaOlustur")).toHaveLength(1);
  });

  it("finds an invoice another process created (deterministic ETTN)", async () => {
    const { fake, provider } = setup();
    const o = order("VB-261207-BBBB");
    const first = await provider.issue({ order: o });
    const other = qnbEarsiv({ username: "u", password: "p", vkn: "1234567890", series: "ABC", seller: { name: "Örnek Seramik Atölyesi Ltd. Şti.", taxOffice: "Merkez", address: { district: "Odunpazarı", city: "Eskişehir" } }, fetch: fake.fetch, now: () => NOW });
    const second = await other.issue({ order: o });
    expect(second.id).toBe(first.id);
    expect(second.number).toBe(first.number);
    expect(fake.invoices.size).toBe(1);
  });

  it("confirms by ETTN after an AE00999 timeout when the invoice was created", async () => {
    const { fake, provider } = setup();
    fake.failNext("faturaOlustur", "timeout-after-create");
    const inv = await provider.issue({ order: order("VB-1") });
    expect(inv.status).toBe("issued");
    expect(fake.invoices.size).toBe(1);
  });

  it("retries after 'JMS connection failed'", async () => {
    const { fake, provider, sleeps } = setup();
    fake.failNext("faturaOlustur", "jms");
    const inv = await provider.issue({ order: order("VB-2") });
    expect(inv.status).toBe("issued");
    expect(fake.calls.filter((c) => c === "faturaOlustur")).toHaveLength(2);
    expect(sleeps.length).toBeGreaterThan(0);
  });

  it("returns pending after an unconfirmed timeout and finishes on the next issue", async () => {
    const { fake, provider } = setup({ confirmAttempts: 2 });
    fake.failNext("faturaOlustur", "timeout");
    const o = order("VB-3");
    const pending = await provider.issue({ order: o });
    expect(pending.status).toBe("pending");
    expect(await provider.get!(pending.id)).toMatchObject({ status: "pending" });
    const done = await provider.issue({ order: o });
    expect(done).toMatchObject({ id: pending.id, number: pending.number, status: "issued" });
    expect(fake.calls.filter((c) => c === "faturaNoUret")).toHaveLength(1);
  });

  it("refuses a TCKN buyer without e-mail before calling QNB", async () => {
    const { fake, provider } = setup();
    await expect(provider.issue({ order: order("VB-4", { email: "" }) })).rejects.toMatchObject({ code: "validation", message: expect.stringContaining("buyer e-mail") });
    expect(fake.calls).not.toContain("faturaOlustur");
  });

  it("issues to a company with VKN and tax office", async () => {
    const { fake, provider } = setup();
    const inv = await provider.issue({ order: order("VB-5", { email: "", company: { name: "Deneme Ltd. Şti.", taxNumber: "9876543210", taxOffice: "Yenimahalle" } }) });
    const xml = fake.invoices.get(inv.id)!.xml;
    expect(xml).toContain('<cbc:ID schemeID="VKN">9876543210</cbc:ID>');
    expect(xml).toContain("<cac:PartyName><cbc:Name>Deneme Ltd. Şti.</cbc:Name></cac:PartyName>");
    expect(await provider.isEInvoiceUser!("9876543210")).toBe(true);
    expect(await provider.isEInvoiceUser!("1111111111")).toBe(false);
  });

  it("cancels, then issues a new revision for the same order", async () => {
    const { fake, provider } = setup();
    const o = order("VB-6");
    const first = await provider.issue({ order: o });
    const cancelled = await provider.cancel(first.id);
    expect(cancelled.status).toBe("cancelled");
    expect(await provider.get!(first.id)).toMatchObject({ status: "cancelled", total: o.quote.total });
    const second = await provider.issue({ order: o });
    expect(second.id).not.toBe(first.id);
    expect(second.status).toBe("issued");
    expect(fake.invoices.size).toBe(2);
  });

  it("returns the PDF bytes and sends e-mail copies", async () => {
    const { fake, provider } = setup();
    const inv = await provider.issue({ order: order("VB-7") });
    const pdf = await provider.getPdf(inv.id);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    await provider.sendEmail(inv.id, "copy@example.com");
    expect(fake.emails).toEqual([{ ettn: inv.id, address: "copy@example.com" }]);
    expect(await provider.credits()).toBe(100);
  });

  it("logs in again when the session drops (AE00990)", async () => {
    const { fake, provider } = setup();
    await provider.issue({ order: order("VB-8") });
    fake.expireSession();
    await provider.issue({ order: order("VB-9") });
    expect(fake.calls.filter((c) => c === "wsLogin")).toHaveLength(2);
  });

  it("maps bad credentials and e-Fatura requests to IntegrationError", async () => {
    const { provider } = setup({ password: "invalid" });
    await expect(provider.issue({ order: order("VB-10") })).rejects.toBeInstanceOf(IntegrationError);
    await expect(provider.issue({ order: order("VB-10"), kind: "e-fatura" })).rejects.toMatchObject({ code: "config" });
  });

  it("validates its configuration and reads env names", () => {
    expect(() => qnbEarsiv({ username: "u", password: "p", vkn: "12", series: "ABC", seller: { name: "x", taxOffice: "y", address: { district: "a", city: "b" } } })).toThrow(/vkn/);
    expect(qnbEarsivEnv({ QNB_EARSIV_ENV: "production", QNB_EARSIV_USERNAME: "u", QNB_EARSIV_PASSWORD: "p", QNB_EARSIV_VKN: "1234567890", QNB_EARSIV_SERIES: "ABC" })).toEqual({ environment: "production", username: "u", password: "p", vkn: "1234567890", series: "ABC" });
  });
});

import { describe, expect, it } from "vitest";
import { memoryStore } from "@vamos-ui/react/data";
import { priceCart } from "@vamos-ui/react/commerce";
import { basicAuth, base64ToUtf8, retryingFetch, utf8ToBase64 } from "./http";
import { fromMajor, quoteFromLines } from "./money";
import { buyerFrom, carrierIdFromName, mappingStore, statusPath } from "./marketplace";

describe("shared helpers", () => {
  it("converts money without float noise", () => {
    expect(fromMajor(1.005)).toBe(101);
    expect(fromMajor(249.9)).toBe(24990);
    expect(fromMajor(Number.NaN)).toBe(0);
  });

  it("builds quotes with the same VAT as priceCart", () => {
    const priced = priceCart({ currency: "TRY", products: [{ id: "p", name: "Mug", price: 349_90, vatRate: 20 }], shipping: { flat: 79_90, vatRate: 20 } }, [{ productId: "p", qty: 3 }]);
    if (!priced.ok) throw new Error("price failed");
    const q = quoteFromLines([{ sku: "p", name: "Mug", qty: 3, unit: 349_90, discount: 0, vatRate: 20 }], { currency: "TRY", shipping: { amount: priced.quote.shipping, vatRate: 20 } });
    expect(q.total).toBe(priced.quote.total);
    expect(q.vat).toBe(priced.quote.vat);
    expect(q.vatByRate).toEqual(priced.quote.vatByRate);
  });

  it("round-trips UTF-8 base64 and Basic auth", () => {
    expect(base64ToUtf8(utf8ToBase64("Gönderim Şekli: ELEKTRONİK"))).toBe("Gönderim Şekli: ELEKTRONİK");
    expect(basicAuth("u", "p")).toBe(`Basic ${btoa("u:p")}`);
  });

  it("retries 429/5xx and network errors, honouring Retry-After", async () => {
    const waits: number[] = [];
    const answers: (number | Error)[] = [429, new TypeError("network"), 503, 200];
    const f = retryingFetch(
      async () => {
        const a = answers.shift()!;
        if (a instanceof Error) throw a;
        return new Response("{}", { status: a, headers: a === 429 ? { "retry-after": "2" } : {} });
      },
      { sleep: async (ms) => void waits.push(ms), baseDelayMs: 100 },
    );
    expect((await f("https://example.invalid/")).status).toBe(200);
    expect(waits[0]).toBe(2000);
    expect(waits).toHaveLength(3);
    const g = retryingFetch(async () => new Response("", { status: 500 }), { retries: 1, sleep: async () => {} });
    expect((await g("https://example.invalid/")).status).toBe(500);
  });

  it("finds paths through the order status machine", () => {
    expect(statusPath("paid", "delivered")).toEqual(["shipped", "delivered"]);
    expect(statusPath("paid", "returned")).toEqual(["shipped", "return_requested", "returned"]);
    expect(statusPath("paid", "cancelled")).toEqual(["cancelled"]);
    expect(statusPath("delivered", "processing")).toBeNull();
    expect(statusPath("cancelled", "paid")).toBeNull();
  });

  it("stores mappings per marketplace", async () => {
    const store = memoryStore();
    const a = mappingStore("trendyol", store);
    const b = mappingStore("hepsiburada", store);
    await a.save([{ sku: "MUG", externalId: "BC1", quantityCap: 3 }]);
    await b.save([{ sku: "MUG", externalId: "HBV1" }]);
    expect(await a.list()).toEqual([{ sku: "MUG", externalId: "BC1", quantityCap: 3 }]);
    expect((await b.get("MUG"))?.externalId).toBe("HBV1");
    await expect(a.save([{ sku: "", externalId: "x" }])).rejects.toThrow(/sku/);
    expect(await a.remove("MUG")).toBe(true);
  });

  it("normalises buyers and carrier names", () => {
    expect(buyerFrom({ fullName: "Ada Deniz Örnek", city: "Bolu" })).toMatchObject({ name: "Ada Deniz", surname: "Örnek", email: "", country: "TR" });
    expect(carrierIdFromName("Yurtiçi Kargo")).toBe("yurtici");
    expect(carrierIdFromName("DHL eCommerce")).toBe("mng");
    expect(carrierIdFromName("Trendyol Express")).toBe("trendyol-express");
    expect(carrierIdFromName("Local Courier")).toBe("Local Courier");
  });
});

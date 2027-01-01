import { priceCart, type Catalog } from "./pricing";
import { normalizeRegion, pickShipping, rateAmount, shippingOptions, type ShippingRules } from "./shipping";
import { getCarrier, listCarriers, manualCarrier, registerCarrier, trackingUrl } from "./carriers";

const rules: ShippingRules = {
  methods: [
    { id: "standard", label: "Standard", rate: { kind: "desi", tiers: [{ upTo: 3, amount: 79_90 }, { upTo: 10, amount: 119_90 }], overflow: { per: 1, amount: 9_90 } }, freeOver: 1500_00, codFee: 39_90, excludedRegions: ["Hakkari"] },
    { id: "express", label: "Same day", speed: "express", rate: { kind: "flat", amount: 199_90 }, regions: ["İstanbul"], vatRate: 20 },
    { id: "heavy", label: "Freight", rate: { kind: "weight", tiers: [{ upTo: 30_000, amount: 400_00 }] } },
  ],
};

describe("shipping rules", () => {
  it("prices flat, desi (max of desi and kg) and weight tiers with overflow", () => {
    expect(rateAmount({ kind: "flat", amount: 5_00 }, {})).toBe(5_00);
    const desi = rules.methods[0]!.rate;
    expect(rateAmount(desi, { desi: 2, weight: 500 })).toBe(79_90);
    expect(rateAmount(desi, { desi: 2, weight: 4_000 })).toBe(119_90); // 4 kg beats 2 desi
    expect(rateAmount(desi, { desi: 12.5 })).toBe(119_90 + 3 * 9_90);
    expect(rateAmount(rules.methods[2]!.rate, { weight: 31_000 })).toBeNull();
  });

  it("offers methods by region (accent- and case-insensitive), free over a threshold", () => {
    expect(normalizeRegion("İSTANBUL")).toBe(normalizeRegion("istanbul"));
    expect(shippingOptions(rules, { subtotal: 500_00, desi: 1, region: "ISTANBUL" }).map((o) => o.methodId)).toEqual(["standard", "express", "heavy"]);
    expect(shippingOptions(rules, { subtotal: 500_00, desi: 1, region: "Ankara" }).map((o) => o.methodId)).toEqual(["standard", "heavy"]);
    expect(shippingOptions(rules, { subtotal: 500_00, desi: 1, region: "hakkari" }).map((o) => o.methodId)).toEqual(["heavy"]);
    expect(shippingOptions(rules, { subtotal: 1500_00, desi: 1 })[0]).toMatchObject({ methodId: "standard", amount: 0, free: true, codFee: 39_90 });
    expect(pickShipping(rules, { subtotal: 100_00, desi: 1, region: "İzmir" })?.methodId).toBe("standard");
    expect(pickShipping(rules, { subtotal: 100_00, desi: 1, region: "İzmir" }, "express")).toBeNull();
    expect(pickShipping({ ...rules, defaultMethod: "heavy" }, { subtotal: 100_00, desi: 1 })?.methodId).toBe("heavy");
  });

  describe("priceCart with Catalog.shippingRules", () => {
    const catalog: Catalog = {
      currency: "TRY",
      shippingRules: rules,
      coupons: [{ code: "KARGO", kind: "free-shipping" }],
      products: [
        { id: "mug", name: "Mug", price: 300_00, desi: 2, sku: "MUG" },
        { id: "pdf", name: "Guide", price: 50_00, itemType: "VIRTUAL" },
      ],
    };

    it("charges the chosen method from the cart's desi and region and copies SKUs", () => {
      const r = priceCart(catalog, [{ productId: "mug", qty: 2 }], { shipping: { region: "İstanbul", method: "express" } });
      if (!r.ok) throw new Error("expected ok");
      expect(r.quote).toMatchObject({ shipping: 199_90, shippingLabel: "Same day", shippingMethod: "express", total: 600_00 + 199_90 });
      expect(r.quote.lines[0]!.sku).toBe("MUG");
      const std = priceCart(catalog, [{ productId: "mug", qty: 2 }]);
      if (!std.ok) throw new Error("expected ok");
      expect([std.quote.shippingMethod, std.quote.shipping]).toEqual(["standard", 119_90]); // 4 desi
    });

    it("adds the cash-on-delivery fee, which a free-shipping code does not waive", () => {
      const r = priceCart(catalog, [{ productId: "mug", qty: 1 }], { shipping: { cod: true }, coupon: "kargo" });
      if (!r.ok) throw new Error("expected ok");
      expect(r.quote).toMatchObject({ shipping: 39_90, codFee: 39_90, total: 300_00 + 39_90, coupon: { code: "KARGO" } });
      expect(priceCart(catalog, [{ productId: "mug", qty: 1 }], { shipping: { method: "express", region: "İstanbul", cod: true } })).toEqual({ ok: false, issues: [{ index: -1, code: "shipping-unavailable" }] });
    });

    it("fails with shipping-unavailable when no method serves the region and skips shipping for digital carts", () => {
      const only: Catalog = { ...catalog, shippingRules: { methods: [rules.methods[1]!] } };
      expect(priceCart(only, [{ productId: "mug", qty: 1 }], { shipping: { region: "Ankara" } })).toEqual({ ok: false, issues: [{ index: -1, code: "shipping-unavailable" }] });
      const digital = priceCart(only, [{ productId: "pdf", qty: 1 }]);
      expect(digital.ok && digital.quote.shipping).toBe(0);
    });
  });
});

describe("carriers", () => {
  it("builds tracking links from templates, URL-encoding the number", () => {
    expect(trackingUrl("yurtici", " 1234 5678 ")).toBe("https://www.yurticikargo.com/tr/online-servisler/gonderi-sorgula?code=1234%205678");
    expect(trackingUrl("hepsijet", "HJ123")).toBe("https://www.hepsijet.com/gonderi-takibi/HJ123");
    expect(trackingUrl("ptt", "RR123456789TR")).toBe("https://www.ptt.gov.tr/");
    expect(trackingUrl("nope", "1")).toBeNull();
    expect(trackingUrl("aras", "")).toBeNull();
    expect(listCarriers().map((c) => c.id)).toEqual(expect.arrayContaining(["yurtici", "aras", "mng", "ptt", "surat", "hepsijet", "kolaygelsin", "ups", "dhl"]));
    expect(listCarriers().filter((c) => c.verified === false).map((c) => c.id).sort()).toEqual(["ptt", "surat"]);
  });

  it("registerCarrier adds a local courier; manualCarrier needs the typed number", async () => {
    registerCarrier({ id: "test-courier", name: "Test courier", trackingUrl: "https://courier.example/t/{code}" });
    expect(getCarrier("test-courier")?.name).toBe("Test courier");
    expect(() => registerCarrier({ id: "x", name: "X", trackingUrl: "http://insecure.example/{code}" })).toThrow();
    const c = manualCarrier("test-courier", { now: () => new Date("2026-12-07T10:00:00Z") });
    await expect(c.createShipment({ orderId: "VB1" })).rejects.toThrow(/tracking number/);
    expect(await c.createShipment({ orderId: "VB1", trackingNumber: "A1" })).toEqual({ carrier: "test-courier", trackingNumber: "A1", trackingUrl: "https://courier.example/t/A1", status: "created", createdAt: "2026-12-07T10:00:00.000Z" });
    expect(await c.getStatus("A1")).toEqual({ status: "unknown" });
    expect(await c.cancel("A1")).toBe(true);
  });
});

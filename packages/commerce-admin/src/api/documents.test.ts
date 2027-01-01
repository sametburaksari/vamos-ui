import { describe, expect, it } from "vitest";
import type { StoredOrder } from "@vamos-ui/react/commerce/server";
import { csvCell, packingSlipHtml, receiptHtml, toCsv } from "./documents";

const order = {
  id: "ORD-1",
  createdAt: "2026-12-07T09:00:00Z",
  locale: "tr",
  note: "<b>ring twice</b>",
  buyer: { name: "Ada", surname: "Yılmaz", email: "ada@example.com", phone: "+905550000000", address: "Örnek Sok. 1", city: "İzmir", company: { name: "Örnek Ltd", taxNumber: "1234567890" } },
  quote: { currency: "TRY", lines: [{ name: "Mug <Sand>", sku: "MUG-1", qty: 2, unit: 149_90, total: 299_80, discount: 0, vat: 49_97, vatRate: 20 }], subtotal: 299_80, discount: 0, shipping: 0, shippingLabel: "Free", vat: 49_97, vatByRate: {}, total: 299_80 },
  refunded: 0,
} as unknown as StoredOrder;

describe("documents", () => {
  it("CSV: quotes, BOM, CRLF and formula guard", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("-5")).toBe("'-5");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(toCsv(["a", "b"], [[1, null]])).toBe("﻿a,b\r\n1,\r\n");
  });

  it("HTML documents escape buyer text; the slip has no prices", () => {
    const slip = packingSlipHtml(order);
    expect(slip).toContain("Mug &lt;Sand&gt;");
    expect(slip).toContain("&lt;b&gt;ring twice&lt;/b&gt;");
    expect(slip).not.toContain("149");
    expect(slip).toContain('lang="tr"');
    const receipt = receiptHtml(order, { lang: "en" });
    expect(receipt).toContain("This is not a tax invoice.");
    expect(receipt).toContain("1234567890");
    expect(receipt).toMatch(/299\.80/);
  });
});

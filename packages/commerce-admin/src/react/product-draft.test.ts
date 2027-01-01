import { describe, expect, it } from "vitest";
import type { Product } from "@vamos-ui/react/commerce/server";
import { buildVariants, emptyDraft, fromDraft, stockChanges, toDraft } from "./product-draft";

const product: Product = {
  id: "prd_1",
  slug: "clay-cup",
  name: "Clay cup",
  status: "active",
  price: 250_00,
  images: [],
  categories: ["Kitchen"],
  options: [{ name: "Colour", values: ["Sand", "Ink"] }],
  variants: [
    { id: "var_a", sku: "CUP-SAND", options: { Colour: "Sand" } },
    { id: "var_b", sku: "CUP-INK", options: { Colour: "Ink" }, price: 270_00 },
  ],
  createdAt: "",
  updatedAt: "",
};

describe("product draft", () => {
  it("rebuilding the matrix keeps existing variants and adds new combinations", () => {
    const d = toDraft(product, { "CUP-INK": { sku: "CUP-INK", onHand: 4, reserved: 0, holds: {}, lowStockAt: 1 } });
    expect(d.variants[1]).toMatchObject({ id: "var_b", price: 270_00, onHand: 4, lowStockAt: 1 });
    const next = buildVariants({ ...d, options: [{ name: "Colour", values: "Sand, Ink, Moss" }, { name: "Size", values: "" }] });
    expect(next.map((v) => [v.id, v.sku])).toEqual([
      ["var_a", "CUP-SAND"],
      ["var_b", "CUP-INK"],
      [undefined, "CLAYCUP-MOSS"],
    ]);
    const withSize = buildVariants({ ...d, sku: "çay bardağı", options: [{ name: "Colour", values: "Ink" }, { name: "Size", values: "Büyük" }] });
    expect(withSize).toEqual([{ sku: "CAYBARDAGI-INK-BUYUK", options: { Colour: "Ink", Size: "Büyük" } }]);
  });

  it("body clears removed fields with null and lists only changed stock", () => {
    const d = toDraft(product, { "CUP-SAND": { sku: "CUP-SAND", onHand: 2, reserved: 0, holds: {} } });
    const body = fromDraft({ ...d, compareAtPrice: undefined, description: "" }) as Record<string, unknown>;
    expect(body.compareAtPrice).toBeNull();
    expect(body.description).toBeNull();
    expect(body.sku).toBeNull(); // variants own the SKUs
    expect((body.variants as { id?: string }[]).map((v) => v.id)).toEqual(["var_a", "var_b"]);
    const changed = { ...d, variants: d.variants.map((v) => (v.sku === "CUP-SAND" ? { ...v, onHand: 2 } : { ...v, onHand: 7 })) };
    expect(stockChanges(changed, { "CUP-SAND": { sku: "CUP-SAND", onHand: 2, reserved: 0, holds: {} }, "CUP-INK": null })).toEqual([{ sku: "CUP-INK", onHand: 7 }]);
    expect(stockChanges({ ...emptyDraft(), sku: "MUG-1", onHand: 3, lowStockAt: 1 }, {})).toEqual([{ sku: "MUG-1", onHand: 3, lowStockAt: 1 }]);
  });
});

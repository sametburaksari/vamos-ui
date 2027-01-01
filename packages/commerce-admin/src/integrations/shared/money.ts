/**
 * Money helpers for the integrations. The store works in integer minor units (kuruş) with VAT
 * included (`@vamos-ui/react/commerce` pricing); marketplaces and QNB speak decimal major units.
 * `quoteFromLines` builds the store's `Quote` for an imported marketplace order with the same VAT
 * rounding as `priceCart`, so imported orders total exactly what the marketplace charged.
 */
import type { Quote, QuoteLine } from "@vamos-ui/react/commerce";

/** 12.345 → 1235 (half away from zero, guarded against float noise like 1.005). */
export function fromMajor(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const v = Math.round(Number((value * 100).toPrecision(15)));
  return v === 0 ? 0 : v;
}

/** 1235 → 12.35 */
export const toMajor = (minor: number): number => Math.round(minor) / 100;

/** VAT inside a VAT-included amount; the same formula as `priceCart`. */
export const vatOf = (gross: number, rate: number): number => (rate > 0 ? Math.round((gross * rate) / (100 + rate)) : 0);

export interface ImportedLine {
  sku: string;
  name: string;
  qty: number;
  /** Unit price before discount, minor units incl. VAT. */
  unit: number;
  /** Discount of the whole line, minor units incl. VAT. */
  discount: number;
  vatRate: number;
  productId?: string;
  variantId?: string;
  category?: string;
}

/** A `Quote` for lines that were priced elsewhere (a marketplace): nothing is recalculated but VAT. */
export function quoteFromLines(lines: readonly ImportedLine[], opts: { currency: string; shipping?: { amount: number; vatRate: number; label?: string } }): Quote {
  const vatByRate: Record<string, number> = {};
  const quoteLines: QuoteLine[] = lines.map((l) => {
    const total = l.unit * l.qty;
    const discount = Math.min(Math.max(0, l.discount), total);
    const vat = vatOf(total - discount, l.vatRate);
    vatByRate[String(l.vatRate)] = (vatByRate[String(l.vatRate)] ?? 0) + vat;
    return {
      productId: l.productId ?? l.sku,
      ...(l.variantId ? { variantId: l.variantId } : {}),
      sku: l.sku,
      name: l.name,
      category: l.category ?? "",
      itemType: "PHYSICAL",
      unit: l.unit,
      qty: l.qty,
      total,
      discount,
      vatRate: l.vatRate,
      vat,
    };
  });
  const shipping = Math.max(0, opts.shipping?.amount ?? 0);
  if (shipping > 0) {
    const r = opts.shipping!.vatRate;
    vatByRate[String(r)] = (vatByRate[String(r)] ?? 0) + vatOf(shipping, r);
  }
  const subtotal = quoteLines.reduce((s, l) => s + l.total, 0);
  const discount = quoteLines.reduce((s, l) => s + l.discount, 0);
  return {
    currency: opts.currency,
    lines: quoteLines,
    subtotal,
    discount,
    shipping,
    shippingLabel: opts.shipping?.label ?? "",
    vatByRate,
    vat: Object.values(vatByRate).reduce((a, b) => a + b, 0),
    total: subtotal - discount + shipping,
    physical: true,
  };
}

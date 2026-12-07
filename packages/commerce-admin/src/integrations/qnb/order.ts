/**
 * Store order → e-Arşiv invoice parts: UBL lines from the order's quote (VAT per rate, coupon
 * discounts per line, a shipping line) and the buyer party with Turkish tax-id rules. Pure.
 */
import type { OrderBuyer, Quote } from "@vamos-ui/react/commerce";
import { vatOf } from "../shared/money";
import { partyProblems, type UblLine, type UblParty } from "./ubl";

/** GİB's stand-in TCKN for a consumer who gave none. */
export const ANONYMOUS_TCKN = "11111111111";

export interface LineOptions {
  /** Unit of product lines. Default "adet" (C62). */
  unit?: string;
  /** Name of the shipping line. Default "Kargo". */
  shippingName?: string;
  /** VAT rate of shipping when the quote does not reveal it (free/zero VAT). Default 20. */
  shippingVatRate?: number;
}

/**
 * Splits each VAT-included quote line into the UBL amounts (excl. VAT, minor units) so that
 * Σ(net) + Σ(vat) is exactly `quote.total`: the VAT is the quote's own per-line VAT, the discount
 * is the line's coupon share, and the shipping charge becomes its own line.
 */
export function linesFromQuote(quote: Quote, o: LineOptions = {}): UblLine[] {
  const lines: UblLine[] = quote.lines.map((l) => {
    const charged = l.total - l.discount;
    const net = charged - l.vat;
    const grossNet = Math.max(net, l.total - vatOf(l.total, l.vatRate));
    return { name: l.name, quantity: l.qty, unit: o.unit ?? "adet", gross: grossNet, discount: grossNet - net, vatRate: l.vatRate, vat: l.vat };
  });
  if (quote.shipping > 0) {
    const lineVat = new Map<string, number>();
    for (const l of quote.lines) lineVat.set(String(l.vatRate), (lineVat.get(String(l.vatRate)) ?? 0) + l.vat);
    let rate = o.shippingVatRate ?? 20;
    let vat = 0;
    let best = 0;
    for (const [r, v] of Object.entries(quote.vatByRate)) {
      const residual = v - (lineVat.get(r) ?? 0);
      if (residual > best) {
        best = residual;
        rate = Number(r);
        vat = residual;
      }
    }
    if (best === 0) vat = 0;
    if (best === 0 && vatOf(quote.shipping, rate) !== 0) rate = 0;
    lines.push({ name: o.shippingName ?? "Kargo", quantity: 1, unit: "adet", gross: quote.shipping - vat, discount: 0, vatRate: rate, vat });
  }
  return lines;
}

const COUNTRY_TR = new Set(["tr", "tur", "turkey", "türkiye", "turkiye"]);

export interface BuyerOptions {
  /** District used when the order has none (GİB wants an ilçe). No default: missing is an error. */
  fallbackDistrict?: string;
  /** Stand-in TCKN for consumers without one. Default "11111111111". */
  anonymousTckn?: string;
}

/**
 * The buyer party: a company tax number of 10 digits → VKN (company name, tax office); 11 digits →
 * TCKN of a sole trader; otherwise the buyer's TCKN or GİB's anonymous 11111111111.
 */
export function buyerParty(b: OrderBuyer, o: BuyerOptions = {}): UblParty {
  const taxNumber = b.company?.taxNumber?.replace(/\s+/g, "");
  const country = b.country && !COUNTRY_TR.has(b.country.trim().toLocaleLowerCase("tr-TR")) ? b.country : "Türkiye";
  const address = {
    ...(b.address?.trim() ? { street: b.address.trim() } : {}),
    district: b.district?.trim() || o.fallbackDistrict || "",
    city: b.city?.trim() ?? "",
    ...(b.zipCode?.trim() ? { zip: b.zipCode.trim() } : {}),
    country,
  };
  const contact = { ...(b.email?.trim() ? { email: b.email.trim() } : {}), ...(b.phone?.trim() ? { phone: b.phone.trim() } : {}) };
  if (taxNumber && /^\d{10}$/.test(taxNumber)) {
    return { id: taxNumber, idType: "VKN", name: b.company?.name?.trim() || `${b.name} ${b.surname}`.trim(), ...(b.company?.taxOffice ? { taxOffice: b.company.taxOffice } : {}), address, ...contact };
  }
  const tckn = taxNumber && /^\d{11}$/.test(taxNumber) ? taxNumber : b.identityNumber && /^\d{11}$/.test(b.identityNumber.trim()) ? b.identityNumber.trim() : (o.anonymousTckn ?? ANONYMOUS_TCKN);
  return { id: tckn, idType: "TCKN", firstName: b.name?.trim() ?? "", lastName: b.surname?.trim() ?? "", ...(taxNumber && b.company?.taxOffice ? { taxOffice: b.company.taxOffice } : {}), address, ...contact };
}

/** Everything QNB would reject for this buyer: missing district/city/name, and a TCKN buyer without e-mail. */
export function buyerProblems(p: UblParty): string[] {
  const out = partyProblems(p, "buyer");
  // QNB rejects a TCKN buyer without e-mail (seen on the test environment).
  if (p.idType === "TCKN" && !p.email) out.push("buyer e-mail (required for a TCKN buyer)");
  return out;
}

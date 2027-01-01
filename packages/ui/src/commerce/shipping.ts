/**
 * Shipping rate rules, React-free and pure: the same function prices shipping in the cart (browser)
 * and at checkout (server). Money is integer minor units incl. VAT, weights are grams, desi is the
 * Turkish carriers' volumetric unit (width × length × height in cm / 3000).
 *
 * A store lists methods ("Standard", "Express", "Same day in İstanbul"); each has a rate (flat, by
 * weight tiers or by desi tiers), an optional free-over threshold, the regions (provinces) it serves
 * or skips, and an optional cash-on-delivery fee. `priceCart` uses `Catalog.shippingRules` when the
 * catalog has them (otherwise the simple `Catalog.shipping` flat rate keeps working).
 *
 * ```ts
 * const rules: ShippingRules = {
 *   methods: [
 *     { id: "standard", label: "Standard", rate: { kind: "desi", tiers: [{ upTo: 3, amount: 79_90 }, { upTo: 10, amount: 119_90 }], overflow: { per: 1, amount: 9_90 } }, freeOver: 1500_00, codFee: 39_90 },
 *     { id: "express", label: "Same day", speed: "express", rate: { kind: "flat", amount: 199_90 }, regions: ["İstanbul"] },
 *   ],
 * };
 * shippingOptions(rules, { subtotal: 900_00, weight: 1200, desi: 4, region: "istanbul" });
 * // → [{ methodId: "standard", amount: 119_90, … }, { methodId: "express", amount: 199_90, … }]
 * priceCart({ ...catalog, shippingRules: rules }, lines, { shipping: { method: "express", region: "İstanbul" } });
 * ```
 *
 * Chargeable size for desi tiers is max(total desi, total weight in kg), the way Turkish carriers
 * bill a parcel. Items without weight or desi count as zero.
 */

export interface ShippingTier {
  /** Inclusive upper bound: grams for weight tiers, desi for desi tiers. */
  upTo: number;
  /** Minor units incl. VAT. */
  amount: number;
}

export type ShippingRate =
  | { kind: "flat"; amount: number }
  | {
      kind: "weight" | "desi";
      /** Ascending by `upTo`. */
      tiers: ShippingTier[];
      /** Above the last tier: add `amount` for every started `per` units over it. Omitted = method unavailable above the last tier. */
      overflow?: { per: number; amount: number };
    };

export interface ShippingMethod {
  id: string;
  /** Shown to the buyer and on receipts ("Standard", "Express"). */
  label: string;
  /** Free text the UI may use for an icon or ordering ("standard", "express", "same-day"). */
  speed?: string;
  rate: ShippingRate;
  /** Free from this subtotal (minor units, before the discount). */
  freeOver?: number;
  /** Only these regions (province names or codes, matched case- and accent-insensitively). Omitted = everywhere. */
  regions?: string[];
  /** Never these regions. */
  excludedRegions?: string[];
  /** Cash on delivery: the fee added when the buyer chooses it. Omitted = no cash on delivery. */
  codFee?: number;
  /** A carrier id from the registry (`carriers.ts`), for labels and tracking links. */
  carrier?: string;
  /** VAT rate on this method. Default the rules' `vatRate`, else 20. */
  vatRate?: number;
}

export interface ShippingRules {
  methods: ShippingMethod[];
  /** Picked when the buyer chose none and it is available. Default: the cheapest available. */
  defaultMethod?: string;
  /** Default VAT rate on shipping. Default 20. */
  vatRate?: number;
}

export interface ShippingContext {
  /** Cart subtotal before the discount, minor units. */
  subtotal: number;
  /** Total grams. */
  weight?: number;
  /** Total desi. */
  desi?: number;
  /** Delivery province (name or code). Omitted: region-restricted methods are not offered. */
  region?: string;
}

export interface ShippingOption {
  methodId: string;
  label: string;
  speed?: string;
  carrier?: string;
  /** Shipping charge (0 when free), minor units incl. VAT; the COD fee is not included. */
  amount: number;
  /** True when `freeOver` made it free. */
  free: boolean;
  /** Cash on delivery fee, when the method offers it. */
  codFee?: number;
  vatRate: number;
}

/** Folds case and Turkish/Latin accents so "İSTANBUL", "istanbul" and "Istanbul" match. */
export const normalizeRegion = (s: string) =>
  String(s ?? "")
    .normalize("NFC")
    .trim()
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

function inRegions(list: string[] | undefined, region: string | undefined): boolean {
  if (!list?.length) return false;
  if (!region) return false;
  const r = normalizeRegion(region);
  return list.some((x) => normalizeRegion(x) === r);
}

/** The price of a rate for a parcel, or null when the parcel is above the last tier without overflow. */
export function rateAmount(rate: ShippingRate, ctx: Pick<ShippingContext, "weight" | "desi">): number | null {
  if (rate.kind === "flat") return rate.amount;
  const size = rate.kind === "weight" ? (ctx.weight ?? 0) : Math.max(ctx.desi ?? 0, (ctx.weight ?? 0) / 1000);
  const tiers = [...rate.tiers].sort((a, b) => a.upTo - b.upTo);
  const hit = tiers.find((t) => size <= t.upTo);
  if (hit) return hit.amount;
  const last = tiers[tiers.length - 1];
  if (!last || !rate.overflow || !(rate.overflow.per > 0)) return null;
  return last.amount + Math.ceil((size - last.upTo) / rate.overflow.per) * rate.overflow.amount;
}

/** Every method available for this parcel and region, in the rules' order. */
export function shippingOptions(rules: ShippingRules, ctx: ShippingContext): ShippingOption[] {
  const out: ShippingOption[] = [];
  for (const m of rules.methods) {
    if (m.regions?.length && !inRegions(m.regions, ctx.region)) continue;
    if (inRegions(m.excludedRegions, ctx.region)) continue;
    const base = rateAmount(m.rate, ctx);
    if (base === null || !Number.isInteger(base) || base < 0) continue;
    const free = m.freeOver !== undefined && ctx.subtotal >= m.freeOver;
    out.push({
      methodId: m.id,
      label: m.label,
      ...(m.speed ? { speed: m.speed } : {}),
      ...(m.carrier ? { carrier: m.carrier } : {}),
      amount: free ? 0 : base,
      free,
      ...(m.codFee !== undefined ? { codFee: m.codFee } : {}),
      vatRate: m.vatRate ?? rules.vatRate ?? 20,
    });
  }
  return out;
}

/**
 * The option for `methodId`, or the default/cheapest one when no id is given. Null when nothing (or
 * not the requested method) ships to this region and parcel.
 */
export function pickShipping(rules: ShippingRules, ctx: ShippingContext, methodId?: string): ShippingOption | null {
  const options = shippingOptions(rules, ctx);
  if (methodId) return options.find((o) => o.methodId === methodId) ?? null;
  const preferred = rules.defaultMethod ? options.find((o) => o.methodId === rules.defaultMethod) : undefined;
  if (preferred) return preferred;
  return options.reduce<ShippingOption | null>((best, o) => (best === null || o.amount < best.amount ? o : best), null);
}

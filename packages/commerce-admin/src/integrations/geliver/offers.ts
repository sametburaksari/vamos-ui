/**
 * Offer selection: cheapest, fastest, or a preferred carrier with a fallback.
 * Pure. Ported from vMarketing geliver/offers.ts.
 *
 */
import type { GeliverOffer, GeliverOfferList } from "./types";

export type OfferStrategy = "cheapest" | "fastest" | "preferred";

export interface OfferSelection {
  readonly strategy: OfferStrategy;
  /** Carrier codes in priority order (providerCode, e.g. "YURTICI"); used by "preferred". */
  readonly preferredCarriers?: readonly string[];
  /** What "preferred" does when none of the carriers offered: default "cheapest". */
  readonly fallback?: "cheapest" | "fastest" | "none";
  /** Drop offers above this price (TRY). */
  readonly maxPrice?: number;
}

export function offerPrice(offer: GeliverOffer): number {
  const raw = offer.totalAmountLocal ?? offer.totalAmount ?? offer.amountLocal ?? offer.amount;
  const n = raw === undefined ? Number.NaN : Number.parseFloat(String(raw));
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
}

/** Estimated hours; missing estimates sort last. */
export function offerHours(offer: GeliverOffer): number {
  const raw = offer.averageEstimatedTime ?? offer.maxEstimatedTime ?? offer.minEstimatedTime;
  return typeof raw === "number" && Number.isFinite(raw) ? raw : Number.POSITIVE_INFINITY;
}

export function offerRating(offer: GeliverOffer): number {
  const n = Number.parseFloat(String(offer.rating ?? ""));
  return Number.isFinite(n) ? n : 0;
}

function byPrice(a: GeliverOffer, b: GeliverOffer): number {
  return offerPrice(a) - offerPrice(b) || offerHours(a) - offerHours(b) || offerRating(b) - offerRating(a);
}

function byTime(a: GeliverOffer, b: GeliverOffer): number {
  return offerHours(a) - offerHours(b) || offerPrice(a) - offerPrice(b) || offerRating(b) - offerRating(a);
}

function carrierOf(offer: GeliverOffer): string {
  return (offer.providerCode ?? offer.providerServiceCode?.split("_")[0] ?? "").toUpperCase();
}

/** Normalizes the API's offer list (the `list` plus `cheapest`/`fastest`), deduped by id. */
export function collectOffers(list: GeliverOfferList | readonly GeliverOffer[] | null | undefined): GeliverOffer[] {
  if (!list) return [];
  const raw: GeliverOffer[] = Array.isArray(list)
    ? [...(list as readonly GeliverOffer[])]
    : [
        ...((list as GeliverOfferList).list ?? []),
        ...[(list as GeliverOfferList).cheapest, (list as GeliverOfferList).fastest].filter(
          (o): o is GeliverOffer => o !== undefined,
        ),
      ];
  const seen = new Map<string, GeliverOffer>();
  for (const offer of raw) if (offer.id && !seen.has(offer.id)) seen.set(offer.id, offer);
  return [...seen.values()];
}

export function selectOffer(
  input: GeliverOfferList | readonly GeliverOffer[] | null | undefined,
  selection: OfferSelection,
): GeliverOffer | null {
  let offers = collectOffers(input).filter((o) => offerPrice(o) !== Number.POSITIVE_INFINITY);
  if (selection.maxPrice !== undefined) {
    const max = selection.maxPrice;
    offers = offers.filter((o) => offerPrice(o) <= max);
  }
  if (offers.length === 0) return null;

  if (selection.strategy === "cheapest") return [...offers].sort(byPrice)[0] ?? null;
  if (selection.strategy === "fastest") return [...offers].sort(byTime)[0] ?? null;

  for (const carrier of selection.preferredCarriers ?? []) {
    const wanted = carrier.toUpperCase();
    const match = offers.filter((o) => carrierOf(o) === wanted).sort(byPrice)[0];
    if (match) return match;
  }
  const fallback = selection.fallback ?? "cheapest";
  if (fallback === "none") return null;
  return [...offers].sort(fallback === "fastest" ? byTime : byPrice)[0] ?? null;
}

/** True once Geliver finished generating offers (percentageCompleted reached 100). */
export function offersComplete(list: GeliverOfferList | null | undefined): boolean {
  if (!list) return false;
  const pct = Number(list.percentageCompleted ?? 0);
  return pct >= 100;
}

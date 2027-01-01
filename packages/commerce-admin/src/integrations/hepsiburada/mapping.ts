/**
 * Pure mappers from Hepsiburada wire shapes to the store's shapes (ported from vMarketing's
 * hepsiburada/mapping.ts). Hepsiburada's order endpoints return lines; lines are grouped into one
 * store order per order number. Dates without an offset are Istanbul local time (UTC+3).
 */
import type { OrderStatus } from "@vamos-ui/react/commerce/server";
import { fromMajor, quoteFromLines, type ImportedLine } from "../shared/money";
import { buyerFrom, carrierIdFromName, paidOrderFrom, type ImportedMarketplaceOrder, type MarketplaceListing } from "../shared/marketplace";
import type { HepsiburadaAddress, HepsiburadaListing, HepsiburadaMoney, HepsiburadaOrderLine, HepsiburadaPackage } from "./types";

export const HEPSIBURADA = "hepsiburada";
/** Turkey has no DST since 2016: Istanbul is UTC+3 all year. */
export const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;

const clean = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : null);
const HAS_OFFSET = /(?:Z|[+-]\d{2}:?\d{2})$/i;

/** Epoch ms of a Hepsiburada date time, or null. */
export function parseHepsiburadaDate(value: string | null | undefined): number | null {
  const text = clean(value);
  if (!text) return null;
  if (HAS_OFFSET.test(text)) {
    const ms = Date.parse(text);
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(`${text.replace(" ", "T")}Z`);
  return Number.isFinite(ms) ? ms - ISTANBUL_OFFSET_MS : null;
}

/** "yyyy-MM-dd HH:mm" in Istanbul time, the format the order endpoints take. */
export function hepsiburadaDateParam(ms: number): string {
  const local = new Date(ms + ISTANBUL_OFFSET_MS).toISOString();
  return `${local.slice(0, 10)} ${local.slice(11, 16)}`;
}

export function listingOf(l: HepsiburadaListing): MarketplaceListing {
  return {
    externalId: l.hepsiburadaSku,
    sku: l.merchantSku.trim(),
    title: l.merchantSku.trim(),
    price: fromMajor(l.price),
    quantity: Math.max(0, Math.trunc(l.availableStock ?? 0)),
    active: l.isSalable !== false && !l.isSuspended && !l.isLocked && !l.isFrozen,
  };
}

const ORDER_STATUS: Readonly<Record<string, OrderStatus>> = {
  open: "paid",
  unpacked: "paid",
  packaged: "processing",
  readytoship: "processing",
  intransit: "shipped",
  shipped: "shipped",
  undelivered: "shipped",
  delivered: "delivered",
  cancelled: "cancelled",
  cancelledbymerchant: "cancelled",
  cancelledbycustomer: "cancelled",
  cancelledbysap: "cancelled",
  returned: "returned",
  claimcreated: "return_requested",
};

/** Hepsiburada lists only paid orders to the merchant. */
export function mapOrderStatus(status: string | null | undefined): OrderStatus {
  return ORDER_STATUS[(status ?? "").replace(/[_\s-]/g, "").toLowerCase()] ?? "processing";
}

/** A line with the package fields it inherits. */
export interface LineInContext {
  line: HepsiburadaOrderLine;
  status: string;
  /** Position of the stream it came from: later streams hold newer states. */
  rank: number;
  packageNumber?: string | null;
  cargoCompany?: string | null;
  trackingNumber?: string | null;
  shippingAddress?: HepsiburadaAddress | null;
  updatedAt?: string | null;
}

export function packageLines(packages: readonly HepsiburadaPackage[], fallbackStatus: string, rank: number): LineInContext[] {
  return packages.flatMap((pkg) =>
    (pkg.items ?? []).map((line) => ({
      line,
      status: clean(pkg.status) ?? fallbackStatus,
      rank,
      packageNumber: pkg.packageNumber,
      cargoCompany: pkg.cargoCompany ?? line.cargoCompany ?? null,
      trackingNumber: pkg.trackingNumber ?? null,
      shippingAddress: pkg.shippingAddress ?? line.shippingAddress ?? null,
      updatedAt: pkg.lastStatusUpdateDate ?? line.lastStatusUpdateDate ?? null,
    })),
  );
}

const minor = (m: HepsiburadaMoney | null | undefined) => (typeof m?.amount === "number" && Number.isFinite(m.amount) ? fromMajor(m.amount) : null);

export interface LineInfo {
  productId?: string;
  variantId?: string;
  vatRate?: number;
  category?: string;
}

export interface MapOrdersOptions {
  /** Order id prefix; the id is `<prefix>-<order number>`. Default "HB". */
  prefix?: string;
  /** VAT when `lineInfo` has none. Default 20. */
  vatRate?: number;
  lineInfo?: (sku: string, line: HepsiburadaOrderLine) => LineInfo | null | undefined;
}

/**
 * Groups lines into store orders by order number. When a line shows up in several streams (open,
 * then packaged …) the entry from the later stream wins, as in the source.
 */
export function mapOrders(entries: readonly LineInContext[], o: MapOrdersOptions = {}): ImportedMarketplaceOrder[] {
  const byLine = new Map<string, LineInContext>();
  for (const e of entries) {
    const key = `${e.line.orderNumber}|${e.line.id}`;
    const prev = byLine.get(key);
    if (!prev || e.rank >= prev.rank) byLine.set(key, e);
  }
  const groups = new Map<string, LineInContext[]>();
  for (const e of byLine.values()) groups.set(e.line.orderNumber, [...(groups.get(e.line.orderNumber) ?? []), e]);
  const out: ImportedMarketplaceOrder[] = [];
  for (const [orderNumber, list] of groups) {
    const latest = [...list].sort((a, b) => b.rank - a.rank)[0]!;
    const currency = (latest.line.totalPrice?.currency ?? latest.line.price?.currency ?? "TRY").toUpperCase().replace(/^TL$/, "TRY");
    const lines: ImportedLine[] = list.map(({ line }) => {
      const sku = clean(line.merchantSku) ?? clean(line.sku) ?? String(line.id);
      const qty = Math.max(1, Math.trunc(line.quantity));
      const total = minor(line.totalPrice);
      const unit = minor(line.price) ?? (total !== null ? Math.round(total / qty) : 0);
      const discount = total !== null ? Math.max(0, unit * qty - total) : (minor(line.merchantDiscount?.totalPrice) ?? 0);
      const info = o.lineInfo?.(sku, line) ?? {};
      return {
        sku,
        name: clean(line.productName) ?? sku,
        qty,
        unit,
        discount,
        vatRate: info.vatRate ?? o.vatRate ?? 20,
        ...(info.productId ? { productId: info.productId } : {}),
        ...(info.variantId ? { variantId: info.variantId } : {}),
        ...(info.category ? { category: info.category } : {}),
      };
    });
    const first = latest.line;
    const address = latest.shippingAddress ?? first.shippingAddress ?? first.invoice?.address ?? null;
    const buyer = buyerFrom({
      fullName: clean(address?.name) ?? first.customerName,
      email: address?.email ?? first.invoice?.address?.email,
      phone: address?.phoneNumber,
      address: address?.address,
      city: address?.city,
      district: address?.town ?? address?.district,
      zipCode: address?.postalCode,
      country: address?.countryCode,
    });
    const placedMs = parseHepsiburadaDate(first.orderDate) ?? 0;
    const updatedMs = Math.max(placedMs, ...list.map((e) => parseHepsiburadaDate(e.updatedAt) ?? 0));
    const tracking = clean(latest.trackingNumber) ? { carrier: carrierIdFromName(latest.cargoCompany), number: latest.trackingNumber!.trim() } : undefined;
    const id = `${o.prefix ?? "HB"}-${orderNumber}`;
    out.push({
      externalId: orderNumber,
      marketplace: HEPSIBURADA,
      order: paidOrderFrom({ id, marketplace: HEPSIBURADA, placedAt: new Date(placedMs).toISOString(), quote: quoteFromLines(lines, { currency }), buyer, note: `Hepsiburada ${orderNumber}`, paymentId: orderNumber }),
      externalStatus: latest.status,
      status: mapOrderStatus(latest.status),
      updatedAt: new Date(updatedMs).toISOString(),
      ...(tracking ? { tracking } : {}),
    });
  }
  return out;
}

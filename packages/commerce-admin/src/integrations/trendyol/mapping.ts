/**
 * Pure mappers from Trendyol wire shapes to the store's shapes (ported from vMarketing's
 * trendyol/mapping.ts, retargeted from vMarketing's core inputs to `@vamos-ui/react/commerce`).
 * SKU rule: a listing's seller code is its stock code, falling back to the barcode; stock and price
 * writes and order lines identify an item by barcode, so the barcode is the mapping's externalId.
 */
import type { OrderStatus } from "@vamos-ui/react/commerce/server";
import { fromMajor, quoteFromLines, type ImportedLine } from "../shared/money";
import { buyerFrom, carrierIdFromName, paidOrderFrom, type ImportedMarketplaceOrder, type MarketplaceListing } from "../shared/marketplace";
import type { TrendyolOrderLine, TrendyolProduct, TrendyolShipmentPackage } from "./types";

export const TRENDYOL = "trendyol";

const clean = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Seller code of a listing: stock code, else barcode. */
export const variantSkuOf = (item: Pick<TrendyolProduct, "stockCode" | "barcode">): string => clean(item.stockCode) ?? item.barcode;

export function listingOf(item: TrendyolProduct): MarketplaceListing {
  return {
    externalId: item.barcode,
    sku: variantSkuOf(item),
    barcode: item.barcode,
    title: item.title,
    price: fromMajor(item.salePrice),
    listPrice: fromMajor(item.listPrice),
    quantity: Math.max(0, Math.trunc(item.quantity ?? 0)),
    active: !item.archived && item.approved !== false && item.onSale !== false && !item.rejected && !item.blacklisted && !item.locked,
  };
}

const ORDER_STATUS: Readonly<Record<string, OrderStatus>> = {
  created: "paid",
  verified: "paid",
  picking: "processing",
  invoiced: "processing",
  repack: "processing",
  unpacked: "processing",
  shipped: "shipped",
  atcollectionpoint: "shipped",
  undelivered: "shipped",
  delivered: "delivered",
  cancelled: "cancelled",
  unsupplied: "cancelled",
  returned: "returned",
};

const statusKey = (s: string) => s.replace(/[_\s-]/g, "").toLowerCase();

/** Store status for a package status; "Awaiting" (payment not confirmed) → null: not imported yet. */
export function mapOrderStatus(status: string): OrderStatus | null {
  if (statusKey(status) === "awaiting") return null;
  return ORDER_STATUS[statusKey(status)] ?? "processing";
}

export const lineSku = (line: TrendyolOrderLine): string => clean(line.merchantSku) ?? clean(line.barcode) ?? clean(line.sku) ?? String(line.id);

export interface LineInfo {
  productId?: string;
  variantId?: string;
  vatRate?: number;
  category?: string;
}

export interface MapOrderOptions {
  /** Order id prefix; the id is `<prefix>-<package id>`. Default "TY". */
  prefix?: string;
  /** VAT when `lineInfo` has none. Default 20. */
  vatRate?: number;
  lineInfo?: (sku: string, line: TrendyolOrderLine) => LineInfo | null | undefined;
}

/**
 * One shipment package → one store order (an order split into packages becomes one store order per
 * package). Trendyol collects the payment, so imported orders are paid; prices include VAT.
 */
export function mapOrder(pkg: TrendyolShipmentPackage, o: MapOrderOptions = {}): ImportedMarketplaceOrder | null {
  const status = mapOrderStatus(pkg.status);
  if (!status) return null;
  const currency = (pkg.currencyCode ?? pkg.lines[0]?.currencyCode ?? "TRY").replace(/^TL$/, "TRY");
  const lines: ImportedLine[] = pkg.lines.map((line) => {
    const sku = lineSku(line);
    const info = o.lineInfo?.(sku, line) ?? {};
    return {
      sku,
      name: line.productName,
      qty: Math.max(1, Math.trunc(line.quantity)),
      unit: fromMajor(line.amount),
      discount: fromMajor(line.discount ?? 0),
      vatRate: info.vatRate ?? o.vatRate ?? 20,
      ...(info.productId ? { productId: info.productId } : {}),
      ...(info.variantId ? { variantId: info.variantId } : {}),
      ...(info.category ? { category: info.category } : {}),
    };
  });
  const ship = pkg.shipmentAddress ?? pkg.invoiceAddress ?? null;
  const buyer = buyerFrom({
    firstName: pkg.customerFirstName ?? ship?.firstName,
    lastName: pkg.customerLastName ?? ship?.lastName,
    fullName: ship?.fullName,
    email: pkg.customerEmail,
    phone: ship?.phone,
    address: [clean(ship?.address1) ?? clean(ship?.fullAddress), clean(ship?.address2)].filter(Boolean).join(" "),
    city: ship?.city,
    district: ship?.district,
    zipCode: ship?.postalCode,
    country: ship?.countryCode,
    company: pkg.invoiceAddress?.company,
  });
  const placedAt = new Date(pkg.orderDate).toISOString();
  const id = `${o.prefix ?? "TY"}-${pkg.id}`;
  const tracking = pkg.cargoTrackingNumber !== null && pkg.cargoTrackingNumber !== undefined && String(pkg.cargoTrackingNumber).trim() ? { carrier: carrierIdFromName(pkg.cargoProviderName), number: String(pkg.cargoTrackingNumber).trim() } : undefined;
  return {
    externalId: String(pkg.id),
    marketplace: TRENDYOL,
    order: paidOrderFrom({ id, marketplace: TRENDYOL, placedAt, quote: quoteFromLines(lines, { currency }), buyer, note: `Trendyol ${pkg.orderNumber}`, paymentId: pkg.orderNumber }),
    externalStatus: pkg.status,
    status,
    updatedAt: new Date(pkg.lastModifiedDate).toISOString(),
    ...(tracking ? { tracking } : {}),
  };
}

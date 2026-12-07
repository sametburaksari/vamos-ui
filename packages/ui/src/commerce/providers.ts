/**
 * Interfaces for the store's outside services. Only the contracts live here; implementations
 * (an e-Arşiv integrator, Trendyol, Hepsiburada …) come as separate modules so a shop installs
 * only what it uses. React-free, types only.
 *
 * ```ts
 * const invoices: InvoiceProvider = myEarsivProvider({ ... });
 * const issued = await invoices.issue({ order, kind: "e-arsiv" });
 * await orders.log(order.id, "note", `invoice ${issued.number}`);
 *
 * const trendyol: MarketplaceAdapter = ...;
 * for await (const o of trendyol.pullOrders({ since })) await orders.recordPayment(o.order);
 * await trendyol.pushStock([{ sku: "MUG-SAND", quantity: 12 }]);
 * ```
 */
import type { PaidOrder } from "./order";
import type { StoredOrder } from "./orders";

export type InvoiceKind = "e-arsiv" | "e-fatura";

export interface IssuedInvoice {
  /** Provider's id (UUID / ETTN). */
  id: string;
  /** Invoice number ("ABC2026000000123"). */
  number: string;
  kind: InvoiceKind;
  issuedAt: string;
  /** Minor units incl. VAT. */
  total: number;
  /** A link to the PDF when the provider hosts one. */
  pdfUrl?: string;
  status: "issued" | "cancelled" | "pending" | "error";
  message?: string;
}

/** Issues e-Arşiv / e-Fatura documents for orders through an integrator. */
export interface InvoiceProvider {
  readonly id: string;
  /**
   * Issues the invoice for an order. `kind` defaults to what the buyer qualifies for (e-Fatura when
   * the company tax number is registered as an e-invoice user). Must be idempotent per order id.
   */
  issue(input: { order: StoredOrder; kind?: InvoiceKind; note?: string }): Promise<IssuedInvoice>;
  /** Cancels (e-Arşiv) or starts the return process (e-Fatura) for an issued invoice. */
  cancel(invoiceId: string, reason?: string): Promise<IssuedInvoice>;
  /** The PDF bytes. */
  getPdf(invoiceId: string): Promise<Uint8Array>;
  /** Current status (pending documents become issued asynchronously at some integrators). */
  get?(invoiceId: string): Promise<IssuedInvoice | null>;
  /** Whether a tax number is a registered e-Fatura user. */
  isEInvoiceUser?(taxNumber: string): Promise<boolean>;
}

/** A marketplace order brought into the store, in the store's own order shape. */
export interface MarketplaceOrder {
  /** The marketplace's order id / package id. */
  externalId: string;
  marketplace: string;
  /** Converted order; `id` should be stable per external id so pulling twice is harmless. */
  order: PaidOrder;
  /** Marketplace status text ("Created", "Picking", "Shipped" …). */
  externalStatus?: string;
  /** When the marketplace last changed it (ISO). */
  updatedAt?: string;
  /** Shipment the marketplace already assigned. */
  tracking?: { carrier: string; number: string; url?: string };
}

/** Link between a store SKU and the marketplace's product. */
export interface MarketplaceProductMapping {
  sku: string;
  /** Marketplace barcode / listing id. */
  externalId: string;
  /** Marketplace-specific price, minor units incl. VAT; omitted = the store price. */
  price?: number;
  /** Units to list there; omitted = the store's available stock. */
  quantityCap?: number;
}

/** Sells the store's products on a marketplace (Trendyol, Hepsiburada, N11, Amazon …). */
export interface MarketplaceAdapter {
  readonly id: string;
  readonly name: string;
  /** Orders created or changed since `since` (ISO time), oldest first. */
  pullOrders(q: { since: string; until?: string }): AsyncIterable<MarketplaceOrder>;
  /** Sets the listed quantity per SKU. Returns the SKUs the marketplace refused, with reasons. */
  pushStock(items: { sku: string; quantity: number }[]): Promise<{ sku: string; error: string }[]>;
  /** Sets prices per SKU (minor units incl. VAT; `listPrice` = strike-through). */
  pushPrices(items: { sku: string; price: number; listPrice?: number }[]): Promise<{ sku: string; error: string }[]>;
  /** Current mappings. */
  listMappings(): Promise<MarketplaceProductMapping[]>;
  /** Creates or updates mappings (and listings, when the marketplace allows creating them). */
  saveMappings(mappings: MarketplaceProductMapping[]): Promise<void>;
  /** Tells the marketplace an order shipped (carrier + tracking number). */
  confirmShipment?(externalId: string, shipment: { carrier: string; trackingNumber: string }): Promise<void>;
}

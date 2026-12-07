// Typed calls to the commerce routes through the shell's `client.request`. Browser-safe: types only
// from the store core, no server code.
import type { AdminClient } from "@vamos-ui/builder";
import type { CarrierInfo, IssuedInvoice, OrderStatus, OrderSummary, Product, Reservation, ReturnRequest, StockLevel, StockMovement, StoredOrder } from "@vamos-ui/react/commerce/server";
import type { ShippingConfig, StoreSettings, StoredCoupon } from "../api/config";
import type { MarketplaceState, InvoiceRecord } from "../api/services";

export type { ShippingConfig, StoreSettings, StoredCoupon, MarketplaceState, InvoiceRecord };
export type { OrderStatus, OrderSummary, Product, ReturnRequest, StockLevel, StockMovement, StoredOrder, IssuedInvoice, Reservation };

export interface Meta {
  currency: string;
  statuses: OrderStatus[];
  transitions: Record<OrderStatus, OrderStatus[]>;
  carriers: { id: string; name: string; verified: boolean; api: boolean }[];
  defaultCarrier: string | null;
  refunds: { provider: string; cancel: boolean }[];
  invoices: { configured: boolean; id?: string };
  marketplaces: { id: string; name: string }[];
  cron: boolean;
  notificationKinds: string[];
  mail: boolean;
}

export interface Overview {
  currency: string;
  today: string;
  ordersToday: number;
  revenueToday: number;
  toFulfil: number;
  pendingReturns: number;
  lowStock: { sku: string; available: number; lowStockAt?: number; productId?: string; name?: string; variant?: string }[];
  series: { day: string; revenue: number; orders: number }[];
  latest: OrderSummary[];
}

export interface OrderDetail {
  order: StoredOrder;
  version: number;
  transitions: OrderStatus[];
  refundable: number;
  refund: { provider: string | null; available: boolean; cancel: boolean };
  returns: ReturnRequest[];
  returnDeadline: string | null;
  invoice: IssuedInvoice | null;
  customerOrders: OrderSummary[];
}

export interface ProductRow {
  id: string;
  name: string;
  slug: string;
  status: Product["status"];
  price: number;
  image: Product["images"][number] | null;
  variants: number;
  categories: string[];
  sku: string | null;
  stock: number | null;
  updatedAt: string;
}

export interface StockRow {
  sku: string;
  onHand: number;
  reserved: number;
  available: number | null;
  lowStockAt: number | null;
  allowBackorder: boolean;
  tracked: boolean;
  productId?: string;
  name?: string;
  variant?: string;
}

/** Product body for create/update: images may be `{ assetId, alt }` (resolved by the server). */
export type ProductBody = Partial<Omit<Product, "id" | "createdAt" | "updatedAt" | "images" | "variants">> & {
  images?: (Product["images"][number] | { assetId: string; alt?: string })[];
  variants?: (Omit<Product["variants"][number], "id"> & { id?: string })[];
};

const enc = encodeURIComponent;
const qs = (q: Record<string, string | number | boolean | undefined | null>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
};

export function commerceApi(client: AdminClient) {
  const r = client.request;
  return {
    meta: () => r<Meta>("GET", "/commerce/meta"),
    overview: () => r<Overview>("GET", "/commerce/overview"),

    products: (q: { q?: string; status?: string } = {}) => r<ProductRow[]>("GET", `/commerce/products${qs(q)}`),
    product: (id: string) => r<{ product: Product; version: number; stock: Record<string, StockLevel | null> }>("GET", `/commerce/products/${enc(id)}`),
    createProduct: (body: ProductBody) => r<{ product: Product; version: number }>("POST", "/commerce/products", body),
    updateProduct: (id: string, body: ProductBody & { baseVersion?: number }) => r<{ product: Product; version: number }>("PATCH", `/commerce/products/${enc(id)}`, body),
    deleteProduct: (id: string) => r<void>("DELETE", `/commerce/products/${enc(id)}`),

    stock: (q: { q?: string; low?: boolean } = {}) => r<StockRow[]>("GET", `/commerce/inventory${qs({ q: q.q, low: q.low ? 1 : undefined })}`),
    stockOf: (sku: string) => r<{ sku: string; level: StockLevel | null; movements: StockMovement[]; cursor?: string }>("GET", `/commerce/inventory/${enc(sku)}`),
    setStock: (sku: string, body: { onHand?: number; lowStockAt?: number | null; allowBackorder?: boolean }) => r<StockLevel>("PUT", `/commerce/inventory/${enc(sku)}`, body),
    adjustStock: (sku: string, body: { delta: number; reason: string; ref?: string }) => r<StockLevel>("POST", `/commerce/inventory/${enc(sku)}/adjust`, body),

    orders: (q: { status?: string; q?: string; from?: string; to?: string; cursor?: string; limit?: number } = {}) => r<{ items: OrderSummary[]; cursor?: string }>("GET", `/commerce/orders${qs(q)}`),
    order: (id: string) => r<OrderDetail>("GET", `/commerce/orders/${enc(id)}`),
    setStatus: (id: string, to: OrderStatus, o: { message?: string; baseVersion?: number } = {}) => r<{ order: StoredOrder; version: number }>("POST", `/commerce/orders/${enc(id)}/status`, { to, ...o }),
    addNote: (id: string, text: string) => r<{ order: StoredOrder }>("POST", `/commerce/orders/${enc(id)}/notes`, { text }),
    setTracking: (id: string, body: { carrier: string; number?: string; url?: string; markShipped?: boolean }) => r<{ order: StoredOrder }>("POST", `/commerce/orders/${enc(id)}/tracking`, body),
    refund: (id: string, body: { amount: number; reason?: string; manual?: boolean; ref?: string }) => r<{ order: StoredOrder }>("POST", `/commerce/orders/${enc(id)}/refund`, body),
    cancel: (id: string, body: { reason?: string; refund?: boolean; restock?: boolean; manual?: boolean } = {}) => r<{ order: StoredOrder }>("POST", `/commerce/orders/${enc(id)}/cancel`, body),
    issueInvoice: (id: string) => r<IssuedInvoice>("POST", `/commerce/orders/${enc(id)}/invoice`, {}),
    cancelInvoice: (id: string, reason?: string) => r<IssuedInvoice>("POST", `/commerce/orders/${enc(id)}/invoice/cancel`, reason ? { reason } : {}),

    returns: (status?: string) => r<ReturnRequest[]>("GET", `/commerce/returns${qs({ status })}`),
    createReturn: (body: { orderId: string; lines: { lineIndex: number; qty: number }[]; reason: string; note?: string }) => r<ReturnRequest>("POST", "/commerce/returns", body),
    returnAction: (id: string, action: "approve" | "reject" | "receive", body: { message?: string; restock?: boolean } = {}) => r<ReturnRequest>("POST", `/commerce/returns/${enc(id)}/${action}`, body),
    refundReturn: (id: string, body: { manual?: boolean; ref?: string } = {}) => r<ReturnRequest>("POST", `/commerce/returns/${enc(id)}/refund`, body),

    coupons: () => r<StoredCoupon[]>("GET", "/commerce/coupons"),
    saveCoupon: (previousCode: string, body: Omit<StoredCoupon, "createdAt" | "updatedAt">) => r<StoredCoupon>("PUT", `/commerce/coupons/${enc(previousCode)}`, body),
    deleteCoupon: (code: string) => r<void>("DELETE", `/commerce/coupons/${enc(code)}`),

    shipping: () => r<{ config: ShippingConfig; version: number; registry: (CarrierInfo & { verified: boolean })[]; apiCarriers: { id: string; name: string }[] }>("GET", "/commerce/shipping"),
    saveShipping: (config: ShippingConfig, baseVersion?: number) => r<{ config: ShippingConfig; version: number }>("PUT", "/commerce/shipping", { config, ...(baseVersion !== undefined ? { baseVersion } : {}) }),
    settings: () => r<{ settings: StoreSettings; version: number }>("GET", "/commerce/settings"),
    saveSettings: (settings: StoreSettings, baseVersion?: number) => r<{ settings: StoreSettings; version: number }>("PUT", "/commerce/settings", { settings, ...(baseVersion !== undefined ? { baseVersion } : {}) }),

    marketplaces: () => r<{ id: string; name: string; state: MarketplaceState }[]>("GET", "/commerce/marketplaces"),
    syncMarketplace: (id: string) => r<MarketplaceState>("POST", `/commerce/marketplaces/${enc(id)}/sync`, {}),
    invoices: () => r<{ configured: boolean; provider: string | null; items: InvoiceRecord[] }>("GET", "/commerce/invoices"),
  };
}

export type CommerceApi = ReturnType<typeof commerceApi>;

/**
 * What the marketplace adapters share: SKU ↔ listing mappings over a `DataStore`, automatic
 * mapping by SKU/barcode, the buyer/order builder for imported orders, and
 * `syncMarketplaceOrders`, which pulls orders into the store's order repo idempotently.
 *
 * ```ts
 * const trendyolShop = trendyol({ sellerId, apiKey, apiSecret, store });
 * const report = await syncMarketplaceOrders({ adapter: trendyolShop, orders, inventory, since });
 * const { mappings } = autoMap(await trendyolShop.listListings(), await products.list());
 * await trendyolShop.saveMappings(mappings);
 * ```
 */
import { memoryStore, listAll, isConflict, type DataStore } from "@vamos-ui/react/data";
import { canTransition, ORDER_TRANSITIONS, type Inventory, type OrderRepo, type OrderStatus, type Product } from "@vamos-ui/react/commerce/server";
import type { MarketplaceAdapter, MarketplaceOrder, MarketplaceProductMapping } from "@vamos-ui/react/commerce/server";
import type { OrderBuyer, PaidOrder, Quote } from "@vamos-ui/react/commerce";

// ------------------------------------------------------------------ mappings

export const MARKETPLACE_MAPPINGS = "marketplace_mappings";

export interface MappingStore {
  list(): Promise<MarketplaceProductMapping[]>;
  get(sku: string): Promise<MarketplaceProductMapping | null>;
  save(mappings: readonly MarketplaceProductMapping[]): Promise<void>;
  remove(sku: string): Promise<boolean>;
}

/** Mappings of one marketplace in `marketplace_mappings` (key `<marketplace>|<sku>`). Memory when no store is given. */
export function mappingStore(marketplace: string, store: DataStore = memoryStore()): MappingStore {
  const key = (sku: string) => `${marketplace}|${sku}`;
  return {
    async list() {
      return (await listAll<MarketplaceProductMapping>(store, MARKETPLACE_MAPPINGS, { prefix: `${marketplace}|` })).map((r) => r.value);
    },
    async get(sku) {
      return (await store.get<MarketplaceProductMapping>(MARKETPLACE_MAPPINGS, key(sku)))?.value ?? null;
    },
    async save(mappings) {
      for (const m of mappings) {
        const sku = String(m?.sku ?? "").trim();
        const externalId = String(m?.externalId ?? "").trim();
        if (!sku || !externalId) throw new TypeError(`${marketplace}: a mapping needs sku and externalId`);
        if (m.price !== undefined && !(Number.isInteger(m.price) && m.price > 0)) throw new TypeError(`${marketplace}: mapping price for ${sku} must be positive minor units`);
        if (m.quantityCap !== undefined && !(Number.isInteger(m.quantityCap) && m.quantityCap >= 0)) throw new TypeError(`${marketplace}: quantityCap for ${sku} must be a whole number`);
        await store.put(MARKETPLACE_MAPPINGS, key(sku), { ...m, sku, externalId });
      }
    },
    async remove(sku) {
      return store.delete(MARKETPLACE_MAPPINGS, key(sku));
    },
  };
}

/** A listing on the marketplace, the same shape for every adapter. */
export interface MarketplaceListing {
  /** What stock/price writes identify it by (Trendyol barcode, Hepsiburada SKU). */
  externalId: string;
  /** The seller's code on the marketplace (stock code / merchant SKU). */
  sku: string;
  barcode?: string;
  title: string;
  /** Minor units incl. VAT. */
  price: number;
  listPrice?: number;
  quantity: number;
  active: boolean;
}

export interface AutoMapResult {
  mappings: MarketplaceProductMapping[];
  /** Store SKUs no listing matched. */
  unmatchedSkus: string[];
  /** Listings no store SKU matched. */
  unmatchedListings: MarketplaceListing[];
}

/**
 * Pairs store SKUs with listings: first the barcode (`Product.barcode` / variant barcode ==
 * listing barcode), then the SKU (== listing stock code / merchant SKU), case-insensitive.
 */
export function autoMap(listings: readonly MarketplaceListing[], products: readonly Pick<Product, "sku" | "barcode" | "variants">[]): AutoMapResult {
  const norm = (s: string | undefined) => (s ?? "").trim().toUpperCase();
  const byBarcode = new Map<string, MarketplaceListing>();
  const bySku = new Map<string, MarketplaceListing>();
  for (const l of listings) {
    if (l.barcode) byBarcode.set(norm(l.barcode), l);
    bySku.set(norm(l.sku), l);
  }
  const items: { sku: string; barcode?: string }[] = [];
  for (const p of products) {
    if (p.variants?.length) for (const v of p.variants) items.push({ sku: v.sku, ...(v.barcode ? { barcode: v.barcode } : {}) });
    else if (p.sku) items.push({ sku: p.sku, ...(p.barcode ? { barcode: p.barcode } : {}) });
  }
  const used = new Set<string>();
  const mappings: MarketplaceProductMapping[] = [];
  const unmatchedSkus: string[] = [];
  for (const it of items) {
    const hit = (it.barcode && byBarcode.get(norm(it.barcode))) || bySku.get(norm(it.sku));
    if (hit && !used.has(hit.externalId)) {
      used.add(hit.externalId);
      mappings.push({ sku: it.sku, externalId: hit.externalId });
    } else unmatchedSkus.push(it.sku);
  }
  return { mappings, unmatchedSkus, unmatchedListings: listings.filter((l) => !used.has(l.externalId)) };
}

// ------------------------------------------------------------------- orders

/** A pulled order with what the sync needs beyond `MarketplaceOrder`. */
export interface ImportedMarketplaceOrder extends MarketplaceOrder {
  /** The store status the marketplace status maps to. */
  status: OrderStatus;
  /** Last change on the marketplace (ISO); pulls come oldest first by it. */
  updatedAt: string;
  tracking?: { carrier: string; number: string; url?: string };
}

export interface BuyerParts {
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  district?: string | null;
  zipCode?: string | null;
  country?: string | null;
  company?: string | null;
  taxNumber?: string | null;
  taxOffice?: string | null;
  identityNumber?: string | null;
}

const clean = (v: string | null | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** `OrderBuyer` from loose marketplace fields; "" where the marketplace sends nothing. */
export function buyerFrom(p: BuyerParts): OrderBuyer {
  let name = clean(p.firstName);
  let surname = clean(p.lastName);
  if (!name && !surname) {
    const parts = (clean(p.fullName) ?? "").split(/\s+/).filter(Boolean);
    surname = parts.length > 1 ? parts.pop() : undefined;
    name = parts.join(" ") || undefined;
  }
  const taxNumber = clean(p.taxNumber);
  const company = clean(p.company);
  const identityNumber = clean(p.identityNumber);
  return {
    name: name ?? "",
    surname: surname ?? "",
    email: clean(p.email) ?? "",
    phone: clean(p.phone) ?? "",
    address: clean(p.address) ?? "",
    city: clean(p.city) ?? "",
    ...(clean(p.district) ? { district: clean(p.district) } : {}),
    ...(clean(p.zipCode) ? { zipCode: clean(p.zipCode) } : {}),
    country: clean(p.country) ?? "TR",
    ...(identityNumber ? { identityNumber } : {}),
    ...(company || taxNumber ? { company: { name: company ?? "", ...(clean(p.taxOffice) ? { taxOffice: clean(p.taxOffice) } : {}), ...(taxNumber ? { taxNumber } : {}) } } : {}),
  };
}

/**
 * The store's paid-order shape for a marketplace order. `PaidOrder.provider` is typed
 * "iyzico" | "paytr" in @vamos-ui/react; the order repo stores any string, so the marketplace id is
 * passed through (see the WP-F report: the type should widen to `string`).
 */
export function paidOrderFrom(input: { id: string; marketplace: string; placedAt: string; quote: Quote; buyer: OrderBuyer; note?: string; paymentId?: string }): PaidOrder {
  return {
    v: 1,
    id: input.id,
    createdAt: input.placedAt,
    locale: "tr",
    quote: input.quote,
    buyer: input.buyer,
    ...(input.note ? { note: input.note } : {}),
    paidAt: input.placedAt,
    provider: input.marketplace as PaidOrder["provider"],
    ...(input.paymentId ? { paymentId: input.paymentId } : {}),
  };
}

/** Shortest allowed path from → to through the order status machine (refund states only as the target). */
export function statusPath(from: OrderStatus, to: OrderStatus): OrderStatus[] | null {
  if (from === to) return [];
  const skip = new Set<OrderStatus>(["refunded", "partially_refunded"]);
  const prev = new Map<OrderStatus, OrderStatus>();
  const queue: OrderStatus[] = [from];
  const seen = new Set<OrderStatus>([from]);
  while (queue.length) {
    const cur = queue.shift()!;
    for (const next of ORDER_TRANSITIONS[cur] ?? []) {
      if (seen.has(next) || (skip.has(next) && next !== to)) continue;
      seen.add(next);
      prev.set(next, cur);
      if (next === to) {
        const path: OrderStatus[] = [to];
        let p = cur;
        while (p !== from) {
          path.unshift(p);
          p = prev.get(p)!;
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

export interface SyncReport {
  created: number;
  updated: number;
  unchanged: number;
  errors: { externalId: string; error: string }[];
  /** Newest `updatedAt` seen: pass it as the next `since`. */
  newest?: string;
}

export interface SyncOptions {
  adapter: MarketplaceAdapter;
  orders: Pick<OrderRepo, "recordPayment" | "transition" | "setTracking" | "get">;
  since: string;
  until?: string;
  /** When given, stock of new (not cancelled) orders is taken off with `adjust` (reason `marketplace:<id>`). */
  inventory?: Pick<Inventory, "adjust">;
  /** Audit name on status changes. Default the adapter id. */
  by?: string;
}

/**
 * Pulls orders since `since` and writes them to the order repo. Idempotent: an order is created
 * once (`recordPayment`), later pulls only move it forward along the status machine (paid →
 * processing → shipped → delivered, cancelled, return_requested → returned) and set tracking.
 * Changes the machine does not allow are skipped, never forced.
 */
export async function syncMarketplaceOrders(o: SyncOptions): Promise<SyncReport> {
  const report: SyncReport = { created: 0, updated: 0, unchanged: 0, errors: [] };
  const by = o.by ?? o.adapter.id;
  for await (const pulled of o.adapter.pullOrders({ since: o.since, ...(o.until ? { until: o.until } : {}) })) {
    const m = pulled as Partial<ImportedMarketplaceOrder> & MarketplaceOrder;
    try {
      const { order, created } = await o.orders.recordPayment(m.order);
      if (created && o.inventory && m.status !== "cancelled") {
        for (const l of m.order.quote.lines) if (l.sku) await o.inventory.adjust(l.sku, -l.qty, `marketplace:${o.adapter.id}`, { ref: order.id, by, allowNegative: true });
      }
      let changed = false;
      let current = order;
      if (m.tracking?.number && (!current.tracking || current.tracking.number !== m.tracking.number) && current.status !== "cancelled" && current.status !== "refunded") {
        current = await o.orders.setTracking(current.id, m.tracking, { by, markShipped: m.status !== undefined && m.status !== "processing" && m.status !== "paid" });
        changed = true;
      }
      const target = m.status;
      if (target && current.status !== target) {
        const path = statusPath(current.status, target);
        if (path) {
          for (const step of path) {
            if (!canTransition(current.status, step)) break;
            current = await o.orders.transition(current.id, step, { by, message: m.externalStatus ?? target });
          }
          changed = true;
        }
      }
      if (created) report.created++;
      else if (changed) report.updated++;
      else report.unchanged++;
      if (m.updatedAt && (!report.newest || m.updatedAt > report.newest)) report.newest = m.updatedAt;
    } catch (e) {
      if (isConflict(e)) report.errors.push({ externalId: m.externalId, error: "conflict" });
      else report.errors.push({ externalId: m.externalId, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return report;
}

/** Applies a mapping's price override and quantity cap to what the store wants to push. */
export function applyMapping<T extends { sku: string }>(items: readonly T[], mappings: ReadonlyMap<string, MarketplaceProductMapping>, kind: "stock" | "price"): T[] {
  return items.map((it) => {
    const m = mappings.get(it.sku);
    if (!m) return it;
    if (kind === "stock" && m.quantityCap !== undefined) {
      const q = (it as unknown as { quantity: number }).quantity;
      return { ...it, quantity: Math.min(q, m.quantityCap) };
    }
    if (kind === "price" && m.price !== undefined) return { ...it, price: m.price };
    return it;
  });
}

const CARRIER_NAMES: [RegExp, string][] = [
  [/yurt\s*i[cç]i/i, "yurtici"],
  [/aras/i, "aras"],
  [/mng|dhl\s*e-?commerce/i, "mng"],
  [/ptt/i, "ptt"],
  [/s[uü]rat/i, "surat"],
  [/hepsi\s*jet/i, "hepsijet"],
  [/kolay\s*gelsin/i, "kolaygelsin"],
  [/trendyol\s*express|\btex\b/i, "trendyol-express"],
  [/ups/i, "ups"],
  [/dhl/i, "dhl"],
];

/** Carrier registry id for a marketplace's carrier name ("Yurtiçi Kargo" → "yurtici"); unknown names pass through. */
export function carrierIdFromName(name: string | null | undefined): string {
  const n = (name ?? "").trim();
  return CARRIER_NAMES.find(([re]) => re.test(n))?.[1] ?? n;
}

/**
 * `trendyol(options)`: the store's `MarketplaceAdapter` for the Trendyol Seller API (apigw), ported
 * from vMarketing's trendyol adapter without its engine, tenants and secret store.
 *
 * - Auth: Basic (API key : API secret) and the `<sellerId> - SelfIntegration` User-Agent Trendyol
 *   requires. 429/5xx are retried with backoff.
 * - Orders: shipment packages in two-week windows (Trendyol refuses longer ones), ordered by
 *   PackageLastModifiedDate ascending; "Awaiting" packages (payment not confirmed) are skipped.
 * - Stock / price: the asynchronous price-and-inventory batch endpoint (≤ 1000 items per call,
 *   ≤ 20 000 units per barcode). Writes are accepted per batch; per-item failures appear later in
 *   Trendyol's batch result (`onBatch` gives the batch id).
 * - Mappings: store SKU → barcode in a `DataStore`; unmapped SKUs are looked up by stock code, then
 *   as a barcode.
 */
import type { DataStore } from "@vamos-ui/react/data";
import type { MarketplaceAdapter, MarketplaceProductMapping } from "@vamos-ui/react/commerce/server";
import { IntegrationError } from "../shared/errors";
import { basicAuth, buildUrl, jsonRequest, retryingFetch, type FetchLike, type RetryOptions } from "../shared/http";
import { toMajor } from "../shared/money";
import { applyMapping, mappingStore, type ImportedMarketplaceOrder, type MarketplaceListing } from "../shared/marketplace";
import { listingOf, mapOrder, TRENDYOL, type MapOrderOptions } from "./mapping";
import type { TrendyolBatchResponse, TrendyolErrorBody, TrendyolPage, TrendyolProduct, TrendyolShipmentPackage } from "./types";

export const TRENDYOL_API_BASE = "https://apigw.trendyol.com";
/** IP-whitelisted by Trendyol; unreachable without their approval. */
export const TRENDYOL_STAGE_API_BASE = "https://stageapigw.trendyol.com";
export const TRENDYOL_ORDER_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const TRENDYOL_MAX_PAGE_SIZE = 200;
export const TRENDYOL_MAX_BATCH_ITEMS = 1000;
export const TRENDYOL_MAX_QUANTITY = 20_000;

export interface TrendyolOptions extends Pick<MapOrderOptions, "prefix" | "vatRate" | "lineInfo"> {
  /** Seller (supplier) id. Env: TRENDYOL_SELLER_ID. */
  sellerId: string;
  /** Env: TRENDYOL_API_KEY. */
  apiKey: string;
  /** Env: TRENDYOL_API_SECRET. */
  apiSecret: string;
  /** Default production; `TRENDYOL_STAGE_API_BASE` for the stage gateway. Env: TRENDYOL_API_BASE. */
  baseUrl?: string;
  /** Where mappings live (collection `marketplace_mappings`). Default: memory. */
  store?: DataStore;
  fetch?: FetchLike;
  retry?: RetryOptions;
  now?: () => Date;
  pageSize?: number;
  /** Called with each accepted batch id. */
  onBatch?: (batchRequestId: string, kind: "stock" | "price") => void;
}

export function trendyolEnv(env: Record<string, string | undefined>): Pick<TrendyolOptions, "sellerId" | "apiKey" | "apiSecret" | "baseUrl"> {
  return { sellerId: env.TRENDYOL_SELLER_ID ?? "", apiKey: env.TRENDYOL_API_KEY ?? "", apiSecret: env.TRENDYOL_API_SECRET ?? "", ...(env.TRENDYOL_API_BASE ? { baseUrl: env.TRENDYOL_API_BASE } : {}) };
}

export type TrendyolAdapter = Omit<MarketplaceAdapter, "pullOrders"> & {
  pullOrders(q: { since: string; until?: string }): AsyncIterable<ImportedMarketplaceOrder>;
  /** Every listing of the seller (for mapping screens and `autoMap`). */
  listListings(): Promise<MarketplaceListing[]>;
  /** One listing by store SKU: the mapping's barcode, else stock code, else the SKU as barcode. */
  findListing(sku: string): Promise<MarketplaceListing | null>;
};

const detail = (body: unknown): string | null => {
  const b = body as TrendyolErrorBody;
  const first = Array.isArray(b?.errors) ? b.errors[0] : undefined;
  const text = first?.message ?? first?.key ?? b?.exception ?? null;
  return typeof text === "string" ? text : null;
};

export function trendyol(o: TrendyolOptions): TrendyolAdapter {
  const sellerId = (o.sellerId ?? "").trim();
  if (!sellerId || !o.apiKey || !o.apiSecret) throw new IntegrationError("config", "trendyol: sellerId, apiKey and apiSecret are required (TRENDYOL_SELLER_ID / TRENDYOL_API_KEY / TRENDYOL_API_SECRET)", { provider: TRENDYOL });
  const base = o.baseUrl ?? TRENDYOL_API_BASE;
  const fetch = retryingFetch(o.fetch ?? ((i, init) => globalThis.fetch(i, init)), o.retry);
  const now = o.now ?? (() => new Date());
  const pageSize = Math.min(TRENDYOL_MAX_PAGE_SIZE, Math.max(1, o.pageSize ?? TRENDYOL_MAX_PAGE_SIZE));
  const mappings = mappingStore(TRENDYOL, o.store);
  const seller = encodeURIComponent(sellerId);
  const headers = { authorization: basicAuth(o.apiKey, o.apiSecret), "user-agent": `${sellerId} - SelfIntegration` };
  const call = <T>(path: string, operation: string, query: Record<string, string | number | boolean | undefined> = {}, method: "GET" | "POST" = "GET", body?: unknown) =>
    jsonRequest<T>({ fetch, provider: TRENDYOL, method, url: buildUrl(base, path, query), headers, ...(body !== undefined ? { body } : {}), operation, secrets: [o.apiKey, o.apiSecret], detail });

  const productsPage = (query: Record<string, string | number | boolean | undefined>, operation: string) =>
    call<TrendyolPage<TrendyolProduct> | null>(`/integration/product/sellers/${seller}/products`, operation, query).then((p) => p ?? { page: 0, size: 0, totalElements: 0, totalPages: 0, content: [] });

  async function findItem(sku: string, barcode?: string): Promise<TrendyolProduct | null> {
    const attempts: Record<string, string>[] = [];
    if (barcode) attempts.push({ barcode });
    attempts.push({ stockCode: sku });
    if (sku !== barcode) attempts.push({ barcode: sku });
    for (const filter of attempts) {
      const hit = (await productsPage({ ...filter, page: 0, size: 1 }, "product lookup")).content[0];
      if (hit) return hit;
    }
    return null;
  }

  async function postBatch(items: Record<string, string | number>[], kind: "stock" | "price"): Promise<void> {
    for (let i = 0; i < items.length; i += TRENDYOL_MAX_BATCH_ITEMS) {
      const r = await call<TrendyolBatchResponse | null>(`/integration/inventory/sellers/${seller}/products/price-and-inventory`, "price and inventory update", {}, "POST", { items: items.slice(i, i + TRENDYOL_MAX_BATCH_ITEMS) });
      if (r?.batchRequestId) o.onBatch?.(r.batchRequestId, kind);
    }
  }

  async function mappingIndex(): Promise<Map<string, MarketplaceProductMapping>> {
    return new Map((await mappings.list()).map((m) => [m.sku, m]));
  }

  async function barcodeOf(sku: string, index: Map<string, MarketplaceProductMapping>): Promise<string | null> {
    return index.get(sku)?.externalId ?? (await findItem(sku))?.barcode ?? null;
  }

  return {
    id: TRENDYOL,
    name: "Trendyol",

    async *pullOrders({ since, until }) {
      const end = Math.min(until ? Date.parse(until) : Number.POSITIVE_INFINITY, now().getTime());
      let start = Date.parse(since);
      if (!Number.isFinite(start)) throw new TypeError("trendyol: since must be an ISO date");
      while (start < end) {
        const windowEnd = Math.min(start + TRENDYOL_ORDER_WINDOW_MS, end);
        for (let page = 0; ; page++) {
          const p = await call<TrendyolPage<TrendyolShipmentPackage> | null>(`/integration/order/sellers/${seller}/orders`, "list orders", {
            startDate: start,
            endDate: windowEnd,
            page,
            size: pageSize,
            orderByField: "PackageLastModifiedDate",
            orderByDirection: "ASC",
          });
          for (const pkg of p?.content ?? []) {
            const mapped = mapOrder(pkg, { ...(o.prefix ? { prefix: o.prefix } : {}), ...(o.vatRate !== undefined ? { vatRate: o.vatRate } : {}), ...(o.lineInfo ? { lineInfo: o.lineInfo } : {}) });
            if (mapped) yield mapped;
          }
          if (!p?.content?.length || page + 1 >= (p.totalPages ?? 0)) break;
        }
        start = windowEnd;
      }
    },

    async pushStock(items) {
      const errors: { sku: string; error: string }[] = [];
      const index = await mappingIndex();
      const queued: { barcode: string; quantity: number }[] = [];
      for (const it of applyMapping(items, index, "stock")) {
        const quantity = Math.trunc(it.quantity);
        if (!Number.isFinite(quantity) || quantity < 0 || quantity > TRENDYOL_MAX_QUANTITY) {
          errors.push({ sku: it.sku, error: `quantity must be 0-${TRENDYOL_MAX_QUANTITY}` });
          continue;
        }
        const barcode = await barcodeOf(it.sku, index);
        if (!barcode) errors.push({ sku: it.sku, error: "no Trendyol listing for this SKU" });
        else queued.push({ barcode, quantity });
      }
      if (queued.length) await postBatch(queued, "stock");
      return errors;
    },

    async pushPrices(items) {
      const errors: { sku: string; error: string }[] = [];
      const index = await mappingIndex();
      const queued: { barcode: string; listPrice: number; salePrice: number }[] = [];
      for (const it of applyMapping(items, index, "price")) {
        if (!(Number.isInteger(it.price) && it.price > 0)) {
          errors.push({ sku: it.sku, error: "price must be positive minor units" });
          continue;
        }
        // No strike-through price → list price = sale price (Trendyol needs both).
        const list = it.listPrice ?? it.price;
        if (it.price > list) {
          errors.push({ sku: it.sku, error: "sale price cannot exceed the list price" });
          continue;
        }
        const barcode = await barcodeOf(it.sku, index);
        if (!barcode) errors.push({ sku: it.sku, error: "no Trendyol listing for this SKU" });
        else queued.push({ barcode, listPrice: toMajor(list), salePrice: toMajor(it.price) });
      }
      if (queued.length) await postBatch(queued, "price");
      return errors;
    },

    listMappings: () => mappings.list(),
    saveMappings: (list) => mappings.save(list),

    async listListings() {
      const out: MarketplaceListing[] = [];
      for (let page = 0; ; page++) {
        const p = await productsPage({ page, size: pageSize }, "list products");
        out.push(...p.content.map(listingOf));
        if (!p.content.length || page + 1 >= p.totalPages) break;
      }
      return out;
    },

    async findListing(sku) {
      const mapped = (await mappings.get(sku))?.externalId;
      const item = await findItem(sku, mapped);
      return item ? listingOf(item) : null;
    },
  };
}

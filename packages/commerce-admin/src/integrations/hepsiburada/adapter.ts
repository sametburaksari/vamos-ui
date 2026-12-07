/**
 * `hepsiburada(options)`: the store's `MarketplaceAdapter` for the Hepsiburada Marketplace API,
 * ported from vMarketing's adapter without its engine, tenants and secret store.
 *
 * - Auth: Basic (integration user : password) and the integration user name as User-Agent.
 * - Services: listing (stock/price uploads, listings) and order management (OMS); each has a
 *   production host and an SIT host that answers only test merchants Hepsiburada opens on request.
 * - Orders: open lines, then packaged / shipped / delivered packages, then cancelled lines, each
 *   filtered by begindate/enddate (Istanbul time); an order seen in several lists takes the state
 *   of the later list. Yielded oldest first by last status change.
 * - Stock / price: asynchronous uploads (≤ 4000 items per call, ≤ 50 000 units); a single selling
 *   price (`listPrice` is ignored). Hepsilojistik (fulfilled by Hepsiburada) stock is theirs.
 */
import type { DataStore } from "@vamos-ui/react/data";
import type { MarketplaceAdapter, MarketplaceProductMapping } from "@vamos-ui/react/commerce/server";
import { IntegrationError } from "../shared/errors";
import { basicAuth, buildUrl, jsonRequest, retryingFetch, type FetchLike, type RetryOptions } from "../shared/http";
import { toMajor } from "../shared/money";
import { applyMapping, mappingStore, type ImportedMarketplaceOrder, type MarketplaceListing } from "../shared/marketplace";
import { HEPSIBURADA, hepsiburadaDateParam, listingOf, mapOrders, packageLines, type LineInContext, type MapOrdersOptions } from "./mapping";
import type { HepsiburadaErrorBody, HepsiburadaListing, HepsiburadaListingPage, HepsiburadaOrderLine, HepsiburadaOrderPage, HepsiburadaPackage, HepsiburadaUploadResponse } from "./types";

export type HepsiburadaEnvironment = "production" | "test";

export interface HepsiburadaBaseUrls {
  listing: string;
  orders: string;
}

export const HEPSIBURADA_BASE_URLS: Readonly<Record<HepsiburadaEnvironment, HepsiburadaBaseUrls>> = {
  production: { listing: "https://listing-external.hepsiburada.com", orders: "https://oms-external.hepsiburada.com" },
  test: { listing: "https://listing-external-sit.hepsiburada.com", orders: "https://oms-external-sit.hepsiburada.com" },
};

export const HEPSIBURADA_MAX_LISTING_PAGE = 1000;
export const HEPSIBURADA_MAX_ORDER_PAGE = 50;
export const HEPSIBURADA_MAX_UPLOAD_ITEMS = 4000;
export const HEPSIBURADA_MAX_QUANTITY = 50_000;
export const HEPSIBURADA_MERCHANT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Order lists read in sequence; later lists hold newer states. */
export const HEPSIBURADA_ORDER_STREAMS = [
  { key: "open", path: "orders", shape: "lines", status: "Open" },
  { key: "packaged", path: "packages", shape: "packages", status: "Packaged" },
  { key: "shipped", path: "packages/shipped", shape: "packages", status: "InTransit" },
  { key: "delivered", path: "packages/delivered", shape: "packages", status: "Delivered" },
  { key: "cancelled", path: "orders/cancelled", shape: "lines", status: "Cancelled" },
] as const;

export interface HepsiburadaOptions extends Pick<MapOrdersOptions, "prefix" | "vatRate" | "lineInfo"> {
  /** Merchant id (UUID from the merchant panel). Env: HEPSIBURADA_MERCHANT_ID. */
  merchantId: string;
  /** Integration user name. Env: HEPSIBURADA_USERNAME. */
  username: string;
  /** Env: HEPSIBURADA_PASSWORD. */
  password: string;
  /** "production" (default) or "test" (SIT hosts). Env: HEPSIBURADA_MODE=test. */
  environment?: HepsiburadaEnvironment;
  baseUrls?: Partial<HepsiburadaBaseUrls>;
  store?: DataStore;
  fetch?: FetchLike;
  retry?: RetryOptions;
  now?: () => Date;
  /** Called with each accepted upload id. */
  onUpload?: (uploadId: string, kind: "stock" | "price") => void;
}

export function hepsiburadaEnv(env: Record<string, string | undefined>): Pick<HepsiburadaOptions, "merchantId" | "username" | "password" | "environment"> {
  const mode = env.HEPSIBURADA_MODE?.trim().toLowerCase();
  return { merchantId: env.HEPSIBURADA_MERCHANT_ID ?? "", username: env.HEPSIBURADA_USERNAME ?? "", password: env.HEPSIBURADA_PASSWORD ?? "", environment: mode === "test" || mode === "sandbox" || mode === "sit" ? "test" : "production" };
}

export type HepsiburadaAdapter = Omit<MarketplaceAdapter, "pullOrders"> & {
  pullOrders(q: { since: string; until?: string }): AsyncIterable<ImportedMarketplaceOrder>;
  listListings(): Promise<MarketplaceListing[]>;
  findListing(sku: string): Promise<MarketplaceListing | null>;
};

function detail(body: unknown): string | null {
  const r = body as HepsiburadaErrorBody;
  let text: unknown = r?.message ?? r?.detail ?? r?.title ?? r?.error ?? null;
  if (!text && r?.errors) {
    if (Array.isArray(r.errors)) {
      const first: unknown = r.errors[0];
      text = typeof first === "string" ? first : (first as { message?: string } | undefined)?.message;
    } else text = Object.values(r.errors)[0]?.[0];
  }
  return typeof text === "string" && text ? text : null;
}

export function hepsiburada(o: HepsiburadaOptions): HepsiburadaAdapter {
  const merchantId = (o.merchantId ?? "").trim();
  if (!HEPSIBURADA_MERCHANT_ID_RE.test(merchantId)) throw new IntegrationError("config", "hepsiburada: merchantId must be the UUID from the merchant panel (HEPSIBURADA_MERCHANT_ID)", { provider: HEPSIBURADA });
  if (!o.username || !o.password) throw new IntegrationError("config", "hepsiburada: username and password are required (HEPSIBURADA_USERNAME / HEPSIBURADA_PASSWORD)", { provider: HEPSIBURADA });
  const urls = { ...HEPSIBURADA_BASE_URLS[o.environment ?? "production"], ...o.baseUrls };
  const fetch = retryingFetch(o.fetch ?? ((i, init) => globalThis.fetch(i, init)), o.retry);
  const now = o.now ?? (() => new Date());
  const mappings = mappingStore(HEPSIBURADA, o.store);
  const merchant = encodeURIComponent(merchantId);
  const headers = { authorization: basicAuth(o.username, o.password), "user-agent": o.username };
  const call = <T>(base: string, path: string, operation: string, query: Record<string, string | number | undefined> = {}, method: "GET" | "POST" = "GET", body?: unknown) =>
    jsonRequest<T>({ fetch, provider: HEPSIBURADA, method, url: buildUrl(base, path, query), headers, ...(body !== undefined ? { body } : {}), operation, secrets: [o.password], detail });

  async function listingsPage(offset: number, limit: number, extra: Record<string, string> = {}): Promise<HepsiburadaListingPage> {
    const p = await call<HepsiburadaListingPage | null>(urls.listing, `/listings/merchantid/${merchant}`, "list listings", { offset, limit, ...extra });
    return { totalCount: p?.totalCount ?? 0, limit: p?.limit ?? limit, offset: p?.offset ?? offset, listings: p?.listings ?? [] };
  }

  async function findListing(merchantSku: string): Promise<HepsiburadaListing | null> {
    return (await listingsPage(0, 10, { merchantSkuList: merchantSku })).listings.find((l) => l.merchantSku.trim() === merchantSku) ?? null;
  }

  async function upload(kind: "stock" | "price", items: Record<string, string | number>[]): Promise<void> {
    for (let i = 0; i < items.length; i += HEPSIBURADA_MAX_UPLOAD_ITEMS) {
      const r = await call<HepsiburadaUploadResponse | null>(urls.listing, `/listings/merchantid/${merchant}/${kind}-uploads`, `${kind} upload`, {}, "POST", items.slice(i, i + HEPSIBURADA_MAX_UPLOAD_ITEMS));
      if (r?.id) o.onUpload?.(r.id, kind);
    }
  }

  async function resolve(sku: string, index: Map<string, MarketplaceProductMapping>): Promise<string | null> {
    return index.get(sku)?.externalId ?? (await findListing(sku))?.hepsiburadaSku ?? null;
  }

  const mapOptions: MapOrdersOptions = { ...(o.prefix ? { prefix: o.prefix } : {}), ...(o.vatRate !== undefined ? { vatRate: o.vatRate } : {}), ...(o.lineInfo ? { lineInfo: o.lineInfo } : {}) };

  return {
    id: HEPSIBURADA,
    name: "Hepsiburada",

    async *pullOrders({ since, until }) {
      const begin = Date.parse(since);
      if (!Number.isFinite(begin)) throw new TypeError("hepsiburada: since must be an ISO date");
      const end = Math.min(until ? Date.parse(until) : Number.POSITIVE_INFINITY, now().getTime());
      const entries: LineInContext[] = [];
      for (const [rank, stream] of HEPSIBURADA_ORDER_STREAMS.entries()) {
        const [area, ...rest] = stream.path.split("/");
        const path = `/${area}/merchantid/${merchant}${rest.length ? `/${rest.join("/")}` : ""}`;
        for (let offset = 0; ; ) {
          const body = await call<HepsiburadaOrderPage<HepsiburadaOrderLine | HepsiburadaPackage> | (HepsiburadaOrderLine | HepsiburadaPackage)[] | null>(urls.orders, path, `list ${stream.key} orders`, {
            offset,
            limit: HEPSIBURADA_MAX_ORDER_PAGE,
            begindate: hepsiburadaDateParam(begin),
            enddate: hepsiburadaDateParam(end),
          });
          const items = Array.isArray(body) ? body : (body?.items ?? []);
          const total = Array.isArray(body) || !body ? null : (body.totalCount ?? null);
          if (stream.shape === "lines") for (const line of items as HepsiburadaOrderLine[]) entries.push({ line, status: line.status?.trim() || stream.status, rank, updatedAt: line.lastStatusUpdateDate ?? null });
          else entries.push(...packageLines(items as HepsiburadaPackage[], stream.status, rank));
          offset += items.length;
          const more = items.length > 0 && (total === null ? items.length >= HEPSIBURADA_MAX_ORDER_PAGE : offset < total);
          if (!more) break;
        }
      }
      const orders = mapOrders(entries, mapOptions).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
      for (const order of orders) yield order;
    },

    async pushStock(items) {
      const errors: { sku: string; error: string }[] = [];
      const index = new Map((await mappings.list()).map((m) => [m.sku, m]));
      const queued: Record<string, string | number>[] = [];
      for (const it of applyMapping(items, index, "stock")) {
        const quantity = Math.trunc(it.quantity);
        if (!Number.isFinite(quantity) || quantity < 0 || quantity > HEPSIBURADA_MAX_QUANTITY) {
          errors.push({ sku: it.sku, error: `quantity must be 0-${HEPSIBURADA_MAX_QUANTITY}` });
          continue;
        }
        const hbSku = await resolve(it.sku, index);
        if (!hbSku) errors.push({ sku: it.sku, error: "no Hepsiburada listing for this SKU" });
        else queued.push({ hepsiburadaSku: hbSku, merchantSku: it.sku, availableStock: quantity });
      }
      if (queued.length) await upload("stock", queued);
      return errors;
    },

    async pushPrices(items) {
      const errors: { sku: string; error: string }[] = [];
      const index = new Map((await mappings.list()).map((m) => [m.sku, m]));
      const queued: Record<string, string | number>[] = [];
      for (const it of applyMapping(items, index, "price")) {
        if (!(Number.isInteger(it.price) && it.price > 0)) {
          errors.push({ sku: it.sku, error: "price must be positive minor units" });
          continue;
        }
        const hbSku = await resolve(it.sku, index);
        if (!hbSku) errors.push({ sku: it.sku, error: "no Hepsiburada listing for this SKU" });
        else queued.push({ hepsiburadaSku: hbSku, merchantSku: it.sku, price: toMajor(it.price) });
      }
      if (queued.length) await upload("price", queued);
      return errors;
    },

    listMappings: () => mappings.list(),
    saveMappings: (list) => mappings.save(list),

    async listListings() {
      const out: MarketplaceListing[] = [];
      for (let offset = 0; ; ) {
        const p = await listingsPage(offset, HEPSIBURADA_MAX_LISTING_PAGE);
        out.push(...p.listings.map(listingOf));
        offset += p.listings.length;
        if (!p.listings.length || offset >= p.totalCount) break;
      }
      return out;
    },

    async findListing(sku) {
      const mapped = (await mappings.get(sku))?.externalId;
      if (mapped) {
        const all = await this.listListings();
        return all.find((l) => l.externalId === mapped) ?? null;
      }
      const l = await findListing(sku);
      return l ? listingOf(l) : null;
    },
  };
}

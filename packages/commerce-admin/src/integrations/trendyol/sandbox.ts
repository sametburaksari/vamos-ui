/**
 * In-process emulation of the Trendyol Seller API endpoints the adapter calls (same paths, query
 * parameters, Basic auth + User-Agent, JSON shapes, paging, the two-week order window and error
 * statuses), ported from vMarketing's sandbox. Deterministic, fictional fixtures: 8 models /
 * 13 barcodes and 18 shipment packages spread over the 30 days before `now`. Any credentials work
 * except values containing "invalid" (401). Use it in tests and demos: `trendyol({ fetch: sb.fetch })`.
 */
import { base64ToUtf8 } from "../shared/http";
import type { TrendyolOrderLine, TrendyolProduct, TrendyolShipmentPackage } from "./types";
import { TRENDYOL_MAX_PAGE_SIZE, TRENDYOL_ORDER_WINDOW_MS } from "./adapter";

export const TRENDYOL_SANDBOX_HOSTS = ["apigw.trendyol.com", "stageapigw.trendyol.com"];

export interface TrendyolSandboxBatch {
  batchRequestId: string;
  items: Record<string, unknown>[];
  /** Barcodes the batch did not know. */
  failed: string[];
}

export interface TrendyolSandbox {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  products: TrendyolProduct[];
  orders: TrendyolShipmentPackage[];
  batches: TrendyolSandboxBatch[];
  calls: { method: string; path: string; query: Record<string, string>; status: number }[];
  /** The next `times` requests whose path contains `pathPart` answer with `status`. */
  failNext(pathPart: string, status: number, times?: number, headers?: Record<string, string>): void;
}

function lcg(seed: number): () => number {
  let state = (seed % 2147483647) + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

interface Model {
  main: string;
  title: string;
  brand: string;
  category: string;
  price: number;
  axis?: { name: string; values: string[] };
  flags?: Partial<Pick<TrendyolProduct, "approved" | "archived" | "onSale">>;
}

const MODELS: Model[] = [
  { main: "TY-TSHIRT", title: "Pamuklu Basic Tişört Beyaz", brand: "Örnek Tekstil", category: "T-Shirt", price: 249.9, axis: { name: "Beden", values: ["S", "M", "L"] } },
  { main: "TY-KUPA", title: "El Yapımı Seramik Kupa 350 ml", brand: "Deneme Atölye", category: "Kupa", price: 189.5 },
  { main: "TY-TAHTA", title: "Bambu Kesme Tahtası Büyük Boy", brand: "Örnek Mutfak", category: "Kesme Tahtası", price: 149.0 },
  { main: "TY-KULAKLIK", title: "Kablosuz Bluetooth Kulaklık", brand: "Deneme Ses", category: "Kulaklık", price: 899.0, axis: { name: "Renk", values: ["Siyah", "Beyaz"] } },
  { main: "TY-SABUN", title: "Zeytinyağlı Sabun 3'lü", brand: "Örnek Bahçe", category: "Sabun", price: 119.9 },
  { main: "TY-ATKI", title: "Yün Örme Atkı Bordo", brand: "Örnek Tekstil", category: "Atkı", price: 279.0, flags: { archived: true, onSale: false } },
  { main: "TY-AYAKKABI", title: "Günlük Spor Ayakkabı", brand: "Deneme Adım", category: "Spor Ayakkabı", price: 1299.0, axis: { name: "Numara", values: ["41", "42", "43"] } },
  { main: "TY-LAMBA", title: "LED Dokunmatik Masa Lambası", brand: "Örnek Işık", category: "Masa Lambası", price: 349.0, flags: { approved: false, onSale: false } },
];

const DAY = 86_400_000;
const round2 = (v: number) => Math.round(v * 100) / 100;

export function buildTrendyolProducts(now: Date, seed = 11): TrendyolProduct[] {
  const rand = lcg(seed);
  const products: TrendyolProduct[] = [];
  let n = 0;
  MODELS.forEach((model, m) => {
    const contentId = 700_100_000 + m * 17;
    (model.axis?.values ?? [null]).forEach((value, v) => {
      n += 1;
      products.push({
        id: `ty-${String(n).padStart(4, "0")}`,
        productMainId: model.main,
        productContentId: contentId,
        barcode: `TESTBC${String(1000 + n * 7).padStart(8, "0")}`,
        stockCode: value === null ? model.main : `${model.main}-${value.toUpperCase()}`,
        title: model.title,
        brand: model.brand,
        categoryName: model.category,
        quantity: model.flags?.archived ? 0 : Math.floor(rand() * 80) + (v === 1 ? 0 : 3),
        listPrice: round2(model.price * (rand() > 0.5 ? 1.2 : 1)),
        salePrice: model.price,
        vatRate: model.category === "Sabun" ? 10 : 20,
        currencyType: "TRY",
        images: [{ url: `https://cdn.example.invalid/${model.main.toLowerCase()}-1.jpg` }],
        attributes: model.axis && value !== null ? [{ attributeId: 338, attributeName: model.axis.name, attributeValue: value }] : [],
        approved: model.flags?.approved ?? true,
        archived: model.flags?.archived ?? false,
        onSale: model.flags?.onSale ?? true,
        lastUpdateDate: now.getTime() - Math.floor(rand() * 60 * DAY),
      });
    });
  });
  return products;
}

const CITIES: [string, string, string][] = [
  ["İstanbul", "Kadıköy", "34710"],
  ["Ankara", "Çankaya", "06690"],
  ["İzmir", "Karşıyaka", "35530"],
  ["Bursa", "Nilüfer", "16110"],
];
const FIRST = ["Deniz", "Ece", "Can", "Ada", "Arda", "Ekin"];
const LAST = ["Örnek", "Deneme", "Test", "Taslak"];
const CARRIERS = ["Trendyol Express", "Yurtiçi Kargo", "Aras Kargo"];

/** Mostly delivered/shipped, a few in progress, cancelled, returned, unsupplied and one awaiting. */
const STATUSES = ["Delivered", "Delivered", "Shipped", "Cancelled", "Created", "Delivered", "Picking", "Shipped", "Returned", "Delivered", "Invoiced", "Delivered", "UnSupplied", "Shipped", "Delivered", "Created", "Awaiting", "Delivered"];

export function buildTrendyolOrders(products: readonly TrendyolProduct[], now: Date, seed = 23): TrendyolShipmentPackage[] {
  const rand = lcg(seed);
  const sellable = products.filter((p) => p.approved !== false && !p.archived);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  let orderNumber = 10_000_000_000;
  const out = STATUSES.map((status, i): TrendyolShipmentPackage => {
    // Packages 5 and 6 share one order number (an order split into two packages).
    if (i !== 6) orderNumber += 1 + Math.floor(rand() * 900);
    const orderDate = now.getTime() - (29 - i) * DAY - Math.floor(rand() * 20) * 3_600_000 - DAY / 2;
    const lastModifiedDate = Math.min(now.getTime() - 60_000, orderDate + Math.floor(rand() * 2 * DAY) + 3_600_000);
    const lines: TrendyolOrderLine[] = [];
    for (let l = 0; l < 1 + Math.floor(rand() * 2); l += 1) {
      const product = pick(sellable);
      const quantity = 1 + Math.floor(rand() * 2);
      const discount = rand() > 0.7 ? round2(product.salePrice * quantity * 0.1) : 0;
      lines.push({ id: 3_200_000_000 + i * 10 + l, quantity, productName: product.title, merchantSku: product.stockCode ?? product.barcode, barcode: product.barcode, sku: product.barcode, amount: product.salePrice, discount, price: round2(product.salePrice - discount / quantity), currencyCode: "TRY", orderLineItemStatusName: status });
    }
    const grossAmount = round2(lines.reduce((s, l) => s + l.amount * l.quantity, 0));
    const totalDiscount = round2(lines.reduce((s, l) => s + l.discount, 0));
    const [city, district, postalCode] = pick(CITIES);
    const firstName = pick(FIRST);
    const lastName = pick(LAST);
    const address = { firstName, lastName, fullName: `${firstName} ${lastName}`, address1: `Deneme Cad. No:${1 + Math.floor(rand() * 120)}`, city, district, postalCode, countryCode: "TR", phone: null };
    const histories = [{ createdDate: orderDate, status: "Created" }];
    if (["Shipped", "Delivered", "Returned"].includes(status)) histories.push({ createdDate: Math.min(lastModifiedDate, orderDate + DAY / 2), status: "Shipped" });
    return {
      id: 2_100_000_000 + i * 13,
      orderNumber: String(orderNumber),
      orderDate,
      status,
      lines,
      grossAmount,
      totalDiscount,
      totalPrice: round2(grossAmount - totalDiscount),
      currencyCode: "TRY",
      customerFirstName: firstName,
      customerLastName: lastName,
      customerEmail: `buyer+${100 + i}@example.com`,
      customerId: 50_000_000 + i * 101,
      shipmentAddress: address,
      invoiceAddress: address,
      cargoTrackingNumber: ["Shipped", "Delivered", "Returned"].includes(status) ? 7_330_000_000 + i : null,
      cargoProviderName: pick(CARRIERS),
      packageHistories: histories,
      lastModifiedDate,
    };
  });
  return out.sort((a, b) => a.lastModifiedDate - b.lastModifiedDate);
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const errorBody = (status: number, exception: string, message: string) => json(status, { timestamp: 0, exception, errors: [{ key: exception, message }] });
const pageOf = <T>(items: readonly T[], page: number, size: number) => ({ page, size, totalElements: items.length, totalPages: Math.ceil(items.length / size), content: items.slice(page * size, page * size + size) });

function intParam(q: URLSearchParams, name: string, fallback: number): number | null {
  const raw = q.get(name);
  if (raw === null) return fallback;
  return /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null;
}

export function createTrendyolSandbox(options: { now?: Date | (() => Date); seed?: number } = {}): TrendyolSandbox {
  const nowFn = typeof options.now === "function" ? options.now : () => (options.now as Date | undefined) ?? new Date();
  const createdAt = nowFn();
  const products = buildTrendyolProducts(createdAt, options.seed ?? 11);
  const orders = buildTrendyolOrders(products, createdAt, (options.seed ?? 11) + 12);
  const batches: TrendyolSandboxBatch[] = [];
  const calls: TrendyolSandbox["calls"] = [];
  const faults: { pathPart: string; status: number; headers: Record<string, string> }[] = [];
  let sequence = 0;

  function authenticate(headers: Headers, sellerId: string): Response | null {
    const match = /^Basic\s+([A-Za-z0-9+/=]+)$/.exec((headers.get("authorization") ?? "").trim());
    if (!match) return errorBody(401, "ClientApiAuthenticationException", "Unauthorized");
    const decoded = base64ToUtf8(match[1]!);
    const sep = decoded.indexOf(":");
    const key = decoded.slice(0, sep);
    const secret = decoded.slice(sep + 1);
    if (sep <= 0 || !key || !secret || /invalid/i.test(key) || /invalid/i.test(secret) || /invalid/i.test(sellerId)) return errorBody(401, "ClientApiAuthenticationException", "Unauthorized");
    if (headers.get("user-agent") !== `${sellerId} - SelfIntegration`) return errorBody(403, "ClientApiForbiddenException", "User-Agent must be '<sellerId> - SelfIntegration'");
    return null;
  }

  function listProducts(q: URLSearchParams): Response {
    const page = intParam(q, "page", 0);
    const size = intParam(q, "size", 50);
    if (page === null || size === null || size < 1 || size > TRENDYOL_MAX_PAGE_SIZE) return errorBody(400, "ClientApiValidationException", `size must be between 1 and ${TRENDYOL_MAX_PAGE_SIZE}`);
    let items = products.slice();
    for (const [name, get] of [
      ["barcode", (p: TrendyolProduct) => p.barcode],
      ["stockCode", (p: TrendyolProduct) => p.stockCode],
    ] as const) {
      const v = q.get(name);
      if (v !== null) items = items.filter((p) => String(get(p)) === v);
    }
    return json(200, pageOf(items, page, size));
  }

  function listOrders(q: URLSearchParams): Response {
    const page = intParam(q, "page", 0);
    const size = intParam(q, "size", 50);
    if (page === null || size === null || size < 1 || size > TRENDYOL_MAX_PAGE_SIZE) return errorBody(400, "ClientApiValidationException", `size must be between 1 and ${TRENDYOL_MAX_PAGE_SIZE}`);
    const now = nowFn().getTime();
    const end = intParam(q, "endDate", now);
    const start = intParam(q, "startDate", (end ?? now) - TRENDYOL_ORDER_WINDOW_MS);
    if (start === null || end === null || end < start) return errorBody(400, "ClientApiValidationException", "startDate/endDate must be epoch milliseconds");
    if (end - start > TRENDYOL_ORDER_WINDOW_MS) return errorBody(400, "ClientApiValidationException", "Tarih aralığı en fazla 2 hafta olabilir");
    const byModified = q.get("orderByField") === "PackageLastModifiedDate";
    const dateOf = (o: TrendyolShipmentPackage) => (byModified ? o.lastModifiedDate : o.orderDate);
    const items = orders.filter((o) => dateOf(o) >= start && dateOf(o) <= end).sort((a, b) => dateOf(a) - dateOf(b) || a.id - b.id);
    if (q.get("orderByDirection") === "DESC") items.reverse();
    return json(200, pageOf(items, page, size));
  }

  function priceAndInventory(body: unknown): Response {
    const items = (body as { items?: unknown })?.items;
    if (!Array.isArray(items) || items.length === 0 || items.length > 1000) return errorBody(400, "ClientApiValidationException", "items must hold 1-1000 entries");
    const failed: string[] = [];
    for (const raw of items as Record<string, unknown>[]) {
      const barcode = typeof raw.barcode === "string" ? raw.barcode : "";
      const index = products.findIndex((p) => p.barcode === barcode);
      if (index === -1) {
        failed.push(barcode);
        continue;
      }
      const next = { ...products[index]! };
      if (typeof raw.quantity === "number") next.quantity = raw.quantity;
      if (typeof raw.listPrice === "number") next.listPrice = raw.listPrice;
      if (typeof raw.salePrice === "number") next.salePrice = raw.salePrice;
      next.lastUpdateDate = nowFn().getTime();
      products[index] = next;
    }
    sequence += 1;
    const batchRequestId = `sandbox-batch-${String(sequence).padStart(6, "0")}`;
    batches.push({ batchRequestId, items: items as Record<string, unknown>[], failed });
    return json(200, { batchRequestId });
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (!TRENDYOL_SANDBOX_HOSTS.includes(url.hostname)) return errorBody(404, "NotFound", "Unknown host");
    const fault = faults.findIndex((f) => url.pathname.includes(f.pathPart));
    if (fault !== -1) {
      const [hit] = faults.splice(fault, 1);
      return json(hit!.status, { exception: "SandboxFault", errors: [{ key: "sandbox", message: `Injected HTTP ${hit!.status}` }] }, hit!.headers);
    }
    const match = /^\/integration\/(product|inventory|order)\/sellers\/([^/]+)\/(.+)$/.exec(url.pathname);
    if (!match) return errorBody(404, "NotFound", "Unknown path");
    const [, area, sellerId, rest] = match as unknown as [string, string, string, string];
    const denied = authenticate(request.headers, decodeURIComponent(sellerId));
    if (denied) return denied;
    let body: unknown = null;
    if (request.method === "POST") {
      try {
        const text = await request.text();
        body = text ? JSON.parse(text) : null;
      } catch {
        return errorBody(400, "ClientApiValidationException", "Body is not JSON");
      }
    }
    if (area === "product" && rest === "products" && request.method === "GET") return listProducts(url.searchParams);
    if (area === "inventory" && rest === "products/price-and-inventory" && request.method === "POST") return priceAndInventory(body);
    if (area === "order" && rest === "orders" && request.method === "GET") return listOrders(url.searchParams);
    return errorBody(404, "NotFound", "Unknown path");
  }

  return {
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const response = await handle(request);
      const url = new URL(request.url);
      calls.push({ method: request.method, path: url.pathname, query: Object.fromEntries(url.searchParams.entries()), status: response.status });
      return response;
    },
    products,
    orders,
    batches,
    calls,
    failNext(pathPart, status, times = 1, headers = {}) {
      for (let i = 0; i < times; i += 1) faults.push({ pathPart, status, headers });
    },
  };
}

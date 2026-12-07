/**
 * In-process emulation of the Hepsiburada listing and order endpoints the adapter calls (same
 * hosts, paths, query parameters, Basic auth + User-Agent, offset paging, bare-array package lists
 * and error statuses), ported from vMarketing's sandbox. Deterministic, fictional fixtures: 6
 * models / 9 listings and 14 orders over the 30 days before `now` in every order state. Any
 * credentials work except values containing "invalid" (401).
 */
import { base64ToUtf8 } from "../shared/http";
import { HEPSIBURADA_MAX_ORDER_PAGE } from "./adapter";
import { ISTANBUL_OFFSET_MS } from "./mapping";
import type { HepsiburadaAddress, HepsiburadaListing, HepsiburadaOrderLine, HepsiburadaPackage } from "./types";

export const HEPSIBURADA_SANDBOX_HOSTS = ["listing-external.hepsiburada.com", "oms-external.hepsiburada.com", "listing-external-sit.hepsiburada.com", "oms-external-sit.hepsiburada.com"];

export type HepsiburadaSandboxState = "open" | "packaged" | "shipped" | "delivered" | "cancelled";

export interface HepsiburadaSandboxOrder {
  orderNumber: string;
  state: HepsiburadaSandboxState;
  packageNumber: string | null;
  /** Epoch ms of the last status change. */
  updatedAt: number;
  lines: HepsiburadaOrderLine[];
}

export interface HepsiburadaSandbox {
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  listings: HepsiburadaListing[];
  orders: HepsiburadaSandboxOrder[];
  uploads: { id: string; kind: "stock" | "price"; items: Record<string, unknown>[]; failed: string[] }[];
  calls: { method: string; host: string; path: string; query: Record<string, string>; status: number }[];
  failNext(pathPart: string, status: number, times?: number, headers?: Record<string, string>): void;
}

function lcg(seed: number): () => number {
  let state = (seed % 2147483647) + 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

const MODELS: { group: string; title: string; price: number; values?: string[] }[] = [
  { group: "HB-HAVLU", title: "Pamuklu Banyo Havlusu 70x140", price: 229.9, values: ["BEYAZ", "GRI"] },
  { group: "HB-CAYDANLIK", title: "Çelik Çaydanlık Takımı", price: 749.0 },
  { group: "HB-SWEAT", title: "Kapüşonlu Sweatshirt Lacivert", price: 459.9, values: ["S", "M", "L"] },
  { group: "HB-MATARA", title: "Paslanmaz Çelik Matara 750 ml", price: 299.0, values: ["SIYAH"] },
  { group: "HB-PATIK", title: "Bebek Örgü Patik", price: 149.9 },
  { group: "HB-KAHVE", title: "Türk Kahvesi 500 g", price: 279.0 },
];

const DAY = 86_400_000;
const round2 = (v: number) => Math.round(v * 100) / 100;

export function buildHepsiburadaListings(seed = 29): (HepsiburadaListing & { title: string })[] {
  const rand = lcg(seed);
  const out: (HepsiburadaListing & { title: string })[] = [];
  let n = 0;
  for (const m of MODELS) {
    for (const v of m.values ?? [null]) {
      n += 1;
      out.push({ hepsiburadaSku: `HBV0000${String(10_000 + n * 37).padStart(7, "0")}`, merchantSku: v ? `${m.group}-${v}` : m.group, price: round2(m.price * (rand() > 0.6 ? 0.9 : 1)), availableStock: n === 4 ? 0 : 1 + Math.floor(rand() * 60), isSalable: n !== 6, isSuspended: false, isLocked: false, isFrozen: false, isFulfilledByHB: false, title: m.title });
    }
  }
  return out;
}

const CITIES: [string, string, string][] = [
  ["İstanbul", "Üsküdar", "34662"],
  ["Ankara", "Keçiören", "06280"],
  ["İzmir", "Bornova", "35040"],
  ["Eskişehir", "Tepebaşı", "26010"],
];
const FIRST = ["Selin", "Ege", "Deniz", "Mert"];
const LAST = ["Örnek", "Deneme", "Taslak"];
const STATES: HepsiburadaSandboxState[] = ["delivered", "delivered", "shipped", "cancelled", "open", "delivered", "packaged", "shipped", "delivered", "open", "packaged", "cancelled", "shipped", "delivered"];

/** Istanbul local "yyyy-MM-ddTHH:mm:ss" (no offset), as the order service writes dates. */
const localIso = (ms: number) => new Date(ms + ISTANBUL_OFFSET_MS).toISOString().slice(0, 19);

export function buildHepsiburadaOrders(listings: readonly (HepsiburadaListing & { title: string })[], now: Date, seed = 41): HepsiburadaSandboxOrder[] {
  const rand = lcg(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(rand() * list.length)]!;
  return STATES.map((state, i) => {
    const orderDate = now.getTime() - (28 - i * 2) * DAY - Math.floor(rand() * 20) * 3_600_000;
    const updatedAt = Math.min(now.getTime() - 60_000, orderDate + Math.floor(rand() * 2 * DAY) + 3_600_000);
    const orderNumber = String(4_000_000_000 + i * 97);
    const [city, town, postalCode] = pick(CITIES);
    const name = `${pick(FIRST)} ${pick(LAST)}`;
    const address: HepsiburadaAddress = { name, address: `Deneme Cad. No:${1 + Math.floor(rand() * 90)}`, town, district: "Merkez", city, countryCode: "TR", postalCode, phoneNumber: null, email: `buyer+${1000 + i}@example.com` };
    const lines: HepsiburadaOrderLine[] = [];
    for (let l = 0; l < 1 + Math.floor(rand() * 2); l += 1) {
      const listing = pick(listings);
      const quantity = 1 + Math.floor(rand() * 2);
      lines.push({
        id: `li-${orderNumber}-${l + 1}`,
        orderNumber,
        orderDate: localIso(orderDate),
        status: state === "open" ? "Open" : state === "cancelled" ? "CancelledByCustomer" : null,
        sku: listing.hepsiburadaSku,
        merchantSku: listing.merchantSku,
        productName: listing.title,
        quantity,
        price: { amount: listing.price, currency: "TRY" },
        totalPrice: { amount: round2(listing.price * quantity), currency: "TRY" },
        customerName: name,
        customerId: `c-${70_000 + i}`,
        shippingAddress: address,
        invoice: { address },
        cargoCompany: "Hepsijet",
        lastStatusUpdateDate: localIso(updatedAt),
      });
    }
    return { orderNumber, state, packageNumber: state === "open" || state === "cancelled" ? null : `PKG${900_000 + i}`, updatedAt, lines };
  }).sort((a, b) => a.updatedAt - b.updatedAt);
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
const errorBody = (status: number, message: string) => json(status, { title: status === 401 ? "Unauthorized" : "Error", status, message });

function intParam(q: URLSearchParams, name: string, fallback: number): number | null {
  const raw = q.get(name);
  if (raw === null) return fallback;
  return /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : null;
}

/** "yyyy-MM-dd HH:mm" Istanbul time → epoch ms. */
function dateParam(q: URLSearchParams, name: string): number | null | undefined {
  const raw = q.get(name);
  if (raw === null) return undefined;
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(raw);
  return m ? Date.parse(`${m[1]}T${m[2]}:00Z`) - ISTANBUL_OFFSET_MS : null;
}

const PACKAGE_STATUS: Record<string, string> = { packaged: "Packaged", shipped: "InTransit", delivered: "Delivered" };

export function createHepsiburadaSandbox(options: { now?: Date | (() => Date); seed?: number } = {}): HepsiburadaSandbox {
  const nowFn = typeof options.now === "function" ? options.now : () => (options.now as Date | undefined) ?? new Date();
  const listings = buildHepsiburadaListings((options.seed ?? 17) + 12);
  const orders = buildHepsiburadaOrders(listings, nowFn(), (options.seed ?? 17) + 24);
  const uploads: HepsiburadaSandbox["uploads"] = [];
  const calls: HepsiburadaSandbox["calls"] = [];
  const faults: { pathPart: string; status: number; headers: Record<string, string> }[] = [];
  let sequence = 0;

  function authenticate(headers: Headers): Response | null {
    const match = /^Basic\s+([A-Za-z0-9+/=]+)$/.exec((headers.get("authorization") ?? "").trim());
    if (!match) return errorBody(401, "Authorization header is missing");
    const decoded = base64ToUtf8(match[1]!);
    const sep = decoded.indexOf(":");
    const user = sep > 0 ? decoded.slice(0, sep) : "";
    const password = sep > 0 ? decoded.slice(sep + 1) : "";
    if (!user || !password || /invalid/i.test(user) || /invalid/i.test(password)) return errorBody(401, "Kullanıcı adı veya şifre hatalı");
    if (headers.get("user-agent") !== user) return errorBody(403, "User-Agent must be the integration user name");
    return null;
  }

  function listListings(q: URLSearchParams): Response {
    const offset = intParam(q, "offset", 0);
    const limit = intParam(q, "limit", 100);
    if (offset === null || limit === null || limit < 1 || limit > 1000) return errorBody(400, "limit must be between 1 and 1000");
    let items = listings.map(({ title: _title, ...l }) => l);
    const skus = q.get("merchantSkuList");
    if (skus) {
      const wanted = new Set(skus.split(","));
      items = items.filter((l) => wanted.has(l.merchantSku));
    }
    return json(200, { totalCount: items.length, limit, offset, listings: items.slice(offset, offset + limit) });
  }

  function upload(kind: "stock" | "price", body: unknown): Response {
    if (!Array.isArray(body) || body.length === 0 || body.length > 4000) return errorBody(400, "Body must hold 1-4000 items");
    const failed: string[] = [];
    for (const raw of body as Record<string, unknown>[]) {
      const hbSku = typeof raw.hepsiburadaSku === "string" ? raw.hepsiburadaSku : "";
      const l = listings.find((x) => x.hepsiburadaSku === hbSku);
      if (!l) {
        failed.push(hbSku);
        continue;
      }
      if (kind === "stock" && typeof raw.availableStock === "number") l.availableStock = raw.availableStock;
      if (kind === "price" && typeof raw.price === "number") l.price = raw.price;
    }
    sequence += 1;
    const id = `00000000-0000-4000-9000-${String(sequence).padStart(12, "0")}`;
    uploads.push({ id, kind, items: body as Record<string, unknown>[], failed });
    return json(200, { id });
  }

  function listOrders(rest: string, q: URLSearchParams): Response {
    const offset = intParam(q, "offset", 0);
    const limit = intParam(q, "limit", HEPSIBURADA_MAX_ORDER_PAGE);
    if (offset === null || limit === null || limit < 1 || limit > HEPSIBURADA_MAX_ORDER_PAGE) return errorBody(400, `limit must be between 1 and ${HEPSIBURADA_MAX_ORDER_PAGE}`);
    const begin = dateParam(q, "begindate");
    const end = dateParam(q, "enddate");
    if (begin === null || end === null) return errorBody(400, "begindate/enddate must be yyyy-MM-dd HH:mm");
    const inWindow = (o: HepsiburadaSandboxOrder) => (begin === undefined || o.updatedAt >= begin) && (end === undefined || o.updatedAt < end + 60_000);
    const state: HepsiburadaSandboxState | null = rest === "orders" ? "open" : rest === "orders/cancelled" ? "cancelled" : rest === "packages" ? "packaged" : rest === "packages/shipped" ? "shipped" : rest === "packages/delivered" ? "delivered" : null;
    if (!state) return errorBody(404, "Unknown path");
    const matching = orders.filter((o) => o.state === state && inWindow(o));
    if (state === "open" || state === "cancelled") {
      const lines = matching.flatMap((o) => o.lines);
      return json(200, { totalCount: lines.length, limit, offset, items: lines.slice(offset, offset + limit) });
    }
    const packages: HepsiburadaPackage[] = matching.map((o) => ({
      packageNumber: o.packageNumber!,
      status: PACKAGE_STATUS[state] ?? state,
      orderDate: o.lines[0]!.orderDate,
      customerName: o.lines[0]!.customerName ?? null,
      cargoCompany: "Hepsijet",
      trackingNumber: state === "packaged" ? null : `HJ${o.orderNumber}`,
      shippingAddress: o.lines[0]!.shippingAddress ?? null,
      lastStatusUpdateDate: localIso(o.updatedAt),
      items: o.lines,
    }));
    return json(200, packages.slice(offset, offset + limit));
  }

  async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (!HEPSIBURADA_SANDBOX_HOSTS.includes(url.hostname)) return errorBody(404, "Unknown host");
    const fault = faults.findIndex((f) => url.pathname.includes(f.pathPart));
    if (fault !== -1) {
      const [hit] = faults.splice(fault, 1);
      return json(hit!.status, { title: "SandboxFault", message: `Injected HTTP ${hit!.status}` }, hit!.headers);
    }
    const denied = authenticate(request.headers);
    if (denied) return denied;
    let body: unknown = null;
    if (request.method === "POST") {
      try {
        const text = await request.text();
        body = text ? JSON.parse(text) : null;
      } catch {
        return errorBody(400, "Body is not JSON");
      }
    }
    if (url.hostname.startsWith("listing-external")) {
      const m = /^\/listings\/merchantid\/([^/]+)(?:\/(stock-uploads|price-uploads))?$/.exec(url.pathname);
      if (!m) return errorBody(404, "Unknown path");
      if (!m[2] && request.method === "GET") return listListings(url.searchParams);
      if (m[2] === "stock-uploads" && request.method === "POST") return upload("stock", body);
      if (m[2] === "price-uploads" && request.method === "POST") return upload("price", body);
      return errorBody(405, "Method not allowed");
    }
    const m = /^\/(orders|packages)\/merchantid\/[^/]+(?:\/([a-z]+))?$/.exec(url.pathname);
    if (!m || request.method !== "GET") return errorBody(404, "Unknown path");
    return listOrders(m[2] ? `${m[1]}/${m[2]}` : m[1]!, url.searchParams);
  }

  return {
    fetch: async (input, init) => {
      const request = new Request(input, init);
      const response = await handle(request);
      const url = new URL(request.url);
      calls.push({ method: request.method, host: url.hostname, path: url.pathname, query: Object.fromEntries(url.searchParams.entries()), status: response.status });
      return response;
    },
    listings,
    orders,
    uploads,
    calls,
    failNext(pathPart, status, times = 1, headers = {}) {
      for (let i = 0; i < times; i += 1) faults.push({ pathPart, status, headers });
    },
  };
}

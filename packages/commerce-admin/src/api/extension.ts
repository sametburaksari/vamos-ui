/**
 * `commerceAdmin(opts)`: the store admin's API as an `@vamos-ui/builder` extension. Mount it with
 * the builder's admin API and every route is served under `/admin/api/commerce/*`, behind the same
 * session, CSRF and permission checks:
 *
 * ```ts
 * // app/admin/api/[...path]/route.ts
 * import { createAdminApi } from "@vamos-ui/builder/server";
 * import { commerceAdmin, iyzicoRefunder } from "@vamos-ui/commerce-admin";
 * const api = createAdminApi({
 *   store, blobs, registry, mailer,
 *   extensions: [commerceAdmin({
 *     cronSecret: process.env.COMMERCE_CRON_SECRET,
 *     refunders: [iyzicoRefunder(createIyzicoClient({ apiKey: env.IYZICO_API_KEY, secretKey: env.IYZICO_SECRET_KEY, mode: "live" }))],
 *     mail: { send: myMailer, siteName: "Example Shop" },
 *   })],
 * });
 * export const GET = api, POST = api, PUT = api, PATCH = api, DELETE = api;
 * ```
 *
 * Cron: call `GET|POST /admin/api/commerce/cron` every few minutes with the header
 * `x-commerce-cron-secret: <secret>` (or `Authorization: Bearer <secret>`, which Vercel Cron sends).
 * It cancels unpaid orders past the payment window, releases expired stock holds, syncs
 * marketplaces and runs invoice jobs. POST callers also send `x-vamos-csrf: 1` (the API's CSRF rule).
 *
 * Permissions (owners and admins have all of them): `commerce.view` (read everything),
 * `commerce.orders` (order actions, refunds, returns, customer CSV), `commerce.products` (products,
 * stock, discount codes), `commerce.settings` (store settings, shipping). `shop_manager` gets all
 * four by default; change that with `roles`.
 */
import { z, ImageRefSchema, type ImageRef } from "@vamos-ui/react/blocks/schema";
import { DataConflictError, listAll, type DataStore } from "@vamos-ui/react/data";
import {
  getCarrier,
  listCarriers,
  trackingUrl,
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  ORDERS_BY_TIME,
  OrderNotFoundError,
  OrderTransitionError,
  RefundInProgressError,
  REFUND_HOLD_MS,
  quoteStockLines,
  ProductError,
  PRODUCTS,
  availableOf,
  variantName,
  type OrderStatus,
  type OrderSummary,
  type Product,
  type StoredOrder,
} from "@vamos-ui/react/commerce/server";
import { BuilderError, toImageRef, type Permission, type Role } from "@vamos-ui/builder";
import type { AdminContext, AdminExtension, AdminRoute, HttpMethod, RouteAccess } from "@vamos-ui/builder/server";
import { carrierTrackingUrl, CouponSchema, ShippingConfigSchema, StoreSettingsSchema, NOTIFICATION_KINDS } from "./config";
import { createServices, PAID_STATUSES, type CommerceServiceOptions, type CommerceServices, type MarketplaceState } from "./services";
import { csvMoney, csvResponse, htmlResponse, packingSlipHtml, receiptHtml, toCsv } from "./documents";
import { navLabels } from "./labels";
import { safeEqual } from "./safe-equal";

export const COMMERCE_PERMISSIONS = ["commerce.view", "commerce.orders", "commerce.products", "commerce.settings"] as const;
export type CommercePermission = (typeof COMMERCE_PERMISSIONS)[number];

export interface CommerceAdminOptions extends CommerceServiceOptions {
  /** Default: the admin API's store. Pass one to keep the shop in another database. */
  store?: DataStore;
  /** Admin UI path for nav links. Default "/admin". */
  adminPath?: string;
  /** ≥ 24 characters; enables the cron endpoint. Keep it in an environment variable. */
  cronSecret?: string;
  /** Roles that get each permission (owners and admins always have all). Default: shop_manager gets all four. */
  roles?: Partial<Record<CommercePermission, Role[]>>;
  /** Time zone for "today" on the overview. Default "Europe/Istanbul". */
  timeZone?: string;
}

const PERMISSION_LABELS: Record<CommercePermission, { en: string; tr: string }> = {
  "commerce.view": { en: "View the store (orders, products, stock)", tr: "Mağazayı görüntüleme (sipariş, ürün, stok)" },
  "commerce.orders": { en: "Manage orders, returns and refunds", tr: "Sipariş, iade ve para iadesi yönetimi" },
  "commerce.products": { en: "Manage products, stock and discount codes", tr: "Ürün, stok ve indirim kodu yönetimi" },
  "commerce.settings": { en: "Change store and shipping settings", tr: "Mağaza ve kargo ayarlarını değiştirme" },
};

// ---------------------------------------------------------------------------------------------
// Request schemas

const nullish = <T extends z.ZodType>(s: T) => s.nullish();
const money = z.number().int().min(0).max(10_000_000_00);
const AssetImage = z.object({ assetId: z.string().min(1).max(120), alt: z.union([z.string().max(300), z.record(z.string(), z.string().max(300))]).optional(), decorative: z.boolean().optional() }).strict();
const ImageInput = z.union([ImageRefSchema, AssetImage]);
const VariantInput = z.object({
  id: z.string().max(80).optional(),
  sku: z.string().trim().min(1).max(64),
  barcode: nullish(z.string().max(64)),
  options: z.record(z.string().max(40), z.string().max(80)).default({}),
  name: nullish(z.string().max(120)),
  price: nullish(z.number().int().positive()),
  compareAtPrice: nullish(money),
  weight: nullish(z.number().min(0)),
  desi: nullish(z.number().min(0)),
  image: nullish(ImageInput),
  available: nullish(z.boolean()),
});
const ProductFields = {
  name: z.string().trim().min(1).max(200),
  slug: nullish(z.string().max(96)),
  description: nullish(z.string().max(20_000)),
  status: z.enum(["draft", "active", "archived"]).optional(),
  price: z.number().int().positive(),
  compareAtPrice: nullish(money),
  vatRate: nullish(z.number().min(0).max(100)),
  sku: nullish(z.string().trim().max(64)),
  barcode: nullish(z.string().max(64)),
  weight: nullish(z.number().min(0)),
  desi: nullish(z.number().min(0)),
  itemType: nullish(z.enum(["PHYSICAL", "VIRTUAL"])),
  maxQty: nullish(z.number().int().min(1).max(999)),
  images: z.array(ImageInput).max(30).optional(),
  categories: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  options: z.array(z.object({ name: z.string().trim().min(1).max(40), values: z.array(z.string().trim().min(1).max(80)).max(100) })).max(3).optional(),
  variants: z.array(VariantInput).max(300).optional(),
  seo: nullish(z.object({ title: z.string().max(200).optional(), description: z.string().max(500).optional(), image: ImageRefSchema.optional(), noindex: z.boolean().optional() })),
};
const ProductCreate = z.object(ProductFields);
const ProductPatch = z.object(ProductFields).partial().extend({ baseVersion: z.number().int().nonnegative().optional() });

const StockSet = z.object({ onHand: z.number().int().min(0).max(10_000_000).optional(), lowStockAt: z.number().int().min(0).max(1_000_000).nullable().optional(), allowBackorder: z.boolean().optional() }).strict();
const StockAdjust = z.object({ delta: z.number().int().min(-10_000_000).max(10_000_000).refine((d) => d !== 0, "Not zero."), reason: z.string().trim().min(1).max(60), ref: z.string().max(120).optional() }).strict();
const StatusChange = z.object({ to: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]), message: z.string().max(500).optional(), baseVersion: z.number().int().optional() }).strict();
const NoteInput = z.object({ text: z.string().trim().min(1).max(4000) }).strict();
const TrackingInput = z.object({ carrier: z.string().trim().min(1).max(40), number: z.string().trim().max(80).optional(), url: z.string().max(500).regex(/^https:\/\//).optional(), markShipped: z.boolean().optional() }).strict();
const RefundInput = z.object({ amount: z.number().int().positive(), reason: z.string().max(200).optional(), manual: z.boolean().optional(), ref: z.string().max(120).optional() }).strict();
const CancelInput = z.object({ reason: z.string().max(200).optional(), refund: z.boolean().optional(), restock: z.boolean().optional(), manual: z.boolean().optional() }).strict().default({});
const ReturnCreate = z.object({ orderId: z.string().min(1).max(80), lines: z.array(z.object({ lineIndex: z.number().int().min(0), qty: z.number().int().min(1) })).min(1).max(100), reason: z.string().trim().min(1).max(200), note: z.string().max(2000).optional() }).strict();
const ReturnAction = z.object({ message: z.string().max(500).optional(), restock: z.boolean().optional() }).strict().default({});
const ReturnRefund = z.object({ manual: z.boolean().optional(), ref: z.string().max(120).optional(), amount: z.number().int().positive().optional() }).strict().default({});
const WithVersion = <T extends z.ZodRawShape>(shape: T) => z.object({ ...shape, baseVersion: z.number().int().nonnegative().optional() });

const dropNulls = <T extends Record<string, unknown>>(o: T): T => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) out[k] = v === null ? undefined : v && typeof v === "object" && !Array.isArray(v) ? dropNulls(v as Record<string, unknown>) : Array.isArray(v) ? v.map((x) => (x && typeof x === "object" && !Array.isArray(x) ? dropNulls(x as Record<string, unknown>) : x)) : v;
  return out as T;
};

// ---------------------------------------------------------------------------------------------

/** Store-core errors → the API's error shape. */
export function toApiError(e: unknown): unknown {
  if (e instanceof BuilderError) return e;
  if (e instanceof ProductError) {
    if (e.code === "not-found") return new BuilderError("not_found", "Product not found.");
    if (e.code === "slug-taken") return new BuilderError("slug_taken", "Another product uses this address.", [{ path: "slug", message: "Taken." }]);
    if (e.code === "sku-taken") return new BuilderError("conflict", e.message.replace(/^products: /, ""), [{ path: "sku", message: "Taken." }]);
    return new BuilderError("validation_failed", e.message.replace(/^products: /, ""));
  }
  if (e instanceof OrderNotFoundError) return new BuilderError("not_found", "Order not found.");
  if (e instanceof RefundInProgressError) return new BuilderError("conflict", "A refund for this order is already being sent. Wait a moment, then reload.");
  if (e instanceof OrderTransitionError) return new BuilderError("conflict", `The order cannot go from ${e.from} to ${e.to}.`);
  if (e instanceof DataConflictError) return new BuilderError("conflict", "Someone else changed this in the meantime. Reload and try again.");
  if (e instanceof z.ZodError) return new BuilderError("validation_failed", "Some fields are not valid.", e.issues.map((i) => ({ path: i.path.map(String).join("."), message: i.message })));
  if ((e instanceof RangeError || e instanceof TypeError) && /^(orders|returns|inventory|products|carriers): /.test(e.message)) {
    const msg = e.message.replace(/^\w+: /, "");
    return new BuilderError(/not found/.test(msg) ? "not_found" : "validation_failed", msg);
  }
  return e;
}

const fail = (code: ConstructorParameters<typeof BuilderError>[0], message: string, path?: string) => new BuilderError(code, message, path ? [{ path, message }] : undefined);

/** "YYYY-MM-DD" of an instant in a time zone. */
const dayOf = (at: Date | string, timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));

export function commerceAdmin(opts: CommerceAdminOptions = {}): AdminExtension {
  if (opts.cronSecret !== undefined && opts.cronSecret.length < 24) throw new TypeError("commerceAdmin: cronSecret must be at least 24 characters");
  const adminPath = (opts.adminPath ?? "/admin").replace(/\/+$/, "");
  const timeZone = opts.timeZone ?? "Europe/Istanbul";
  const cache = new WeakMap<DataStore, CommerceServices>();
  const servicesFor = (c: AdminContext): CommerceServices => {
    const store = opts.store ?? c.services.store;
    let s = cache.get(store);
    if (!s) cache.set(store, (s = createServices(store, opts)));
    return s;
  };
  const actor = (c: AdminContext) => c.user?.email ?? "system";

  type Handler = (c: AdminContext, s: CommerceServices) => unknown;
  const route = (method: HttpMethod, path: string, access: RouteAccess, fn: Handler): AdminRoute => ({
    method,
    path,
    access,
    handler: async (c) => {
      try {
        return await fn(c, servicesFor(c));
      } catch (e) {
        throw toApiError(e);
      }
    },
  });

  const mustOrder = async (s: CommerceServices, id: string) => {
    const o = await s.orders.get(id);
    if (!o) throw fail("not_found", "Order not found.");
    return o;
  };
  const orderVersion = async (s: CommerceServices, id: string) => (await s.store.get("orders", id))?.version ?? 0;
  /** What is left to refund, minus a refund that is being sent right now. */
  const refundable = (o: StoredOrder) => {
    const held = o.refundHold && Date.now() - Date.parse(o.refundHold.at) < REFUND_HOLD_MS ? o.refundHold.amount : 0;
    return Math.max(0, o.quote.total - o.refunded - held);
  };

  async function resolveImages(c: AdminContext, list: z.infer<typeof ImageInput>[] | undefined): Promise<ImageRef[] | undefined> {
    if (!list) return undefined;
    const out: ImageRef[] = [];
    for (const img of list) {
      if ("src" in img) {
        out.push(img as ImageRef);
        continue;
      }
      const media = c.services.media;
      if (!media) throw fail("not_found", "Media storage is not configured on this site.");
      const asset = await media.get(img.assetId);
      if (!asset) throw fail("not_found", "Image not found in the media library.", "images");
      out.push(toImageRef(asset, { ...(img.alt !== undefined ? { alt: img.alt } : {}), ...(img.decorative ? { decorative: true } : {}) }) as ImageRef);
    }
    return out;
  }

  async function productInput(c: AdminContext, body: Record<string, unknown>) {
    const clean = dropNulls(body);
    const images = await resolveImages(c, clean.images as z.infer<typeof ImageInput>[] | undefined);
    const variants = clean.variants as (z.infer<typeof VariantInput> & { image?: z.infer<typeof ImageInput> })[] | undefined;
    const resolvedVariants = variants ? await Promise.all(variants.map(async (v) => (v.image ? { ...v, image: (await resolveImages(c, [v.image]))![0] } : v))) : undefined;
    return { ...clean, ...(images ? { images } : {}), ...(resolvedVariants ? { variants: resolvedVariants } : {}) };
  }

  /** SKU → product name/variant for the stock list. */
  async function skuOwners(s: CommerceServices): Promise<Map<string, { productId: string; name: string; variant?: string }>> {
    const map = new Map<string, { productId: string; name: string; variant?: string }>();
    for (const p of await s.products.list()) {
      if (p.sku) map.set(p.sku, { productId: p.id, name: p.name });
      for (const v of p.variants) map.set(v.sku, { productId: p.id, name: p.name, variant: variantName(v) });
    }
    return map;
  }

  const RESTOCKED = "restocked";

  /**
   * Puts paid stock back once per order, under the same keys checkout reserved (the catalog SKU, else
   * "productId" / "productId:variantId"); lines that are not tracked are skipped.
   */
  async function restock(s: CommerceServices, o: StoredOrder, by: string, reason = "cancel") {
    const res = await s.inventory.reservation(o.id);
    if (res?.state === "held") {
      await s.inventory.release(o.id);
      return;
    }
    if (res?.state !== "committed") return;
    const latest = (await s.orders.get(o.id)) ?? o;
    if (latest.timeline.some((e) => e.type === "stock" && e.message === RESTOCKED)) return;
    await s.orders.log(o.id, "stock", RESTOCKED, by);
    for (const l of quoteStockLines(o.quote)) if (await s.inventory.get(l.sku)) await s.inventory.adjust(l.sku, l.qty, reason, { ref: o.id, by });
  }

  async function sendRefund(s: CommerceServices, o: StoredOrder, amount: number, o2: { manual?: boolean; reason?: string; ref?: string }, reference: string) {
    if (o2.manual) return { ref: o2.ref };
    const r = s.refunder(o.payment?.provider);
    if (!r) throw fail("bad_request", "No refund connection is set up for this payment provider. Refund outside the store and record it as manual.");
    const out = await r.refund({ order: o, amount, reference, ...(o2.reason ? { reason: o2.reason } : {}) });
    if (!out.ok) throw fail("bad_request", `The payment provider refused the refund: ${out.error ?? "unknown error"}`);
    return { ref: out.ref };
  }

  /**
   * Sends a refund at most once: claims it on the order (compare-and-set) before the provider is
   * called, so a double click or a retry gets a conflict instead of paying the buyer twice. The hold
   * is dropped when sending fails; `record` must pass `holdKey` on to `addRefund`.
   */
  async function refundOnce<T>(s: CommerceServices, orderId: string, amount: number, by: string, send: (held: StoredOrder, reference: string) => Promise<{ ref?: string }>, record: (sent: { ref?: string }, holdKey: string) => Promise<T>): Promise<T> {
    const { order: held, key, reference } = await s.orders.holdRefund(orderId, amount, { by });
    let sent: { ref?: string };
    try {
      sent = await send(held, reference);
    } catch (e) {
      await s.orders.releaseRefundHold(orderId, key).catch(() => undefined);
      throw e;
    }
    return record(sent, key);
  }

  const routes: AdminRoute[] = [
    // ---- overview & meta ----------------------------------------------------------------------
    route("GET", "/overview", "commerce.view", async (_c, s) => {
      const now = s.now();
      const days = 14;
      const from = new Date(now.getTime() - (days + 1) * 86_400_000).toISOString();
      const recent = (await listAll<OrderSummary>(s.store, ORDERS_BY_TIME, { start: from })).map((r) => r.value);
      const today = dayOf(now, timeZone);
      const series: { day: string; revenue: number; orders: number }[] = [];
      for (let i = days - 1; i >= 0; i--) series.push({ day: dayOf(new Date(now.getTime() - i * 86_400_000), timeZone), revenue: 0, orders: 0 });
      const byDay = new Map(series.map((d) => [d.day, d]));
      let ordersToday = 0;
      let revenueToday = 0;
      for (const o of recent) {
        const d = dayOf(o.createdAt, timeZone);
        const paid = PAID_STATUSES.includes(o.status);
        if (d === today && o.status !== "pending_payment") ordersToday++;
        if (d === today && paid) revenueToday += o.total;
        const row = byDay.get(d);
        if (row && paid) {
          row.revenue += o.total;
          row.orders++;
        }
      }
      const toFulfil = (await s.orders.list({ status: ["paid", "processing"], limit: 200 })).items.length;
      const owners = await skuOwners(s);
      const low = (await s.inventory.lowStock()).slice(0, 10).map((l) => ({ sku: l.sku, available: l.available, lowStockAt: l.lowStockAt, ...owners.get(l.sku) }));
      const { value: settings } = await s.config.settings();
      const pendingReturns = (await s.returns(settings).list({ status: ["requested", "approved", "received"] })).length;
      const latest = (await s.orders.list({ limit: 6 })).items;
      return { currency: settings.currency, today, ordersToday, revenueToday, toFulfil, pendingReturns, lowStock: low, series, latest };
    }),

    route("GET", "/meta", "commerce.view", async (_c, s) => {
      const { value: settings } = await s.config.settings();
      const { value: shipping } = await s.config.shipping();
      const api = new Set((opts.carriers ?? []).map((a) => a.id));
      const enabled = shipping.carriers.enabled;
      const carriers = [
        ...listCarriers().filter((c) => !enabled.length || enabled.includes(c.id)).map((c) => ({ id: c.id, name: c.name, verified: c.verified !== false, api: api.has(c.id) })),
        ...shipping.carriers.custom.map((c) => ({ id: c.id, name: c.name, verified: true, api: api.has(c.id) })),
        ...(opts.carriers ?? []).filter((a) => !getCarrier(a.id) && !shipping.carriers.custom.some((c) => c.id === a.id)).map((a) => ({ id: a.id, name: a.name, verified: true, api: true })),
      ];
      return {
        currency: settings.currency,
        statuses: ORDER_STATUSES,
        transitions: ORDER_TRANSITIONS,
        carriers,
        defaultCarrier: shipping.carriers.default ?? null,
        refunds: (opts.refunders ?? []).map((r) => ({ provider: r.provider, cancel: !!r.cancel })),
        invoices: opts.invoiceProvider ? { configured: true, id: opts.invoiceProvider.id } : { configured: false },
        marketplaces: (opts.marketplaces ?? []).map((m) => ({ id: m.id, name: m.name })),
        cron: !!opts.cronSecret,
        notificationKinds: NOTIFICATION_KINDS,
        mail: !!opts.mail,
      };
    }),

    // ---- products -----------------------------------------------------------------------------
    route("GET", "/products", "commerce.view", async (c, s) => {
      const status = c.query.get("status");
      const list = await s.products.list({
        ...(status === "draft" || status === "active" || status === "archived" ? { status } : {}),
        ...(c.query.get("category") ? { category: c.query.get("category")! } : {}),
        ...(c.query.get("q") ? { q: c.query.get("q")! } : {}),
      });
      const skus = list.flatMap((p) => [...(p.sku ? [p.sku] : []), ...p.variants.map((v) => v.sku)]);
      const levels = new Map((await s.inventory.list()).filter((l) => skus.includes(l.sku)).map((l) => [l.sku, l]));
      return list
        .slice()
        .reverse()
        .map((p) => {
          const own = [...(p.sku ? [p.sku] : []), ...p.variants.map((v) => v.sku)];
          const tracked = own.map((k) => levels.get(k)).filter((l) => !!l);
          const stock = tracked.length ? tracked.reduce((n, l) => n + Math.max(0, availableOf({ ...l, allowBackorder: false })), 0) : null;
          return { id: p.id, name: p.name, slug: p.slug, status: p.status, price: p.price, image: p.images[0] ?? null, variants: p.variants.length, categories: p.categories, sku: p.sku ?? null, stock, updatedAt: p.updatedAt };
        });
    }),
    route("POST", "/products", "commerce.products", async (c, s) => {
      const body = await c.body(ProductCreate);
      const p = await s.products.create((await productInput(c, body)) as never);
      await c.audit("commerce.product.create", { type: "product", id: p.id });
      return new Response(JSON.stringify({ product: p, version: 1 }), { status: 201, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }),
    route("GET", "/products/:id", "commerce.view", async (c, s) => {
      const rec = await s.store.get<Product>(PRODUCTS, c.params.id!);
      if (!rec) throw fail("not_found", "Product not found.");
      const p = rec.value;
      const skus = [...(p.sku ? [p.sku] : []), ...p.variants.map((v) => v.sku)];
      const stock: Record<string, unknown> = {};
      for (const k of skus) stock[k] = await s.inventory.get(k);
      return { product: p, version: rec.version, stock };
    }),
    route("PATCH", "/products/:id", "commerce.products", async (c, s) => {
      const { baseVersion, ...patch } = await c.body(ProductPatch);
      const p = await s.products.update(c.params.id!, (await productInput(c, patch)) as never, baseVersion !== undefined ? { ifVersion: baseVersion } : {});
      await c.audit("commerce.product.update", { type: "product", id: p.id }, { keys: Object.keys(patch) });
      return { product: p, version: (await s.store.get(PRODUCTS, p.id))?.version ?? 0 };
    }),
    route("DELETE", "/products/:id", "commerce.products", async (c, s) => {
      if (!(await s.products.delete(c.params.id!))) throw fail("not_found", "Product not found.");
      await c.audit("commerce.product.delete", { type: "product", id: c.params.id! });
    }),

    // ---- inventory ----------------------------------------------------------------------------
    route("GET", "/inventory", "commerce.view", async (c, s) => {
      const owners = await skuOwners(s);
      const low = c.query.get("low") === "1";
      const levels = low ? await s.inventory.lowStock() : await s.inventory.list();
      const q = (c.query.get("q") ?? "").trim().toLocaleLowerCase("tr");
      const tracked = new Set(levels.map((l) => l.sku));
      const rows = levels.map((l) => ({ sku: l.sku, onHand: l.onHand, reserved: l.reserved, available: availableOf(l), lowStockAt: l.lowStockAt ?? null, allowBackorder: !!l.allowBackorder, tracked: true, ...owners.get(l.sku) }));
      // Untracked SKUs of products are listed too, so stock can be started from here.
      if (!low) for (const [sku, o] of owners) if (!tracked.has(sku)) rows.push({ sku, onHand: 0, reserved: 0, available: 0, lowStockAt: null, allowBackorder: false, tracked: false, ...o });
      return rows.filter((r) => !q || `${r.sku} ${r.name ?? ""} ${r.variant ?? ""}`.toLocaleLowerCase("tr").includes(q)).sort((a, b) => (a.sku < b.sku ? -1 : 1)).map((r) => ({ ...r, available: Number.isFinite(r.available) ? r.available : null }));
    }),
    route("GET", "/inventory/:sku", "commerce.view", async (c, s) => {
      const level = await s.inventory.get(c.params.sku!);
      const moves = await s.inventory.movements(c.params.sku!, { limit: Math.min(200, Number(c.query.get("limit") ?? 50) || 50), ...(c.query.get("cursor") ? { cursor: c.query.get("cursor")! } : {}) });
      return { sku: c.params.sku, level, owner: (await skuOwners(s)).get(c.params.sku!) ?? null, movements: moves.items, ...(moves.cursor ? { cursor: moves.cursor } : {}) };
    }),
    route("PUT", "/inventory/:sku", "commerce.products", async (c, s) => {
      const body = await c.body(StockSet);
      const level = await s.inventory.set(c.params.sku!, body, actor(c));
      await c.audit("commerce.stock.set", { type: "sku", id: c.params.sku! }, body);
      return level;
    }),
    route("POST", "/inventory/:sku/adjust", "commerce.products", async (c, s) => {
      const body = await c.body(StockAdjust);
      const level = await s.inventory.adjust(c.params.sku!, body.delta, body.reason, { by: actor(c), ...(body.ref ? { ref: body.ref } : {}) });
      await c.audit("commerce.stock.adjust", { type: "sku", id: c.params.sku! }, { delta: body.delta, reason: body.reason });
      return level;
    }),

    // ---- orders -------------------------------------------------------------------------------
    route("GET", "/orders", "commerce.view", async (c, s) => {
      const q = c.query;
      const statuses = (q.get("status") ?? "").split(",").filter((x): x is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(x));
      const limit = Number(q.get("limit") ?? 50);
      return s.orders.list({
        ...(statuses.length ? { status: statuses } : {}),
        ...(q.get("from") ? { from: q.get("from")! } : {}),
        ...(q.get("to") ? { to: q.get("to")! } : {}),
        ...(q.get("q") ? { q: q.get("q")! } : {}),
        ...(q.get("cursor") ? { cursor: q.get("cursor")! } : {}),
        limit: Number.isFinite(limit) ? limit : 50,
      });
    }),
    route("GET", "/orders/:id", "commerce.view", async (c, s) => {
      const order = await mustOrder(s, c.params.id!);
      const { value: settings } = await s.config.settings();
      const returns = await s.returns(settings).forOrder(order.id);
      const r = s.refunder(order.payment?.provider);
      const deadline = s.returns(settings).deadline(order);
      return {
        order,
        version: await orderVersion(s, order.id),
        transitions: ORDER_TRANSITIONS[order.status],
        refundable: refundable(order),
        refund: { provider: order.payment?.provider ?? null, available: !!r, cancel: !!r?.cancel },
        returns,
        returnDeadline: deadline?.toISOString() ?? null,
        invoice: (await s.invoices.get(order.id))?.invoice ?? null,
        customerOrders: (await s.orders.byEmail(order.buyer.email, 10)).filter((o) => o.id !== order.id),
      };
    }),
    route("POST", "/orders/:id/status", "commerce.orders", async (c, s) => {
      const body = await c.body(StatusChange);
      if (body.to === "refunded" || body.to === "partially_refunded") throw fail("bad_request", "Use the refund action: it records the amount.");
      const order = await s.orders.transition(c.params.id!, body.to, { by: actor(c), ...(body.message ? { message: body.message } : {}), ...(body.baseVersion !== undefined ? { ifVersion: body.baseVersion } : {}) });
      if (body.to === "cancelled") await restock(s, order, actor(c));
      await c.audit("commerce.order.status", { type: "order", id: order.id }, { to: body.to });
      return { order, version: await orderVersion(s, order.id) };
    }),
    route("POST", "/orders/:id/notes", "commerce.orders", async (c, s) => {
      const { text } = await c.body(NoteInput);
      const order = await s.orders.addNote(c.params.id!, text, actor(c));
      return { order, version: await orderVersion(s, order.id) };
    }),
    route("POST", "/orders/:id/tracking", "commerce.orders", async (c, s) => {
      const body = await c.body(TrackingInput);
      const cur = await mustOrder(s, c.params.id!);
      const { value: shipping } = await s.config.shipping();
      let number = body.number?.trim() ?? "";
      let url = body.url;
      const adapter = (opts.carriers ?? []).find((a) => a.id === body.carrier);
      if (!number && adapter) {
        const b = cur.buyer;
        const shipment = await adapter.createShipment({
          orderId: cur.id,
          recipient: { name: `${b.name} ${b.surname}`.trim(), phone: b.phone, address: b.address, city: b.city, ...(b.district ? { district: b.district } : {}), ...(b.zipCode ? { zipCode: b.zipCode } : {}), ...(b.country ? { country: b.country } : {}) },
          ...(cur.quote.codFee ? { codAmount: cur.quote.total } : {}),
          reference: cur.id,
        });
        number = shipment.trackingNumber;
        url ??= shipment.trackingUrl;
        if (shipment.labelUrl) await s.orders.log(cur.id, "tracking", `label ${shipment.labelUrl}`, actor(c));
      }
      if (!number) throw fail("validation_failed", "Type the tracking number.", "number");
      url ??= carrierTrackingUrl(shipping, body.carrier, number, trackingUrl) ?? undefined;
      const order = await s.orders.setTracking(cur.id, { carrier: body.carrier, number, ...(url ? { url } : {}) }, { by: actor(c), ...(body.markShipped === false ? { markShipped: false } : {}) });
      await c.audit("commerce.order.tracking", { type: "order", id: order.id }, { carrier: body.carrier });
      return { order, version: await orderVersion(s, order.id) };
    }),
    route("POST", "/orders/:id/refund", "commerce.orders", async (c, s) => {
      const body = await c.body(RefundInput);
      const cur = await mustOrder(s, c.params.id!);
      if (!PAID_STATUSES.includes(cur.status)) throw fail("conflict", "Only paid orders can be refunded.");
      if (body.amount > refundable(cur)) throw fail("validation_failed", "More than what is left to refund.", "amount");
      const by = actor(c);
      const order = await refundOnce(
        s,
        cur.id,
        body.amount,
        by,
        async (held, reference) => {
          if (!PAID_STATUSES.includes(held.status)) throw fail("conflict", "Only paid orders can be refunded.");
          return sendRefund(s, held, body.amount, body, reference);
        },
        (sent, holdKey) => s.orders.addRefund(cur.id, { amount: body.amount, by, holdKey, ...(body.reason ? { reason: body.reason } : {}), ...(sent.ref ? { ref: sent.ref } : {}) }),
      );
      await c.audit("commerce.order.refund", { type: "order", id: order.id }, { amount: body.amount, manual: !!body.manual });
      return { order, version: await orderVersion(s, order.id) };
    }),
    route("POST", "/orders/:id/cancel", "commerce.orders", async (c, s) => {
      const body = await c.body(CancelInput);
      const cur = await mustOrder(s, c.params.id!);
      const by = actor(c);
      // A partially refunded order counts as paid only while nothing has shipped: after delivery or
      // a return the goods are with the buyer, so cancelling (and restocking) would be wrong.
      const shipped = !!(cur.tracking || cur.deliveredAt) || cur.refunds.some((r) => r.returnId);
      const paid = (["paid", "processing"] as OrderStatus[]).includes(cur.status) || (cur.status === "partially_refunded" && !shipped);
      if (!paid && !ORDER_TRANSITIONS[cur.status].includes("cancelled")) throw fail("conflict", `The order cannot be cancelled while ${cur.status}.`);
      let order: StoredOrder;
      if (paid && body.refund !== false && refundable(cur) > 0) {
        // Money back first; the order ends "refunded" (cancelled and refunded).
        const amount = refundable(cur);
        const reason = body.reason ?? "cancel";
        order = await refundOnce(
          s,
          cur.id,
          amount,
          by,
          async (held, reference) => {
            const r = s.refunder(held.payment?.provider);
            if (!body.manual && r?.cancel && held.refunded === 0) {
              const out = await r.cancel({ order: held, ...(body.reason ? { reason: body.reason } : {}) });
              if (out.ok) return { ref: out.ref };
              return sendRefund(s, held, amount, { reason }, reference);
            }
            return sendRefund(s, held, amount, { ...body, reason }, reference);
          },
          (sent, holdKey) => s.orders.addRefund(cur.id, { amount, by, reason, holdKey, ...(sent.ref ? { ref: sent.ref } : {}) }),
        );
        order = await s.orders.log(cur.id, "status", `cancelled${body.reason ? `: ${body.reason}` : ""}`, by);
      } else {
        order = await s.orders.transition(cur.id, "cancelled", { by, ...(body.reason ? { message: body.reason } : {}) });
      }
      if (body.restock !== false) await restock(s, order, by);
      await c.audit("commerce.order.cancel", { type: "order", id: order.id }, { refund: paid && body.refund !== false });
      return { order, version: await orderVersion(s, order.id) };
    }),
    route("GET", "/orders/:id/packing-slip", "commerce.view", async (c, s) => htmlResponse(packingSlipHtml(await mustOrder(s, c.params.id!), { lang: c.query.get("lang") === "en" ? "en" : c.query.get("lang") === "tr" ? "tr" : undefined, ...(opts.mail?.siteName ? { siteName: opts.mail.siteName } : {}) }))),
    route("GET", "/orders/:id/receipt", "commerce.view", async (c, s) => htmlResponse(receiptHtml(await mustOrder(s, c.params.id!), { lang: c.query.get("lang") === "en" ? "en" : c.query.get("lang") === "tr" ? "tr" : undefined, ...(opts.mail?.siteName ? { siteName: opts.mail.siteName } : {}) }))),
    route("POST", "/orders/:id/invoice", "commerce.orders", async (c, s) => {
      if (!opts.invoiceProvider) throw fail("not_found", "No invoice provider is set up.");
      const order = await mustOrder(s, c.params.id!);
      if (!PAID_STATUSES.includes(order.status) && order.status !== "refunded") throw fail("conflict", "Invoices are issued for paid orders.");
      const rec = await s.invoices.issue(order, actor(c));
      await c.audit("commerce.invoice.issue", { type: "order", id: order.id }, { number: rec.invoice.number });
      return rec.invoice;
    }),
    route("POST", "/orders/:id/invoice/cancel", "commerce.orders", async (c, s) => {
      const provider = opts.invoiceProvider;
      if (!provider) throw fail("not_found", "No invoice provider is set up.");
      const rec = await s.invoices.get(c.params.id!);
      if (!rec) throw fail("not_found", "This order has no invoice.");
      const { reason } = await c.body(z.object({ reason: z.string().max(200).optional() }).default({}));
      const cancelled = await provider.cancel(rec.invoice.id, reason);
      await s.invoices.save(rec.orderId, cancelled);
      await s.orders.log(rec.orderId, "note", `invoice ${cancelled.number || cancelled.id} ${cancelled.status}`, actor(c));
      await c.audit("commerce.invoice.cancel", { type: "order", id: rec.orderId });
      return cancelled;
    }),
    route("GET", "/orders/:id/invoice/pdf", "commerce.view", async (c, s) => {
      const provider = opts.invoiceProvider;
      if (!provider) throw fail("not_found", "No invoice provider is set up.");
      const rec = await s.invoices.get(c.params.id!);
      if (!rec) throw fail("not_found", "This order has no invoice.");
      const pdf = await provider.getPdf(rec.invoice.id);
      return new Response(pdf as BodyInit, { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${(rec.invoice.number || rec.invoice.id).replace(/[^A-Za-z0-9._-]/g, "_")}.pdf"`, "cache-control": "no-store" } });
    }),

    // ---- returns ------------------------------------------------------------------------------
    route("GET", "/returns", "commerce.view", async (c, s) => {
      const { value: settings } = await s.config.settings();
      const st = (c.query.get("status") ?? "").split(",").filter((x) => ["requested", "approved", "rejected", "received", "refunded"].includes(x)) as ("requested" | "approved")[];
      return s.returns(settings).list(st.length ? { status: st } : {});
    }),
    route("POST", "/returns", "commerce.orders", async (c, s) => {
      const body = await c.body(ReturnCreate);
      const order = await mustOrder(s, body.orderId);
      const { value: settings } = await s.config.settings();
      const r = await s.returns(settings).request({ orderNumber: order.id, email: order.buyer.email, lines: body.lines, reason: body.reason, ...(body.note ? { note: body.note } : {}) });
      if (!r.ok) {
        const msg = { "not-found": "Order not found.", "not-delivered": "The order is not delivered yet.", "window-closed": "The return window has closed.", "bad-lines": "Pick the lines and quantities to return.", "nothing-left": "Those items were already returned." }[r.code];
        throw new BuilderError(r.code === "not-found" ? "not_found" : "validation_failed", msg, [{ path: "lines", message: msg, code: r.code }]);
      }
      await c.audit("commerce.return.create", { type: "return", id: r.ret.id }, { order: order.id });
      return new Response(JSON.stringify(r.ret), { status: 201, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
    }),
    route("GET", "/returns/:id", "commerce.view", async (c, s) => {
      const { value: settings } = await s.config.settings();
      const ret = await s.returns(settings).get(c.params.id!);
      if (!ret) throw fail("not_found", "Return not found.");
      return { ret, order: await s.orders.get(ret.orderId) };
    }),
    ...(["approve", "reject", "receive"] as const).map((action) =>
      route("POST", `/returns/:id/${action}`, "commerce.orders", async (c, s) => {
        const body = await c.body(ReturnAction);
        const { value: settings } = await s.config.settings();
        const repo = s.returns(settings);
        if (!(await repo.get(c.params.id!))) throw fail("not_found", "Return not found.");
        const extra = { by: actor(c), ...(body.message ? { message: body.message } : {}) };
        let ret;
        try {
          ret = action === "approve" ? await repo.approve(c.params.id!, extra) : action === "reject" ? await repo.reject(c.params.id!, extra) : await repo.receive(c.params.id!, { by: extra.by, ...(body.restock === false ? { restock: false } : {}) });
        } catch (e) {
          if (e instanceof RangeError && /cannot go from/.test(e.message)) throw fail("conflict", e.message.replace(/^returns: /, ""));
          throw e;
        }
        await c.audit(`commerce.return.${action}`, { type: "return", id: ret.id });
        return ret;
      }),
    ),
    route("POST", "/returns/:id/refund", "commerce.orders", async (c, s) => {
      const body = await c.body(ReturnRefund);
      const { value: settings } = await s.config.settings();
      const repo = s.returns(settings);
      const ret = await repo.get(c.params.id!);
      if (!ret) throw fail("not_found", "Return not found.");
      if (ret.status === "refunded") return ret;
      if (ret.status !== "approved" && ret.status !== "received") throw fail("conflict", "Approve the return first.");
      const order = await mustOrder(s, ret.orderId);
      const amount = body.amount ?? ret.refundAmount ?? 0;
      if (amount > refundable(order)) throw fail("validation_failed", "More than what is left to refund.", "amount");
      const by = actor(c);
      const done =
        amount > 0
          ? await refundOnce(
              s,
              order.id,
              amount,
              by,
              async (held, reference) => {
                // Re-read under the hold: a parallel request may have refunded this return already.
                const again = await repo.get(ret.id);
                if (!again || again.status === "refunded") throw fail("conflict", "This return was already refunded.");
                return sendRefund(s, held, amount, { ...body, reason: ret.reason }, reference);
              },
              (sent, holdKey) => repo.markRefunded(ret.id, { by, amount, holdKey, ...(sent.ref ? { ref: sent.ref } : {}) }),
            )
          : await repo.markRefunded(ret.id, { by, amount });
      await c.audit("commerce.return.refund", { type: "return", id: ret.id }, { amount, manual: !!body.manual });
      return done;
    }),

    // ---- coupons ------------------------------------------------------------------------------
    route("GET", "/coupons", "commerce.view", async (_c, s) => s.config.coupons()),
    route("PUT", "/coupons/:code", "commerce.products", async (c, s) => {
      const body = await c.body(CouponSchema);
      const saved = await s.config.saveCoupon(body, c.params.code);
      await c.audit("commerce.coupon.save", { type: "coupon", id: saved.code });
      return saved;
    }),
    route("DELETE", "/coupons/:code", "commerce.products", async (c, s) => {
      if (!(await s.config.deleteCoupon(c.params.code!))) throw fail("not_found", "Discount code not found.");
      await c.audit("commerce.coupon.delete", { type: "coupon", id: c.params.code! });
    }),

    // ---- shipping & settings ------------------------------------------------------------------
    route("GET", "/shipping", "commerce.view", async (_c, s) => {
      const { value, version } = await s.config.shipping();
      return { config: value, version, registry: listCarriers().map((c) => ({ id: c.id, name: c.name, verified: c.verified !== false, trackingUrl: c.trackingUrl })), apiCarriers: (opts.carriers ?? []).map((a) => ({ id: a.id, name: a.name })) };
    }),
    route("PUT", "/shipping", "commerce.settings", async (c, s) => {
      const { baseVersion, ...rest } = await c.body(WithVersion({ config: z.unknown() }));
      const saved = await s.config.saveShipping(ShippingConfigSchema.parse(rest.config), baseVersion);
      await c.audit("commerce.shipping.update");
      return { config: saved.value, version: saved.version };
    }),
    route("GET", "/settings", "commerce.view", async (_c, s) => {
      const { value, version } = await s.config.settings();
      return { settings: value, version };
    }),
    route("PUT", "/settings", "commerce.settings", async (c, s) => {
      const { baseVersion, ...rest } = await c.body(WithVersion({ settings: z.unknown() }));
      const saved = await s.config.saveSettings(StoreSettingsSchema.parse(rest.settings), baseVersion);
      await c.audit("commerce.settings.update");
      return { settings: saved.value, version: saved.version };
    }),

    // ---- providers ----------------------------------------------------------------------------
    route("GET", "/marketplaces", "commerce.view", async (_c, s) =>
      Promise.all((opts.marketplaces ?? []).map(async (m) => ({ id: m.id, name: m.name, state: (await s.jobState<MarketplaceState>(`marketplace:${m.id}`)) ?? {} }))),
    ),
    route("POST", "/marketplaces/:id/sync", "commerce.orders", async (c, s) => {
      const m = (opts.marketplaces ?? []).find((x) => x.id === c.params.id);
      if (!m) throw fail("not_found", "This marketplace is not set up.");
      const state = await s.syncMarketplace(m);
      await c.audit("commerce.marketplace.sync", { type: "marketplace", id: m.id }, { created: state.created ?? 0, error: state.lastError });
      return state;
    }),
    route("GET", "/invoices", "commerce.view", async (_c, s) => ({ configured: !!opts.invoiceProvider, provider: opts.invoiceProvider?.id ?? null, items: opts.invoiceProvider ? await s.invoices.list(50) : [] })),

    // ---- exports ------------------------------------------------------------------------------
    route("GET", "/export/orders", "commerce.orders", async (c, s) => {
      const statuses = (c.query.get("status") ?? "").split(",").filter((x): x is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(x));
      const rows: (string | number)[][] = [];
      let cursor: string | undefined;
      do {
        const page = await s.orders.list({ ...(statuses.length ? { status: statuses } : {}), ...(c.query.get("from") ? { from: c.query.get("from")! } : {}), ...(c.query.get("to") ? { to: c.query.get("to")! } : {}), limit: 200, ...(cursor ? { cursor } : {}) });
        for (const o of page.items) rows.push([o.id, o.createdAt, o.status, o.name, o.email, csvMoney(o.total), o.currency]);
        cursor = page.cursor;
      } while (cursor && rows.length < 50_000);
      await c.audit("commerce.export.orders", undefined, { rows: rows.length });
      return csvResponse(`orders-${dayOf(s.now(), timeZone)}.csv`, toCsv(["order", "created_at", "status", "name", "email", "total", "currency"], rows));
    }),
    route("GET", "/export/products", "commerce.view", async (_c, s) => {
      const rows: (string | number | null)[][] = [];
      for (const p of await s.products.list()) {
        if (!p.variants.length) rows.push([p.id, p.name, p.status, "", p.sku ?? "", csvMoney(p.price), p.categories.join(" | ")]);
        for (const v of p.variants) rows.push([p.id, p.name, p.status, variantName(v), v.sku, csvMoney(v.price ?? p.price), p.categories.join(" | ")]);
      }
      return csvResponse(`products-${dayOf(s.now(), timeZone)}.csv`, toCsv(["product_id", "name", "status", "variant", "sku", "price", "categories"], rows));
    }),
    route("GET", "/export/inventory", "commerce.view", async (_c, s) => {
      const owners = await skuOwners(s);
      const rows = (await s.inventory.list()).map((l) => [l.sku, owners.get(l.sku)?.name ?? "", owners.get(l.sku)?.variant ?? "", l.onHand, l.reserved, Number.isFinite(availableOf(l)) ? availableOf(l) : "", l.lowStockAt ?? ""]);
      return csvResponse(`inventory-${dayOf(s.now(), timeZone)}.csv`, toCsv(["sku", "product", "variant", "on_hand", "reserved", "available", "low_stock_at"], rows));
    }),

    // ---- cron ---------------------------------------------------------------------------------
    ...(["GET", "POST"] as const).map((method) =>
      route(method, "/cron", "public", async (c, s) => {
        const secret = opts.cronSecret;
        if (!secret) throw fail("not_found", "Not found.");
        const given = c.req.headers.get("x-commerce-cron-secret") ?? c.req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
        if (!safeEqual(given, secret)) throw fail("unauthorized", "Wrong or missing cron secret.");
        return s.runCron();
      }),
    ),
  ];

  const nav = (["", "orders", "products", "inventory", "returns", "coupons", "shipping", "settings", ...(opts.marketplaces?.length ? (["marketplaces"] as const) : []), ...(opts.invoiceProvider ? (["invoices"] as const) : [])] as const).map((p, i) => ({
    id: p || "overview",
    label: navLabels[p || "overview"],
    href: `${adminPath}/commerce${p ? `/${p}` : ""}`,
    permission: p === "settings" || p === "shipping" ? "commerce.settings" : "commerce.view",
    order: 70 + i / 10,
    group: "commerce",
    groupLabel: navLabels.group,
    icon: { "": "store", orders: "receipt", products: "package", inventory: "boxes", returns: "undo-2", coupons: "ticket-percent", shipping: "truck", settings: "sliders", marketplaces: "globe", invoices: "file-text" }[p],
  }));

  const roles = (p: CommercePermission): Role[] => opts.roles?.[p] ?? ["shop_manager"];
  return {
    id: "commerce",
    routes,
    nav,
    permissions: COMMERCE_PERMISSIONS.map((id) => ({ id: id as Permission, label: PERMISSION_LABELS[id], roles: roles(id) })),
  };
}


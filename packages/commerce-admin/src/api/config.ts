/**
 * Store configuration kept in the site's `DataStore`: store settings, shipping rules + carriers and
 * discount codes. React-free.
 *
 * Nothing secret lives here: payment, invoice, marketplace and carrier credentials stay in the
 * site's environment variables and reach the code through `commerceAdmin({ refunders, … })`. The
 * schemas are strict, so a stray `apiKey` field in a request is rejected instead of being stored.
 *
 * The storefront reads the same records through `storeCatalog(store)`, so the cart prices with the
 * merchant's current shipping rules and active codes:
 *
 * ```ts
 * const catalog = await storeCatalog(store, { inventory });
 * const checkout = createCheckout({ catalog, iyzico, orderSecret, inventory, orders });
 * ```
 *
 * Keys: `commerce_config` (`settings`, `shipping`) and `commerce_coupons` (key = normalized code).
 */
import { z } from "@vamos-ui/react/blocks/schema";
import { listAll, type DataStore } from "@vamos-ui/react/data";
import { normalizeCouponCode, type Catalog, type Coupon } from "@vamos-ui/react/commerce";
import { catalogFromStore, type CarrierInfo, type Inventory, type ShippingRules, type StatusMessageKind } from "@vamos-ui/react/commerce/server";

export const CONFIG = "commerce_config";
export const COUPONS = "commerce_coupons";

export const NOTIFICATION_KINDS = ["paid", "shipped", "delivered", "cancelled", "refunded", "return_requested", "return_approved", "return_rejected", "return_received"] as const satisfies readonly StatusMessageKind[];

const money = z.number().int().min(0).max(10_000_000_00);
const iso = z.iso.datetime({ offset: true });

export const StoreSettingsSchema = z
  .object({
    /** ISO 4217. */
    currency: z.string().regex(/^[A-Z]{3}$/).default("TRY"),
    /** Default VAT percent for products without their own rate. Prices include VAT. */
    vatRate: z.number().min(0).max(100).default(20),
    /** Letters/digits put in front of new order numbers (`createOrderId(prefix)`). */
    orderPrefix: z.string().regex(/^[A-Za-z0-9]{1,6}$/).default("ORD"),
    /** Unpaid orders older than this are cancelled by the cron. */
    pendingPaymentMinutes: z.number().int().min(5).max(7 * 24 * 60).default(180),
    returns: z
      .object({
        windowDays: z.number().int().min(0).max(365).default(14),
        shippingRefund: z.enum(["full", "always", "never"]).default("full"),
      })
      .strict()
      .default({ windowDays: 14, shippingRefund: "full" }),
    /** Buyer status emails per kind. Missing = on. */
    notifications: z.partialRecord(z.enum(NOTIFICATION_KINDS), z.boolean()).default({}),
    invoices: z
      .object({
        /** The cron issues invoices for paid orders without one. */
        autoIssue: z.boolean().default(false),
      })
      .strict()
      .default({ autoIssue: false }),
    /** Where buyer status emails reply to (the merchant's address). */
    replyTo: z.email().max(254).optional(),
  })
  .strict();

export type StoreSettings = z.infer<typeof StoreSettingsSchema>;
export type StoreSettingsInput = z.input<typeof StoreSettingsSchema>;

const TierSchema = z.object({ upTo: z.number().positive(), amount: money }).strict();
const RateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("flat"), amount: money }).strict(),
  z
    .object({
      kind: z.enum(["weight", "desi"]),
      tiers: z.array(TierSchema).min(1).max(50),
      overflow: z.object({ per: z.number().positive(), amount: money }).strict().optional(),
    })
    .strict(),
]);

export const ShippingMethodSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
    label: z.string().trim().min(1).max(80),
    speed: z.string().max(40).optional(),
    rate: RateSchema,
    freeOver: money.optional(),
    regions: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
    excludedRegions: z.array(z.string().trim().min(1).max(80)).max(100).optional(),
    codFee: money.optional(),
    carrier: z.string().max(40).optional(),
    vatRate: z.number().min(0).max(100).optional(),
  })
  .strict();

export const CarrierInfoSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/),
    name: z.string().trim().min(1).max(80),
    trackingUrl: z.string().max(500).regex(/^https:\/\//, "Use an https link."),
    website: z.string().max(300).regex(/^https:\/\//).optional(),
  })
  .strict();

export const ShippingConfigSchema = z
  .object({
    methods: z.array(ShippingMethodSchema).max(30).default([]),
    defaultMethod: z.string().max(40).optional(),
    vatRate: z.number().min(0).max(100).optional(),
    carriers: z
      .object({
        /** Registry ids offered in the tracking form. Empty = all. */
        enabled: z.array(z.string().max(40)).max(50).default([]),
        /** Merchant-defined carriers (a local courier). */
        custom: z.array(CarrierInfoSchema).max(20).default([]),
        /** Preselected in the tracking form. */
        default: z.string().max(40).optional(),
      })
      .strict()
      .default({ enabled: [], custom: [] }),
  })
  .strict()
  .superRefine((v, ctx) => {
    const ids = new Set<string>();
    v.methods.forEach((m, i) => {
      if (ids.has(m.id)) ctx.addIssue({ code: "custom", path: ["methods", i, "id"], message: "Used twice." });
      ids.add(m.id);
      if (m.rate.kind !== "flat") {
        const ups = m.rate.tiers.map((t) => t.upTo);
        if (ups.some((u, k) => k > 0 && u <= ups[k - 1]!)) ctx.addIssue({ code: "custom", path: ["methods", i, "rate", "tiers"], message: "Tiers must go up." });
      }
    });
    if (v.defaultMethod && !ids.has(v.defaultMethod)) ctx.addIssue({ code: "custom", path: ["defaultMethod"], message: "Not one of the methods." });
  });

export type ShippingConfig = z.infer<typeof ShippingConfigSchema>;

export const CouponSchema = z
  .object({
    code: z.string().trim().min(2).max(40).regex(/^[\p{L}\p{N}_-]+$/u, "Letters, digits, - and _ only."),
    kind: z.enum(["percent", "amount", "free-shipping"]),
    value: z.number().int().min(0).optional(),
    minSubtotal: money.optional(),
    startsAt: iso.optional(),
    endsAt: iso.optional(),
    productIds: z.array(z.string().max(80)).max(200).optional(),
    categories: z.array(z.string().max(80)).max(100).optional(),
    maxDiscount: money.optional(),
    /** Off = kept but not offered at checkout. */
    active: z.boolean().default(true),
    /** Internal note. */
    note: z.string().max(500).optional(),
  })
  .strict()
  .superRefine((c, ctx) => {
    if (c.kind === "percent" && (c.value === undefined || c.value < 1 || c.value > 100)) ctx.addIssue({ code: "custom", path: ["value"], message: "Percent between 1 and 100." });
    if (c.kind === "amount" && (c.value === undefined || c.value < 1)) ctx.addIssue({ code: "custom", path: ["value"], message: "A positive amount." });
    if (c.startsAt && c.endsAt && Date.parse(c.endsAt) <= Date.parse(c.startsAt)) ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Ends before it starts." });
  });

export type StoredCoupon = z.infer<typeof CouponSchema> & { createdAt: string; updatedAt: string };

export const DEFAULT_SETTINGS: StoreSettings = StoreSettingsSchema.parse({});
export const DEFAULT_SHIPPING: ShippingConfig = ShippingConfigSchema.parse({});

/** Is the buyer email of this kind on? */
export const notificationOn = (s: StoreSettings, kind: StatusMessageKind) => s.notifications[kind as (typeof NOTIFICATION_KINDS)[number]] !== false;

export function configRepo(store: DataStore, opts: { now?: () => Date } = {}) {
  const now = opts.now ?? (() => new Date());

  async function read<T>(key: string, schema: z.ZodType<T>, fallback: T): Promise<{ value: T; version: number }> {
    const rec = await store.get<unknown>(CONFIG, key);
    if (!rec) return { value: fallback, version: 0 };
    const parsed = schema.safeParse(rec.value);
    // A record from an older release that no longer validates reads as defaults merged with what parses.
    return { value: parsed.success ? parsed.data : fallback, version: rec.version };
  }

  return {
    async settings() {
      return read("settings", StoreSettingsSchema, DEFAULT_SETTINGS);
    },
    /** Replaces the settings; `baseVersion` rejects a save made on a stale copy (`DataConflictError`). */
    async saveSettings(input: StoreSettingsInput, baseVersion?: number) {
      const value = StoreSettingsSchema.parse(input);
      const cur = baseVersion ?? (await store.get(CONFIG, "settings"))?.version ?? 0;
      const rec = await store.put(CONFIG, "settings", value, { ifVersion: cur });
      return { value, version: rec.version };
    },
    async shipping() {
      return read("shipping", ShippingConfigSchema, DEFAULT_SHIPPING);
    },
    async saveShipping(input: z.input<typeof ShippingConfigSchema>, baseVersion?: number) {
      const value = ShippingConfigSchema.parse(input);
      const cur = baseVersion ?? (await store.get(CONFIG, "shipping"))?.version ?? 0;
      const rec = await store.put(CONFIG, "shipping", value, { ifVersion: cur });
      return { value, version: rec.version };
    },
    async coupons(): Promise<StoredCoupon[]> {
      return (await listAll<StoredCoupon>(store, COUPONS)).map((r) => r.value);
    },
    async coupon(code: string): Promise<StoredCoupon | null> {
      return (await store.get<StoredCoupon>(COUPONS, couponKey(code)))?.value ?? null;
    },
    /** Creates or replaces a code (`previousCode` renames). */
    async saveCoupon(input: z.input<typeof CouponSchema>, previousCode?: string): Promise<StoredCoupon> {
      const c = CouponSchema.parse(input);
      const key = couponKey(c.code);
      const prev = await store.get<StoredCoupon>(COUPONS, key);
      const old = previousCode && couponKey(previousCode) !== key ? await store.get<StoredCoupon>(COUPONS, couponKey(previousCode)) : null;
      const at = now().toISOString();
      const value: StoredCoupon = { ...c, createdAt: prev?.value.createdAt ?? old?.value.createdAt ?? at, updatedAt: at };
      await store.put(COUPONS, key, value);
      if (old) await store.delete(COUPONS, couponKey(previousCode!));
      return value;
    },
    async deleteCoupon(code: string): Promise<boolean> {
      return store.delete(COUPONS, couponKey(code));
    },
  };
}

export type ConfigRepo = ReturnType<typeof configRepo>;

const couponKey = (code: string) => normalizeCouponCode(code) || "-";

/** Active codes in the shape `priceCart` takes (internal fields dropped). */
export function toCatalogCoupons(coupons: readonly StoredCoupon[]): Coupon[] {
  return coupons
    .filter((c) => c.active)
    .map(({ active: _a, note: _n, createdAt: _c, updatedAt: _u, ...rest }) => rest as Coupon);
}

/** Shipping methods in the `ShippingRules` shape (null when the merchant set none). */
export function toShippingRules(cfg: ShippingConfig): ShippingRules | null {
  if (!cfg.methods.length) return null;
  return { methods: cfg.methods, ...(cfg.defaultMethod ? { defaultMethod: cfg.defaultMethod } : {}), ...(cfg.vatRate !== undefined ? { vatRate: cfg.vatRate } : {}) };
}

/** Custom carriers first, then the built-in registry. */
export function carrierTrackingUrl(cfg: ShippingConfig, carrier: string, number: string, builtIn: (id: string, n: string) => string | null): string | null {
  const custom = cfg.carriers.custom.find((c: CarrierInfo) => c.id === carrier);
  const n = number.trim();
  if (custom && n) return custom.trackingUrl.includes("{code}") ? custom.trackingUrl.replace("{code}", encodeURIComponent(n)) : custom.trackingUrl;
  return builtIn(carrier, n);
}

/**
 * The storefront catalog from the store: active products, the merchant's currency, VAT default,
 * shipping rules and active discount codes. Cache it briefly on busy sites.
 */
export async function storeCatalog(store: DataStore, opts: { inventory?: Inventory } = {}): Promise<Catalog> {
  const cfg = configRepo(store);
  const [{ value: settings }, { value: shipping }, coupons] = await Promise.all([cfg.settings(), cfg.shipping(), cfg.coupons()]);
  const rules = toShippingRules(shipping);
  const active = toCatalogCoupons(coupons);
  return catalogFromStore(store, {
    currency: settings.currency,
    vatRate: settings.vatRate,
    ...(rules ? { shippingRules: rules } : {}),
    ...(active.length ? { coupons: active } : {}),
    ...(opts.inventory ? { inventory: opts.inventory } : {}),
  });
}

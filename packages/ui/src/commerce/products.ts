/**
 * Products over a `DataStore`: the merchant's catalogue (variants, SKUs, images, categories, SEO)
 * and `catalogFromStore`, which turns it into the `Catalog` that `priceCart` and both checkouts
 * already take, so pricing stays one code path. React-free.
 *
 * ```ts
 * const products = createProductRepo(store);
 * const mug = await products.create({
 *   name: "Stoneware mug", slug: "stoneware-mug", price: 349_90, status: "active", categories: ["Kitchen"],
 *   options: [{ name: "Colour", values: ["Sand", "Ink"] }],
 *   variants: [
 *     { sku: "MUG-SAND", options: { Colour: "Sand" } },
 *     { sku: "MUG-INK", options: { Colour: "Ink" }, price: 379_90 },
 *   ],
 * });
 * const catalog = await catalogFromStore(store, { currency: "TRY", shipping: { flat: 79_90, freeOver: 1500_00 }, inventory });
 * priceCart(catalog, [{ productId: mug.id, variantId: mug.variants[0].id, qty: 1 }]);
 * ```
 *
 * Keys: `products` (key = product id, time-sortable so lists come out in creation order),
 * `product_slugs` (slug → id) and `product_skus` (SKU → product/variant id). Slugs and SKUs are
 * claimed with compare-and-set before the product is written, so two products can never share
 * one; a crash between the claim and the product write leaves a claim pointing at nothing, which
 * the next create of that slug/SKU detects and takes over.
 *
 * `list` and `catalogFromStore` read the whole collection: fine for the few thousand products a
 * small shop has; cache the catalog (e.g. 60 s) on busy sites.
 */
import { isConflict, type DataStore } from "../data/types";
import { listAll, newId } from "../data/helpers";
import type { ImageRef } from "../blocks/schema/types";
import type { Catalog, CatalogProduct, Coupon, StoreShipping } from "./pricing";
import type { ShippingRules } from "./shipping";
import type { Inventory } from "./inventory";

export type ProductStatus = "draft" | "active" | "archived";

export interface ProductVariant {
  id: string;
  sku: string;
  barcode?: string;
  /** Option name → value, e.g. { Size: "M", Colour: "Sand" }. */
  options: Record<string, string>;
  /** Display name; default the option values joined with " / ". */
  name?: string;
  /** Minor units incl. VAT; default the product price. */
  price?: number;
  /** Strike-through price, minor units incl. VAT. */
  compareAtPrice?: number;
  weight?: number;
  desi?: number;
  image?: ImageRef;
  /** False hides it from checkout. */
  available?: boolean;
}

export interface ProductSeo {
  title?: string;
  description?: string;
  image?: ImageRef;
  noindex?: boolean;
}

export interface Product {
  id: string;
  slug: string;
  name: string;
  /** Plain text or Markdown; the storefront decides. */
  description?: string;
  status: ProductStatus;
  /** Minor units incl. VAT. */
  price: number;
  compareAtPrice?: number;
  /** Percent. Default the catalog's. */
  vatRate?: number;
  /** For products without variants. */
  sku?: string;
  barcode?: string;
  weight?: number;
  desi?: number;
  itemType?: "PHYSICAL" | "VIRTUAL";
  maxQty?: number;
  images: ImageRef[];
  /** Category names or ids; the first is the payment basket's category. */
  categories: string[];
  /** Option axes in display order, e.g. [{ name: "Size", values: ["S", "M", "L"] }]. */
  options: { name: string; values: string[] }[];
  variants: ProductVariant[];
  seo?: ProductSeo;
  createdAt: string;
  updatedAt: string;
}

export type ProductInput = Omit<Product, "id" | "createdAt" | "updatedAt" | "images" | "categories" | "options" | "variants" | "status" | "slug"> & {
  /** Default: from the name (`slugify`). */
  slug?: string;
  status?: ProductStatus;
  images?: ImageRef[];
  categories?: string[];
  options?: Product["options"];
  variants?: (Omit<ProductVariant, "id"> & { id?: string })[];
};

export type ProductPatch = Partial<ProductInput>;

export class ProductError extends Error {
  constructor(
    readonly code: "invalid" | "slug-taken" | "sku-taken" | "not-found",
    message: string,
  ) {
    super(message);
    this.name = "ProductError";
  }
}

export const PRODUCTS = "products";
export const PRODUCT_SLUGS = "product_slugs";
export const PRODUCT_SKUS = "product_skus";

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** "Çay Bardağı No.2" → "cay-bardagi-no-2". */
export function slugify(s: string): string {
  return String(s ?? "")
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

const money = (v: unknown) => v === undefined || (Number.isInteger(v) && (v as number) >= 0);

function validate(p: Product): void {
  const bad = (m: string) => {
    throw new ProductError("invalid", `products: ${m}`);
  };
  if (!p.name?.trim()) bad("name is required");
  if (!SLUG_RE.test(p.slug)) bad(`slug "${p.slug}" must be lowercase letters, digits and dashes`);
  if (!["draft", "active", "archived"].includes(p.status)) bad("status must be draft, active or archived");
  if (!Number.isInteger(p.price) || p.price <= 0) bad("price must be a positive whole number of minor units");
  if (!money(p.compareAtPrice)) bad("compareAtPrice must be minor units");
  const skus = new Set<string>();
  const ids = new Set<string>();
  for (const v of p.variants) {
    if (!v.sku?.trim()) bad("every variant needs a SKU");
    if (skus.has(v.sku)) bad(`SKU ${v.sku} is used twice`);
    if (ids.has(v.id)) bad(`variant id ${v.id} is used twice`);
    skus.add(v.sku);
    ids.add(v.id);
    if (v.price !== undefined && (!Number.isInteger(v.price) || v.price <= 0)) bad(`variant ${v.sku}: price must be a positive whole number`);
    if (!money(v.compareAtPrice)) bad(`variant ${v.sku}: compareAtPrice must be minor units`);
    for (const axis of p.options) if (axis.values.length && v.options[axis.name] !== undefined && !axis.values.includes(v.options[axis.name]!)) bad(`variant ${v.sku}: ${axis.name} "${v.options[axis.name]}" is not one of the option values`);
  }
  if (p.sku && skus.has(p.sku)) bad(`SKU ${p.sku} is used twice`);
}

/** Every SKU a product owns, with the variant id (or null for the product itself). */
const skusOf = (p: Product): [string, string | null][] => [...(p.sku ? [[p.sku, null] as [string, null]] : []), ...p.variants.map((v) => [v.sku, v.id] as [string, string])];

export const variantName = (v: Pick<ProductVariant, "name" | "options">) => v.name ?? Object.values(v.options).join(" / ");

export function createProductRepo(store: DataStore, opts: { now?: () => Date } = {}) {
  const now = opts.now ?? (() => new Date());

  /** Claims `key` in an index for `owner`. Takes over claims whose owner no longer exists. */
  async function claim(collection: string, key: string, owner: { productId: string; variantId?: string | null }): Promise<boolean> {
    const cur = await store.get<{ productId: string }>(collection, key);
    if (cur) {
      if (cur.value.productId === owner.productId) return true;
      if (await store.get(PRODUCTS, cur.value.productId)) return false;
    }
    try {
      await store.put(collection, key, owner, { ifVersion: cur?.version ?? 0 });
      return true;
    } catch (e) {
      if (isConflict(e)) return false;
      throw e;
    }
  }

  async function unclaim(collection: string, key: string, productId: string) {
    const cur = await store.get<{ productId: string }>(collection, key);
    if (cur?.value.productId === productId) await store.delete(collection, key, { ifVersion: cur.version }).catch(() => undefined);
  }

  /** Claims the slug and SKUs `next` adds over `prev`; rolls back and throws when one is taken. */
  async function claimAll(next: Product, prev: Product | null) {
    const done: [string, string][] = [];
    const rollback = async () => {
      for (const [c, k] of done) await unclaim(c, k, next.id);
    };
    if (!prev || prev.slug !== next.slug) {
      if (!(await claim(PRODUCT_SLUGS, next.slug, { productId: next.id }))) throw new ProductError("slug-taken", `products: slug "${next.slug}" is taken`);
      done.push([PRODUCT_SLUGS, next.slug]);
    }
    const old = new Map(prev ? skusOf(prev) : []);
    for (const [sku, variantId] of skusOf(next)) {
      if (old.has(sku) && old.get(sku) === variantId) continue;
      if (!(await claim(PRODUCT_SKUS, sku, { productId: next.id, variantId }))) {
        await rollback();
        throw new ProductError("sku-taken", `products: SKU ${sku} is taken`);
      }
      done.push([PRODUCT_SKUS, sku]);
    }
    return rollback;
  }

  /** Releases what `prev` had and `next` dropped. */
  async function releaseDropped(prev: Product, next: Product | null) {
    if (!next || prev.slug !== next.slug) await unclaim(PRODUCT_SLUGS, prev.slug, prev.id);
    const keep = new Set(next ? skusOf(next).map(([s]) => s) : []);
    for (const [sku] of skusOf(prev)) if (!keep.has(sku)) await unclaim(PRODUCT_SKUS, sku, prev.id);
  }

  function build(input: ProductInput, base?: Product): Product {
    const at = now().toISOString();
    const p: Product = {
      ...(base ?? {}),
      ...input,
      id: base?.id ?? newId("prd"),
      slug: input.slug ?? base?.slug ?? slugify(input.name ?? ""),
      status: input.status ?? base?.status ?? "draft",
      images: input.images ?? base?.images ?? [],
      categories: input.categories ?? base?.categories ?? [],
      options: input.options ?? base?.options ?? [],
      variants: (input.variants ?? base?.variants ?? []).map((v) => ({ ...v, id: v.id ?? newId("var"), options: v.options ?? {} })),
      createdAt: base?.createdAt ?? at,
      updatedAt: at,
    } as Product;
    for (const k of Object.keys(p) as (keyof Product)[]) if (p[k] === undefined) delete p[k];
    validate(p);
    return p;
  }

  const repo = {
    store,

    async get(id: string): Promise<Product | null> {
      return (await store.get<Product>(PRODUCTS, id))?.value ?? null;
    },

    async getBySlug(slug: string): Promise<Product | null> {
      const idx = await store.get<{ productId: string }>(PRODUCT_SLUGS, slug);
      if (!idx) return null;
      const p = await repo.get(idx.value.productId);
      return p?.slug === slug ? p : null;
    },

    /** The product and variant that own a SKU. */
    async getBySku(sku: string): Promise<{ product: Product; variant?: ProductVariant } | null> {
      const idx = await store.get<{ productId: string; variantId?: string | null }>(PRODUCT_SKUS, sku);
      if (!idx) return null;
      const product = await repo.get(idx.value.productId);
      if (!product) return null;
      if (!idx.value.variantId) return product.sku === sku ? { product } : null;
      const variant = product.variants.find((v) => v.id === idx.value.variantId && v.sku === sku);
      return variant ? { product, variant } : null;
    },

    async create(input: ProductInput): Promise<Product> {
      const p = build(input);
      const rollback = await claimAll(p, null);
      try {
        await store.put(PRODUCTS, p.id, p, { ifVersion: 0 });
      } catch (e) {
        await rollback();
        throw e;
      }
      return p;
    },

    /** Merges `patch` (arrays replace whole). `ifVersion` rejects an edit made on a stale copy. */
    async update(id: string, patch: ProductPatch, o: { ifVersion?: number } = {}): Promise<Product> {
      const rec = await store.get<Product>(PRODUCTS, id);
      if (!rec) throw new ProductError("not-found", `products: ${id} not found`);
      const prev = rec.value;
      const next = build({ ...prev, ...patch } as ProductInput, prev);
      const rollback = await claimAll(next, prev);
      try {
        await store.put(PRODUCTS, id, next, { ifVersion: o.ifVersion ?? rec.version });
      } catch (e) {
        await rollback();
        throw e;
      }
      await releaseDropped(prev, next);
      return next;
    },

    async setStatus(id: string, status: ProductStatus): Promise<Product> {
      return repo.update(id, { status });
    },

    /** Deletes for good (prefer `archived`: old orders keep their own copy either way). */
    async delete(id: string): Promise<boolean> {
      const rec = await store.get<Product>(PRODUCTS, id);
      if (!rec) return false;
      await store.delete(PRODUCTS, id, { ifVersion: rec.version });
      await releaseDropped(rec.value, null);
      return true;
    },

    /** Creation order. Filters run in memory (see the module comment). */
    async list(q: { status?: ProductStatus | ProductStatus[]; category?: string; q?: string } = {}): Promise<Product[]> {
      const statuses = q.status === undefined ? null : new Set(Array.isArray(q.status) ? q.status : [q.status]);
      const fold = (x: string) => x.toLocaleLowerCase("tr").replace(/ı/g, "i");
      const text = q.q ? fold(q.q.trim()) : "";
      return (await listAll<Product>(store, PRODUCTS))
        .map((r) => r.value)
        .filter((p) => (!statuses || statuses.has(p.status)) && (!q.category || p.categories.includes(q.category)) && (!text || fold(`${p.name} ${p.slug} ${p.sku ?? ""} ${p.variants.map((v) => v.sku).join(" ")}`).includes(text)));
    },

    /** Replaces one variant's fields (price changes from the admin's variant table). */
    async updateVariant(id: string, variantId: string, patch: Partial<Omit<ProductVariant, "id">>): Promise<Product> {
      const p = await repo.get(id);
      if (!p) throw new ProductError("not-found", `products: ${id} not found`);
      if (!p.variants.some((v) => v.id === variantId)) throw new ProductError("not-found", `products: variant ${variantId} not found`);
      return repo.update(id, { variants: p.variants.map((v) => (v.id === variantId ? { ...v, ...patch } : v)) });
    },
  };
  return repo;
}

export type ProductRepo = ReturnType<typeof createProductRepo>;

export interface CatalogFromStoreOptions {
  currency: string;
  vatRate?: number;
  shipping?: StoreShipping;
  shippingRules?: ShippingRules;
  coupons?: Coupon[];
  /** Marks SKUs without sellable stock unavailable (sold out). */
  inventory?: Inventory;
}

/** Active products as the `Catalog` that `priceCart`, `createCheckout` and `createPaytrCheckout` take. */
export async function catalogFromStore(store: DataStore, opts: CatalogFromStoreOptions): Promise<Catalog> {
  const products = (await listAll<Product>(store, PRODUCTS)).map((r) => r.value).filter((p) => p.status === "active");
  let stock: Record<string, number> = {};
  if (opts.inventory) {
    const skus = products.flatMap((p) => skusOf(p).map(([s]) => s));
    stock = await opts.inventory.availability(skus);
  }
  const soldOut = (sku: string | undefined) => !!opts.inventory && !!sku && (stock[sku] ?? Infinity) <= 0;
  const toCatalog = (p: Product): CatalogProduct => ({
    id: p.id,
    name: p.name,
    price: p.price,
    ...(p.vatRate !== undefined ? { vatRate: p.vatRate } : {}),
    ...(p.categories[0] ? { category: p.categories[0] } : {}),
    ...(p.itemType ? { itemType: p.itemType } : {}),
    ...(p.maxQty !== undefined ? { maxQty: p.maxQty } : {}),
    ...(p.sku ? { sku: p.sku } : {}),
    ...(p.weight !== undefined ? { weight: p.weight } : {}),
    ...(p.desi !== undefined ? { desi: p.desi } : {}),
    ...(!p.variants.length && soldOut(p.sku) ? { available: false } : {}),
    ...(p.variants.length
      ? {
          variants: p.variants.map((v) => ({
            id: v.id,
            name: variantName(v),
            sku: v.sku,
            ...(v.price !== undefined ? { price: v.price } : {}),
            ...(v.weight !== undefined ? { weight: v.weight } : {}),
            ...(v.desi !== undefined ? { desi: v.desi } : {}),
            ...(v.available === false || soldOut(v.sku) ? { available: false } : {}),
          })),
        }
      : {}),
  });
  return {
    currency: opts.currency,
    products: products.map(toCatalog),
    ...(opts.vatRate !== undefined ? { vatRate: opts.vatRate } : {}),
    ...(opts.shipping ? { shipping: opts.shipping } : {}),
    ...(opts.shippingRules ? { shippingRules: opts.shippingRules } : {}),
    ...(opts.coupons ? { coupons: opts.coupons } : {}),
  };
}

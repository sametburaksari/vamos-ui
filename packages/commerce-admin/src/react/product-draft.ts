// Pure state for the product editor: product ↔ form draft, the variants matrix built from the
// option axes, and the stock changes to save after the product. No React, unit-testable.
import type { ImageRef } from "@vamos-ui/react/blocks/schema";
import type { Product, ProductBody, StockLevel } from "./api";

export interface VariantDraft {
  /** Kept for existing variants so their id (and order history links) stay stable. */
  id?: string;
  sku: string;
  options: Record<string, string>;
  /** Minor units; undefined = the product price. */
  price?: number;
  onHand?: number;
  lowStockAt?: number;
}

export type ImageDraft = ImageRef | { assetId: string; alt?: string; preview?: string };

export interface ProductDraft {
  name: string;
  slug: string;
  description: string;
  status: Product["status"];
  price?: number;
  compareAtPrice?: number;
  vatRate?: number;
  sku: string;
  barcode: string;
  weight?: number;
  desi?: number;
  categories: string;
  images: ImageDraft[];
  options: { name: string; values: string }[];
  variants: VariantDraft[];
  /** Stock of a product without variants. */
  onHand?: number;
  lowStockAt?: number;
  seoTitle: string;
  seoDescription: string;
  noindex: boolean;
}

export const emptyDraft = (): ProductDraft => ({ name: "", slug: "", description: "", status: "draft", sku: "", barcode: "", categories: "", images: [], options: [], variants: [], seoTitle: "", seoDescription: "", noindex: false });

const split = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function toDraft(p: Product, stock: Record<string, StockLevel | null> = {}): ProductDraft {
  const lvl = (sku?: string) => (sku ? stock[sku] : null);
  return {
    name: p.name,
    slug: p.slug,
    description: p.description ?? "",
    status: p.status,
    price: p.price,
    compareAtPrice: p.compareAtPrice,
    vatRate: p.vatRate,
    sku: p.sku ?? "",
    barcode: p.barcode ?? "",
    weight: p.weight,
    desi: p.desi,
    categories: p.categories.join(", "),
    images: p.images,
    options: p.options.map((o) => ({ name: o.name, values: o.values.join(", ") })),
    variants: p.variants.map((v) => ({ id: v.id, sku: v.sku, options: v.options, price: v.price, onHand: lvl(v.sku)?.onHand, lowStockAt: lvl(v.sku)?.lowStockAt })),
    onHand: lvl(p.sku)?.onHand,
    lowStockAt: lvl(p.sku)?.lowStockAt,
    seoTitle: p.seo?.title ?? "",
    seoDescription: p.seo?.description ?? "",
    noindex: !!p.seo?.noindex,
  };
}

/** Option axes with at least one value. */
export const axesOf = (d: Pick<ProductDraft, "options">) => d.options.map((o) => ({ name: o.name.trim(), values: [...new Set(split(o.values))] })).filter((o) => o.name && o.values.length);

const skuPart = (s: string) =>
  s
    .toLocaleUpperCase("tr")
    .replace(/İ/g, "I")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9]+/g, "")
    .slice(0, 12);

/**
 * Every combination of the option values, in axis order. Rows that already exist (same option
 * values) keep their id, SKU, price and stock; new rows get a SKU from the base SKU (or name).
 */
export function buildVariants(d: ProductDraft): VariantDraft[] {
  const axes = axesOf(d);
  if (!axes.length) return [];
  let combos: Record<string, string>[] = [{}];
  for (const a of axes) combos = combos.flatMap((c) => a.values.map((v) => ({ ...c, [a.name]: v })));
  const key = (o: Record<string, string>) => axes.map((a) => `${a.name}=${o[a.name] ?? ""}`).join("|");
  const existing = new Map(d.variants.map((v) => [key(v.options), v]));
  const base = skuPart(d.sku) || skuPart(d.name) || "SKU";
  return combos.map((c) => existing.get(key(c)) ?? { sku: [base, ...axes.map((a) => skuPart(c[a.name]!))].join("-"), options: c });
}

export const variantLabel = (v: Pick<VariantDraft, "options">) => Object.values(v.options).join(" / ");

/** The request body for create / update. */
export function fromDraft(d: ProductDraft): ProductBody {
  const axes = axesOf(d);
  return {
    name: d.name.trim(),
    ...(d.slug.trim() ? { slug: d.slug.trim() } : {}),
    description: d.description.trim() || (null as never),
    status: d.status,
    price: d.price ?? 0,
    compareAtPrice: d.compareAtPrice ?? (null as never),
    vatRate: d.vatRate ?? (null as never),
    sku: (d.variants.length ? "" : d.sku.trim()) || (null as never),
    barcode: d.barcode.trim() || (null as never),
    weight: d.weight ?? (null as never),
    desi: d.desi ?? (null as never),
    categories: split(d.categories),
    images: d.images.map((i) => ("src" in i ? i : { assetId: i.assetId, ...(i.alt ? { alt: i.alt } : {}) })),
    options: axes,
    variants: d.variants.map((v) => ({ ...(v.id ? { id: v.id } : {}), sku: v.sku.trim(), options: v.options, price: v.price ?? (null as never) })),
    seo: d.seoTitle.trim() || d.seoDescription.trim() || d.noindex ? { ...(d.seoTitle.trim() ? { title: d.seoTitle.trim() } : {}), ...(d.seoDescription.trim() ? { description: d.seoDescription.trim() } : {}), ...(d.noindex ? { noindex: true } : {}) } : (null as never),
  };
}

/** SKUs whose stock fields differ from what was loaded (`before` = SKU → level). */
export function stockChanges(d: ProductDraft, before: Record<string, StockLevel | null>): { sku: string; onHand?: number; lowStockAt?: number | null }[] {
  const rows = d.variants.length ? d.variants.map((v) => ({ sku: v.sku.trim(), onHand: v.onHand, lowStockAt: v.lowStockAt })) : d.sku.trim() ? [{ sku: d.sku.trim(), onHand: d.onHand, lowStockAt: d.lowStockAt }] : [];
  const out: { sku: string; onHand?: number; lowStockAt?: number | null }[] = [];
  for (const r of rows) {
    if (!r.sku) continue;
    const b = before[r.sku] ?? null;
    const change: { sku: string; onHand?: number; lowStockAt?: number | null } = { sku: r.sku };
    if (r.onHand !== undefined && r.onHand !== b?.onHand) change.onHand = r.onHand;
    if ((r.lowStockAt ?? null) !== (b?.lowStockAt ?? null) && (b || r.lowStockAt !== undefined)) change.lowStockAt = r.lowStockAt ?? null;
    if (Object.keys(change).length > 1) out.push(change);
  }
  return out;
}

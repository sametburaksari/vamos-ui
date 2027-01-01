// Product data for the storefront pages (active products, stock per SKU). NODE-ONLY.
import { toDecimal } from "@vamos-ui/react/commerce";
import type { Product } from "@vamos-ui/react/commerce/server";
import type { ProductCardData } from "@vamos-ui/react/blocks";
import { shop } from "./shop";

export interface StorefrontVariant {
  id: string;
  name: string;
  options: Record<string, string>;
  price: number;
  compareAtPrice?: number;
  available: number;
  sellable: boolean;
}

export interface StorefrontProduct {
  id: string;
  slug: string;
  name: string;
  categories: string[];
  createdAt: string;
  description?: string;
  price: number;
  compareAtPrice?: number;
  currency: string;
  image?: { src: string; alt: string; width: number; height: number };
  options: { name: string; values: string[] }[];
  variants: StorefrontVariant[];
  /** Products without variants. */
  available: number;
  sellable: boolean;
  seo?: Product["seo"];
}

const altOf = (alt: unknown, name: string) => (typeof alt === "string" ? alt : alt && typeof alt === "object" ? String(Object.values(alt)[0] ?? name) : name);

async function load() {
  const s = await shop();
  const [{ value: settings }, products] = await Promise.all([s.config.settings(), s.products.list({ status: "active" })]);
  const skus = products.flatMap((p) => (p.variants.length ? p.variants.map((v) => v.sku) : p.sku ? [p.sku] : []));
  const avail = await s.inventory.availability(skus);
  const qty = (sku: string | undefined) => (sku ? (avail[sku] ?? Infinity) : Infinity);
  const toView = (p: Product): StorefrontProduct => {
    const variants = p.variants.map((v) => {
      const a = qty(v.sku);
      return { id: v.id, name: v.name ?? Object.values(v.options).join(" / "), options: v.options, price: v.price ?? p.price, ...(v.compareAtPrice ? { compareAtPrice: v.compareAtPrice } : {}), available: Number.isFinite(a) ? a : 999, sellable: v.available !== false && a > 0 };
    });
    const own = qty(p.sku);
    const img = p.images[0];
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      categories: p.categories,
      createdAt: p.createdAt,
      ...(p.description ? { description: p.description } : {}),
      price: p.price,
      ...(p.compareAtPrice ? { compareAtPrice: p.compareAtPrice } : {}),
      currency: settings.currency,
      ...(img ? { image: { src: img.src, alt: altOf(img.alt, p.name), width: img.width, height: img.height } } : {}),
      options: p.options,
      variants,
      available: Number.isFinite(own) ? own : 999,
      sellable: variants.length ? variants.some((v) => v.sellable) : own > 0,
      ...(p.seo ? { seo: p.seo } : {}),
    };
  };
  return products.map(toView).sort((a, b) => a.name.localeCompare(b.name));
}

export const listProducts = load;

export async function getProduct(slug: string): Promise<StorefrontProduct | null> {
  return (await load()).find((p) => p.slug === slug) ?? null;
}

export function toCard(p: StorefrontProduct): ProductCardData {
  const prices = p.variants.length ? p.variants.map((v) => v.price) : [p.price];
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const m = (n: number) => ({ amount: toDecimal(n), currency: p.currency });
  return {
    id: p.id,
    title: p.name,
    href: `/shop/${p.slug}`,
    ...(p.image ? { image: p.image } : {}),
    ...(min === max ? { price: m(min) } : { priceRange: { min: m(min), max: m(max) } }),
    ...(p.compareAtPrice && min === max ? { compareAt: m(p.compareAtPrice) } : {}),
    soldOut: !p.sellable,
  };
}

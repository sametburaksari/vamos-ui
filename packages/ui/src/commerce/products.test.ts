import { memoryStore } from "../data/memory";
import { createInventory } from "./inventory";
import { priceCart } from "./pricing";
import { catalogFromStore, createProductRepo, ProductError, slugify } from "./products";

const img = { src: "/media/mug.jpg", alt: "A stoneware mug", width: 1200, height: 900 };

const mugInput = {
  name: "Stoneware mug",
  price: 349_90,
  status: "active" as const,
  categories: ["Kitchen"],
  images: [img],
  weight: 450,
  desi: 2,
  options: [{ name: "Colour", values: ["Sand", "Ink"] }],
  variants: [
    { sku: "MUG-SAND", options: { Colour: "Sand" } },
    { sku: "MUG-INK", options: { Colour: "Ink" }, price: 379_90, compareAtPrice: 420_00 },
  ],
  seo: { title: "Stoneware mug", description: "Hand-thrown." },
};

describe("products", () => {
  it("creates with a slug from the name, finds by id, slug and SKU", async () => {
    const repo = createProductRepo(memoryStore());
    const p = await repo.create(mugInput);
    expect(p).toMatchObject({ slug: "stoneware-mug", status: "active", images: [img] });
    expect(p.id).toMatch(/^prd_/);
    expect(p.variants.map((v) => v.id)).toEqual([expect.stringMatching(/^var_/), expect.stringMatching(/^var_/)]);
    expect((await repo.get(p.id))?.name).toBe("Stoneware mug");
    expect((await repo.getBySlug("stoneware-mug"))?.id).toBe(p.id);
    const bySku = await repo.getBySku("MUG-INK");
    expect(bySku?.variant?.price).toBe(379_90);
  });

  it("keeps slugs and SKUs unique, also across concurrent creates", async () => {
    const repo = createProductRepo(memoryStore());
    await repo.create(mugInput);
    await expect(repo.create({ ...mugInput, variants: [] })).rejects.toMatchObject({ code: "slug-taken" });
    await expect(repo.create({ ...mugInput, slug: "other-mug" })).rejects.toMatchObject({ code: "sku-taken" });
    // The failed create rolled back its slug claim.
    expect(await repo.getBySlug("other-mug")).toBeNull();
    const racers = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => repo.create({ name: `Bowl ${i}`, slug: "bowl", price: 100_00, sku: `BOWL-${i}` })));
    expect(racers.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await repo.list({ q: "bowl" })).length).toBe(1);
  });

  it("validates prices, statuses, option values and duplicate SKUs", async () => {
    const repo = createProductRepo(memoryStore());
    await expect(repo.create({ ...mugInput, price: 10.5 })).rejects.toBeInstanceOf(ProductError);
    await expect(repo.create({ ...mugInput, status: "live" as never })).rejects.toThrow(/status/);
    await expect(repo.create({ ...mugInput, variants: [{ sku: "X", options: { Colour: "Red" } }] })).rejects.toThrow(/option values/);
    await expect(repo.create({ ...mugInput, variants: [{ sku: "X", options: {} }, { sku: "X", options: {} }] })).rejects.toThrow(/twice/);
    await expect(repo.create({ ...mugInput, slug: "Bad Slug" })).rejects.toThrow(/slug/);
  });

  it("update moves the slug and SKU claims; delete frees them; stale ifVersion fails", async () => {
    const store = memoryStore();
    const repo = createProductRepo(store);
    const p = await repo.create(mugInput);
    const u = await repo.update(p.id, { slug: "mug", variants: [{ ...p.variants[0]!, sku: "MUG-SAND-2" }] });
    expect(u.createdAt).toBe(p.createdAt);
    expect(await repo.getBySlug("stoneware-mug")).toBeNull();
    expect((await repo.getBySlug("mug"))?.id).toBe(p.id);
    expect(await repo.getBySku("MUG-INK")).toBeNull();
    expect((await repo.getBySku("MUG-SAND-2"))?.variant?.id).toBe(p.variants[0]!.id);
    await expect(repo.update(p.id, { name: "Stale" }, { ifVersion: 1 })).rejects.toMatchObject({ code: "conflict" });
    const v2 = await repo.updateVariant(p.id, p.variants[0]!.id, { price: 299_90 });
    expect(v2.variants[0]!.price).toBe(299_90);
    expect(await repo.delete(p.id)).toBe(true);
    expect(await repo.getBySlug("mug")).toBeNull();
    // The slug is free again.
    await repo.create({ ...mugInput, slug: "mug" });
  });

  it("list filters by status, category and text", async () => {
    const repo = createProductRepo(memoryStore());
    await repo.create(mugInput);
    await repo.create({ name: "Glaze guide", price: 120_00, status: "draft", categories: ["Books"], itemType: "VIRTUAL" });
    expect((await repo.list({ status: "active" })).map((p) => p.name)).toEqual(["Stoneware mug"]);
    expect((await repo.list({ category: "Books" })).map((p) => p.name)).toEqual(["Glaze guide"]);
    expect((await repo.list({ q: "mug-ink" })).length).toBe(1);
  });

  it("catalogFromStore builds a Catalog priceCart accepts, with SKUs and sold-out variants", async () => {
    const store = memoryStore();
    const repo = createProductRepo(store);
    const inventory = createInventory(store);
    const p = await repo.create(mugInput);
    await repo.create({ name: "Draft thing", price: 10_00 });
    await inventory.set("MUG-SAND", { onHand: 0 });
    await inventory.set("MUG-INK", { onHand: 4 });
    const catalog = await catalogFromStore(store, { currency: "TRY", vatRate: 20, shipping: { flat: 79_90 }, inventory });
    expect(catalog.products).toHaveLength(1);
    expect(catalog.products[0]).toMatchObject({ id: p.id, category: "Kitchen", weight: 450, variants: [{ name: "Sand", sku: "MUG-SAND", available: false }, { name: "Ink", sku: "MUG-INK", price: 379_90 }] });
    const ok = priceCart(catalog, [{ productId: p.id, variantId: p.variants[1]!.id, qty: 2 }]);
    if (!ok.ok) throw new Error("expected ok");
    expect(ok.quote.lines[0]).toMatchObject({ sku: "MUG-INK", unit: 379_90, total: 759_80 });
    expect(ok.quote.total).toBe(759_80 + 79_90);
    const sold = priceCart(catalog, [{ productId: p.id, variantId: p.variants[0]!.id, qty: 1 }]);
    expect(sold).toEqual({ ok: false, issues: [{ index: 0, code: "unavailable", productId: p.id }] });
  });

  it("slugify folds Turkish letters", () => {
    expect(slugify("Çay Bardağı No.2 — İnce")).toBe("cay-bardagi-no-2-ince");
  });
});

// Optional demo content: a fictional, sector-neutral store ("Fieldstone Supply") with a home page
// and an about page built from layout blocks, a header and footer, shipping and three products
// with variants and stock. Safe to run twice: existing settings, pages (by slug) and products (by
// slug) are left alone. No user is created — open /admin afterwards to set up the owner.
//
//   pnpm --filter @vamos-ui/site seed            # DATA_DIR from the environment, default ./.data
import { siteRegistry } from "@vamos-ui/react/blocks/registry";
import type { BlockNode, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { newBlockId, pagesRepo, settingsRepo, mediaRepo, toImageRef, validateDoc } from "@vamos-ui/builder";
import { configRepo, createServices } from "@vamos-ui/commerce-admin";
import { openData } from "../src/lib/server/data";
import { gradientPng } from "./png";

const L = (en: string, tr: string) => ({ en, tr });
const node = (type: string, props: Record<string, unknown>, extra: Partial<BlockNode> = {}): BlockNode => ({ id: newBlockId(), type, v: 1, props, ...extra });
const cta = (href: string, en: string, tr: string, style = "primary") => ({ link: { href, label: L(en, tr) }, style });

const header: BlockNode[] = [
  node(
    "navbar",
    {
      wordmark: "Fieldstone",
      items: [
        { label: L("Shop", "Mağaza"), href: "/shop" },
        { label: L("About", "Hakkımızda"), href: "/about" },
        { label: L("Track order", "Sipariş takibi"), href: "/order" },
        { label: L("Returns", "İade"), href: "/returns" },
      ],
      actions: [cta("/cart", "Cart", "Sepet", "secondary")],
      sticky: true,
    },
    { variant: "bar" },
  ),
];

const footer: BlockNode[] = [
  node(
    "footer",
    {
      brand: { name: "Fieldstone Supply" },
      about: L("Everyday goods, made to last. A demo store for the Vamos UI reference site.", "Uzun ömürlü gündelik ürünler. Vamos UI örnek sitesi için bir demo mağaza."),
      columns: [
        { title: L("Shop", "Mağaza"), links: [{ href: "/shop", label: L("All products", "Tüm ürünler") }, { href: "/cart", label: L("Cart", "Sepet") }] },
        { title: L("Help", "Yardım"), links: [{ href: "/order", label: L("Track an order", "Sipariş takibi") }, { href: "/returns", label: L("Returns", "İade") }] },
      ],
      legalLinks: [{ href: "/about", label: L("About", "Hakkımızda") }],
    },
    { variant: "columns" },
  ),
];

const iconBox = (index: string, title: [string, string], text: [string, string]) => node("icon-box", { index, title: L(...title), text: L(...text) }, { variant: "stacked" });

const home: VamosDoc = {
  version: 1,
  seo: { title: L("Everyday goods, made to last", "Uzun ömürlü gündelik ürünler"), description: L("Totes, mugs and tees in a handful of honest colours.", "Birkaç dürüst renkte çanta, kupa ve tişört.") },
  blocks: [
    node(
      "hero",
      {
        eyebrow: L("Fieldstone Supply", "Fieldstone Supply"),
        title: L("Everyday goods, made to *last*", "Uzun ömürlü *gündelik* ürünler"),
        lead: L("A small range of totes, mugs and tees. Free delivery over 1,000 TL, returns within 14 days.", "Küçük bir çanta, kupa ve tişört seçkisi. 1.000 TL üzeri ücretsiz kargo, 14 gün içinde iade."),
        actions: [cta("/shop", "Shop the range", "Ürünlere göz atın")],
      },
      { variant: "statement" },
    ),
    node(
      "container",
      { columns: { base: 1, md: 3 }, gap: "lg" },
      {
        variant: "grid",
        slots: {
          items: [
            iconBox("01", ["Built to be *used*", "Kullanmak *için*"], ["Heavy cotton, glazed stoneware, double stitching.", "Kalın pamuk, sırlı taş seramik, çift dikiş."]),
            iconBox("02", ["Ships in *two days*", "İki günde *kargoda*"], ["Everything in stock leaves within two working days.", "Stoktaki her ürün iki iş günü içinde yola çıkar."]),
            iconBox("03", ["Easy *returns*", "Kolay *iade*"], ["Changed your mind? Send it back within 14 days.", "Vazgeçtiniz mi? 14 gün içinde geri gönderin."]),
          ],
        },
      },
    ),
    node("cta", { title: L("Find your *colour*", "Renginizi *bulun*"), lead: L("Three products, a few honest colours.", "Üç ürün, birkaç dürüst renk."), actions: [cta("/shop", "Go to the shop", "Mağazaya git")] }, { variant: "band" }),
  ],
};

const about: VamosDoc = {
  version: 1,
  seo: { title: L("About us", "Hakkımızda"), description: L("Who makes Fieldstone goods and how.", "Fieldstone ürünlerini kim, nasıl yapıyor.") },
  blocks: [
    node("page-intro", { title: L("About *us*", "*Hakkımızda*"), lead: L("A demo store with fictional products, built to show the page builder and the store working together.", "Sayfa oluşturucu ile mağazanın birlikte çalışmasını göstermek için kurgusal ürünlerle bir demo mağaza.") }),
    node(
      "columns",
      { ratio: "1:1" },
      {
        slots: {
          items: [
            node("column", {}, { slots: { items: [iconBox("A", ["Small *batches*", "Küçük *partiler*"], ["We make a little at a time and restock often.", "Az az üretir, sık sık stok yenileriz."])] } }),
            node("column", {}, { slots: { items: [iconBox("B", ["Plain *packaging*", "Sade *ambalaj*"], ["Recycled paper, no plastic fillers.", "Geri dönüştürülmüş kâğıt, plastik dolgu yok."])] } }),
          ],
        },
      },
    ),
  ],
};

async function main() {
  const { store, blobs, dir } = openData();
  const settings = settingsRepo(store);
  const pages = pagesRepo(store, { registry: siteRegistry });
  const media = mediaRepo(store, blobs);

  for (const [name, doc] of [["home", home], ["about", about]] as const) {
    const v = validateDoc(doc, siteRegistry);
    if (!v.ok) throw new Error(`seed: the ${name} page does not validate: ${JSON.stringify(v.issues, null, 2)}`);
  }
  for (const [name, region] of [["header", header], ["footer", footer]] as const) {
    const v = validateDoc({ version: 1, blocks: [], layout: { [name]: region } }, siteRegistry);
    if (!v.ok) throw new Error(`seed: the ${name} does not validate: ${JSON.stringify(v.issues, null, 2)}`);
  }

  if (!(await settings.get())) {
    await settings.save({
      name: "Fieldstone Supply",
      tagline: L("Everyday goods, made to last.", "Uzun ömürlü gündelik ürünler."),
      locales: ["en", "tr"],
      defaultLocale: "en",
      theme: { mode: "system", material: "solid", accent: "ocean", density: "comfortable", font: "system", radius: "default", scene: "none" },
      regions: { header, footer },
      seo: { titleTemplate: "%s · Fieldstone Supply", description: L("Totes, mugs and tees in a handful of honest colours.", "Birkaç dürüst renkte çanta, kupa ve tişört.") },
    });
    console.log("seed: site settings");
  }

  for (const [slug, title, doc] of [["", L("Home", "Ana sayfa"), home], ["about", L("About", "Hakkımızda"), about]] as const) {
    if (await pages.findBySlug("en", slug)) continue;
    const p = await pages.create({ title, slugs: { en: slug, tr: slug === "" ? "" : "hakkimizda" }, doc });
    await pages.publish(p.id);
    console.log(`seed: page /${slug}`);
  }

  const shop = createServices(store, {});
  const cfg = configRepo(store);
  if ((await cfg.shipping()).version === 0) {
    await cfg.saveShipping({ methods: [{ id: "standard", label: "Standard delivery", speed: "2–4 days", rate: { kind: "flat", amount: 4900 }, freeOver: 100000 }], defaultMethod: "standard" });
    console.log("seed: shipping");
  }
  if ((await cfg.settings()).version === 0) await cfg.saveSettings({ orderPrefix: "FS" });

  const image = async (file: string, alt: string, a: [number, number, number], b: [number, number, number]) => toImageRef(await media.upload({ bytes: gradientPng(800, 1000, a, b), filename: file, alt }), { alt });

  const products = [
    {
      slug: "canvas-tote",
      name: "Canvas tote",
      description: "Heavy cotton canvas, reinforced handles, an inside pocket. Holds a week of groceries.",
      price: 59000,
      categories: ["Bags"],
      options: [{ name: "Colour", values: ["Sand", "Moss", "Ink"] }],
      variants: [
        { sku: "TOTE-SAND", options: { Colour: "Sand" } },
        { sku: "TOTE-MOSS", options: { Colour: "Moss" } },
        { sku: "TOTE-INK", options: { Colour: "Ink" }, price: 64000 },
      ],
      stock: { "TOTE-SAND": 12, "TOTE-MOSS": 3, "TOTE-INK": 0 },
      colours: [[214, 196, 160], [118, 138, 104]] as [[number, number, number], [number, number, number]],
    },
    {
      slug: "stoneware-mug",
      name: "Stoneware mug",
      description: "Glazed stoneware, 350 ml, dishwasher safe.",
      price: 34000,
      categories: ["Kitchen"],
      sku: "MUG-01",
      options: [],
      variants: [],
      stock: { "MUG-01": 25 },
      colours: [[180, 196, 210], [70, 92, 120]] as [[number, number, number], [number, number, number]],
    },
    {
      slug: "cotton-tee",
      name: "Cotton tee",
      description: "Mid-weight organic cotton, relaxed fit.",
      price: 45000,
      categories: ["Clothing"],
      options: [{ name: "Size", values: ["S", "M", "L"] }],
      variants: [
        { sku: "TEE-S", options: { Size: "S" } },
        { sku: "TEE-M", options: { Size: "M" } },
        { sku: "TEE-L", options: { Size: "L" } },
      ],
      stock: { "TEE-S": 8, "TEE-M": 8, "TEE-L": 2 },
      colours: [[236, 228, 216], [196, 120, 96]] as [[number, number, number], [number, number, number]],
    },
  ];
  for (const p of products) {
    if (await shop.products.getBySlug(p.slug)) continue;
    const img = await image(`${p.slug}.png`, p.name, ...p.colours);
    await shop.products.create({
      slug: p.slug,
      name: p.name,
      description: p.description,
      price: p.price,
      status: "active",
      categories: p.categories,
      images: [img],
      options: p.options,
      variants: p.variants,
      ...(p.sku ? { sku: p.sku } : {}),
    });
    for (const [sku, onHand] of Object.entries(p.stock)) await shop.inventory.set(sku, { onHand, lowStockAt: 3 }, "seed");
    console.log(`seed: product ${p.slug}`);
  }
  console.log(`seed: done (${dir})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

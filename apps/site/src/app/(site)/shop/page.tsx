import type { Metadata } from "next";
import { ProductGrid } from "@vamos-ui/react/blocks";
import { SiteFrame } from "@/components/site-frame";
import { PageHead } from "@/components/store/page-head";
import { storePage } from "@/lib/server/page";
import { listProducts, toCard } from "@/lib/server/storefront";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await storePage();
  return { title: t.shopTitle, description: t.shopLead };
}

export default async function ShopPage() {
  const { settings, locale, t } = await storePage();
  const products = await listProducts();
  return (
    <SiteFrame settings={settings} locale={locale}>
      <PageHead title={t.shopTitle} lead={t.shopLead} />
      <ProductGrid products={products.map(toCard)} columns={3} listLabel={t.products} locale={locale} empty={{ title: t.emptyShop }} />
    </SiteFrame>
  );
}

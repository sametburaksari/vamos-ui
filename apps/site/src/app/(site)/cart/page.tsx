import type { Metadata } from "next";
import { SiteFrame } from "@/components/site-frame";
import { CartPage } from "@/components/store/cart-page";
import { PageHead } from "@/components/store/page-head";
import { storePage } from "@/lib/server/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await storePage();
  return { title: t.cartTitle, robots: { index: false } };
}

export default async function Cart() {
  const { settings, locale, t } = await storePage();
  return (
    <SiteFrame settings={settings} locale={locale}>
      <PageHead title={t.cartTitle} />
      <CartPage locale={locale} />
    </SiteFrame>
  );
}

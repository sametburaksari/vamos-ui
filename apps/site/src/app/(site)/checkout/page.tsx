import type { Metadata } from "next";
import { SiteFrame } from "@/components/site-frame";
import { CheckoutPage } from "@/components/store/checkout-page";
import { PageHead } from "@/components/store/page-head";
import { storePage } from "@/lib/server/page";
import { paymentProvider } from "@/lib/server/shop";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await storePage();
  return { title: t.checkoutTitle, robots: { index: false } };
}

export default async function Checkout() {
  const { settings, locale, t } = await storePage();
  let on = false;
  try {
    on = !!paymentProvider();
  } catch {
    on = false;
  }
  return (
    <SiteFrame settings={settings} locale={locale}>
      <PageHead title={t.checkoutTitle} />
      <CheckoutPage locale={locale} paymentsOn={on} />
    </SiteFrame>
  );
}

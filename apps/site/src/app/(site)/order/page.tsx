import type { Metadata } from "next";
import { Container } from "@vamos-ui/react/blocks";
import { SiteFrame } from "@/components/site-frame";
import { OrderPage } from "@/components/store/order-page";
import { PageHead } from "@/components/store/page-head";
import { storePage } from "@/lib/server/page";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await storePage();
  return { title: t.orderTitle, robots: { index: false } };
}

export default async function Page() {
  const { settings, locale, t } = await storePage();
  return (
    <SiteFrame settings={settings} locale={locale}>
      <PageHead title={t.orderTitle} lead={t.orderLead} />
      <Container className="@container max-w-3xl pb-16">
        <OrderPage locale={locale} />
      </Container>
    </SiteFrame>
  );
}

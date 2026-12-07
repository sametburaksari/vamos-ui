import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Container, JsonLd, productJsonLd } from "@vamos-ui/react/blocks";
import { SiteFrame } from "@/components/site-frame";
import { AddToCart } from "@/components/store/add-to-cart";
import { storePage } from "@/lib/server/page";
import { getProduct, toCard } from "@/lib/server/storefront";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await getProduct((await params).slug);
  if (!p) return {};
  return {
    title: p.seo?.title ?? p.name,
    ...(p.seo?.description || p.description ? { description: p.seo?.description ?? p.description!.slice(0, 160) } : {}),
    ...(p.seo?.noindex ? { robots: { index: false } } : {}),
    ...(p.image ? { openGraph: { images: [{ url: p.image.src }] } } : {}),
  };
}

export default async function ProductPage({ params }: Props) {
  const { settings, locale, t } = await storePage();
  const p = await getProduct((await params).slug);
  if (!p) notFound();
  const card = toCard(p);
  return (
    <SiteFrame settings={settings} locale={locale}>
      <Container className="@container py-10">
        <nav aria-label="Breadcrumb" className="mb-6 text-small text-fg-muted">
          <Link href="/shop" className="underline-offset-4 hover:underline">
            {t.shopTitle}
          </Link>{" "}
          / <span aria-current="page">{p.name}</span>
        </nav>
        <div className="grid gap-10 @3xl:grid-cols-2">
          <div className="overflow-hidden rounded-ui bg-surface-2">
            {p.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.image.src} alt={p.image.alt} width={p.image.width} height={p.image.height} className="aspect-4/5 h-auto w-full object-cover" />
            ) : (
              <div className="aspect-4/5 w-full" aria-hidden="true" />
            )}
          </div>
          <div>
            <h1 className="text-display-m font-semibold tracking-tight">{p.name}</h1>
            {p.description ? <p className="mt-4 whitespace-pre-line text-body text-fg-muted">{p.description}</p> : null}
            <AddToCart product={p} locale={locale} />
          </div>
        </div>
      </Container>
      <JsonLd data={productJsonLd(card)} />
    </SiteFrame>
  );
}

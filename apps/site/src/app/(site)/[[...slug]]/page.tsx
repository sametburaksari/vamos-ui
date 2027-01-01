// Every builder page: path → resolvePage (redirects, scheduled publish, maintenance, draft preview)
// → the block renderer with the site header/footer.
import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { siteLabelsFor } from "@vamos-ui/react/blocks";
import { BlockRenderer } from "@vamos-ui/react/render";
import { siteRegistry } from "@vamos-ui/react/blocks/registry";
import { resolvePage, type ResolveResult } from "@vamos-ui/builder/server";
import { store } from "@/lib/server/data";
import { env } from "@/lib/server/env";
import { getSettings, isEditor, splitLocale, text } from "@/lib/server/site";
import { resolvers } from "@/lib/server/resolvers";
import { Maintenance } from "@/components/maintenance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug?: string[] }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

async function resolve({ params, searchParams }: Props): Promise<ResolveResult & { uiLocale: string }> {
  const [{ slug = [] }, q, settings] = await Promise.all([params, searchParams, getSettings()]);
  const segments = slug.map((s) => decodeURIComponent(s));
  const { locale, path } = splitLocale(segments, settings);
  const secret = env.previewSecret();
  const token = typeof q.preview === "string" ? q.preview : undefined;
  const r = await resolvePage(store(), path, locale, {
    requestPath: `/${segments.join("/")}`,
    ...(secret && token ? { preview: { token, secret } } : {}),
    bypassMaintenance: settings?.maintenance.enabled ? await isEditor() : false,
  });
  return { ...r, uiLocale: locale };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const r = await resolve(props);
  if (r.kind !== "page") return {};
  const seo = r.doc.seo;
  const title = text(seo?.title, r.locale, r.settings) ?? text(r.page.title, r.locale, r.settings);
  const description = text(seo?.description, r.locale, r.settings) ?? text(r.settings?.seo.description, r.locale, r.settings);
  const image = seo?.image ?? r.settings?.seo.image;
  const home = !r.page.slugs[r.locale];
  return {
    ...(title && !home ? { title } : {}),
    ...(description ? { description } : {}),
    ...(image ? { openGraph: { images: [{ url: image.src, width: image.width, height: image.height }] } } : {}),
    ...(seo?.noindex || r.preview ? { robots: { index: false, follow: false } } : {}),
    ...(seo?.canonical ? { alternates: { canonical: seo.canonical } } : {}),
  };
}

export default async function SitePage(props: Props) {
  const r = await resolve(props);
  if (r.kind === "redirect") (r.status === 301 || r.status === 308 ? permanentRedirect : redirect)(r.location);
  if (r.kind === "not_found") notFound();
  // The 503 status + Retry-After come from the middleware, which rewrites every gated path here.
  if (r.kind === "maintenance") return <Maintenance settings={r.settings} locale={r.uiLocale} message={r.message} />;
  if (r.kind !== "page") notFound();
  return (
    <>
      {r.preview ? (
        <div role="status" className="sticky top-0 z-50 bg-accent px-4 py-1.5 text-center text-[13px] font-medium text-accent-fg">
          {r.locale.startsWith("tr") ? "Taslak önizleme — ziyaretçiler bu sürümü görmez." : "Draft preview — visitors do not see this version."}
        </div>
      ) : null}
      <BlockRenderer doc={r.doc} registry={siteRegistry} resolvers={resolvers} locale={r.locale} fallbackLocales={r.settings ? [r.settings.defaultLocale] : []} mainId="main" labels={siteLabelsFor(r.locale)} />
    </>
  );
}

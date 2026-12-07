import type { Metadata, Viewport } from "next";
import { SiteProviders } from "@/components/providers";
import { SystemMode } from "@/components/system-mode";
import { catalog } from "@/lib/server/shop";
import { headers } from "next/headers";
import { getSettings, splitLocale, text } from "@/lib/server/site";
import { siteHtmlAttributes } from "@/lib/theme";
import "./site.css";

export const dynamic = "force-dynamic";
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export async function generateMetadata(): Promise<Metadata> {
  const s = await getSettings();
  const name = s?.name ?? "Site";
  const locale = s?.defaultLocale ?? "en";
  return {
    title: { default: name, template: s?.seo.titleTemplate ?? `%s · ${name}` },
    ...(text(s?.seo.description, locale, s) ? { description: text(s?.seo.description, locale, s) } : {}),
    ...(s?.url ? { metadataBase: new URL(s.url) } : {}),
    ...(s?.brand.favicon ? { icons: { icon: s.brand.favicon } } : {}),
    ...(s?.seo.noindex ? { robots: { index: false, follow: false } } : {}),
  };
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [settings, cat] = await Promise.all([getSettings(), catalog()]);
  const theme = siteHtmlAttributes(settings?.theme);
  const path = (await headers()).get("x-site-path") ?? "/";
  const { locale } = splitLocale(path.split("/").filter(Boolean), settings);
  return (
    <html lang={locale} className={theme.className} style={theme.style} {...theme.attrs} suppressHydrationWarning>
      <head>{theme.script ? <script dangerouslySetInnerHTML={{ __html: theme.script }} /> : null}</head>
      <body className="min-h-dvh bg-scene font-sans text-fg">
        {theme.script ? <SystemMode /> : null}
        <SiteProviders catalog={cat} locale={locale}>
          {children}
        </SiteProviders>
      </body>
    </html>
  );
}

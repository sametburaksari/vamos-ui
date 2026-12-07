// Header and footer from the site settings around pages that are not builder pages (shop, cart,
// checkout, order tracking, returns, 404). Server component.
import { BlockRenderer } from "@vamos-ui/react/render";
import { blockLabelsTr } from "@vamos-ui/react/blocks";
import { siteRegistry } from "@vamos-ui/react/blocks/registry";
import type { SiteSettings } from "@vamos-ui/builder";

export function labelsFor(locale: string) {
  return locale.startsWith("tr") ? { labels: blockLabelsTr } : {};
}

export async function SiteFrame({ settings, locale, children }: { settings: SiteSettings | null; locale: string; children: React.ReactNode }) {
  const layout = settings?.regions ?? {};
  const doc = { version: 1 as const, blocks: [], layout };
  const fallbackLocales = settings ? [settings.defaultLocale] : [];
  return (
    <>
      <BlockRenderer doc={doc} registry={siteRegistry} locale={locale} fallbackLocales={fallbackLocales} regions={["header"]} {...labelsFor(locale)} />
      <main id="main" className="min-h-[50vh]">
        {children}
      </main>
      <BlockRenderer doc={doc} registry={siteRegistry} locale={locale} fallbackLocales={fallbackLocales} regions={["footer"]} {...labelsFor(locale)} />
    </>
  );
}

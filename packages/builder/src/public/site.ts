// Public-site helpers: resolve a request path to a published doc (redirects, scheduled publish,
// maintenance, draft preview), sitemap.xml, robots.txt and llms.txt. Web-standard APIs only.

import { pickLocale, type VamosDoc } from "@vamos-ui/react/blocks/schema";
import { listAll, type DataStore } from "@vamos-ui/react/data";
import { COLLECTIONS as C } from "../repo/collections";
import { pagesRepo, type PageSummary } from "../repo/pages";
import { expandGlobalSections, libraryRepo, redirectsRepo, settingsRepo } from "../repo/site";
import { normalizePath, type Page, type SiteSettings } from "../model/schemas";
import { verifyPreviewToken } from "./preview";
import { MAINTENANCE_RETRY_AFTER } from "./maintenance";

export interface ResolveOptions {
  now?: Date;
  /** Draft preview: a token from `createPreviewToken` and the same secret. */
  preview?: { token: string | null | undefined; secret: string };
  /** Signed-in editors see the site during maintenance. */
  bypassMaintenance?: boolean;
  /** `Retry-After` seconds reported with a maintenance result. Default {@link MAINTENANCE_RETRY_AFTER}. */
  retryAfter?: number;
  /** Path used for redirect matching when it differs from `path` (with the locale prefix). Default `path`. */
  requestPath?: string;
  /** Replace linked global sections by their blocks. Default true. */
  expandGlobals?: boolean;
  /** Use the site header/footer when the page has no own layout. Default true. */
  siteRegions?: boolean;
}

export type ResolveResult =
  | { kind: "page"; status: 200; page: PageSummary; doc: VamosDoc; locale: string; settings: SiteSettings | null; preview: boolean }
  | { kind: "redirect"; status: 301 | 302 | 307 | 308; location: string }
  | { kind: "maintenance"; status: 503; message?: string; settings: SiteSettings; /** Seconds, for the `Retry-After` header. */ retryAfter: number }
  | { kind: "not_found"; status: 404 };

/**
 * Finds what to show for `path` (without the locale prefix, e.g. `/about`) in `locale`.
 *
 * ```ts
 * const r = await resolvePage(store, "/about", "en", { preview: { token: url.searchParams.get("preview"), secret } });
 * if (r.kind === "redirect") return Response.redirect(new URL(r.location, url), r.status);
 * if (r.kind === "page") return render(r.doc);
 * ```
 */
export async function resolvePage(store: DataStore, path: string, locale: string, opts: ResolveOptions = {}): Promise<ResolveResult> {
  const now = opts.now ?? new Date();
  const settings = await settingsRepo(store).get();
  const pages = pagesRepo(store, { now: () => now });
  const slug = normalizePath(path).slice(1);

  let previewPageId: string | null = null;
  if (opts.preview?.token) previewPageId = await verifyPreviewToken(opts.preview.secret, opts.preview.token, { now });

  if (settings?.maintenance.enabled && !opts.bypassMaintenance && !previewPageId) {
    const message = settings.maintenance.message !== undefined ? pickLocale<string>(settings.maintenance.message as string | Record<string, string>, locale, { fallback: [settings.defaultLocale] }) : undefined;
    return { kind: "maintenance", status: 503, settings, retryAfter: opts.retryAfter ?? MAINTENANCE_RETRY_AFTER, ...(message ? { message } : {}) };
  }
  if (settings && !settings.locales.includes(locale)) return { kind: "not_found", status: 404 };

  const redirect = await redirectsRepo(store).match(opts.requestPath ?? path);
  if (redirect) return { kind: "redirect", status: redirect.status, location: redirect.to };

  let page = await pages.findBySlug(locale, slug);
  if (!page) return { kind: "not_found", status: 404 };

  let doc: VamosDoc | null;
  const preview = previewPageId === page.id;
  if (preview) doc = page.draft;
  else {
    if (page.scheduled && page.publishAt && Date.parse(page.publishAt) <= now.getTime()) page = (await pages.promoteIfDue(page.id, now)) ?? page;
    doc = page.published;
  }
  if (!doc) return { kind: "not_found", status: 404 };

  if (opts.siteRegions !== false && settings) {
    const layout = { ...settings.regions, ...doc.layout };
    if (Object.values(layout).some((l) => l?.length)) doc = { ...doc, layout };
  }
  if (opts.expandGlobals !== false) doc = await expandGlobalSections(doc, libraryRepo(store).get);
  const { draft: _d, published: _p, scheduled: _s, version: _v, ...summary } = page;
  return { kind: "page", status: 200, page: { ...summary, version: page.version }, doc, locale, settings, preview };
}

// ---------------------------------------------------------------------------------------------
// sitemap / robots / llms

export interface PublicUrlOptions {
  /** Site origin, e.g. `https://example.com`. Default: settings.url. */
  baseUrl?: string;
  /** Path of a page in a locale. Default: default locale at `/slug`, others at `/{locale}/slug`. */
  pathFor?: (slug: string, locale: string, settings: SiteSettings | null) => string;
  now?: Date;
}

export function defaultPathFor(slug: string, locale: string, settings: SiteSettings | null): string {
  const prefix = settings && locale !== settings.defaultLocale ? `/${locale}` : "";
  return `${prefix}/${slug}`.replace(/\/$/, "") || "/";
}

const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

interface LivePage {
  page: Page;
  doc: VamosDoc;
}

async function livePages(store: DataStore, now: Date): Promise<LivePage[]> {
  const out: LivePage[] = [];
  for (const r of await listAll<Page>(store, C.pages)) {
    const p = r.value;
    const due = p.scheduled && p.publishAt && Date.parse(p.publishAt) <= now.getTime();
    const doc = due ? p.scheduled : p.published;
    if (!doc || p.template || doc.seo?.noindex) continue;
    out.push({ page: p, doc });
  }
  return out.sort((a, b) => (a.page.slugs[Object.keys(a.page.slugs)[0]!] ?? "").localeCompare(b.page.slugs[Object.keys(b.page.slugs)[0]!] ?? ""));
}

function origin(settings: SiteSettings | null, o: PublicUrlOptions): string {
  const base = o.baseUrl ?? settings?.url;
  if (!base) throw new TypeError("sitemap/robots/llms: pass baseUrl or set the site URL in settings");
  return base.replace(/\/+$/, "");
}

/** sitemap.xml with hreflang alternates for pages published in several locales. */
export async function sitemapXml(store: DataStore, o: PublicUrlOptions = {}): Promise<string> {
  const settings = await settingsRepo(store).get();
  const base = origin(settings, o);
  const pathFor = o.pathFor ?? defaultPathFor;
  const head = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">`;
  if (settings?.seo.noindex) return `${head}\n</urlset>\n`;
  const lines: string[] = [head];
  for (const { page } of await livePages(store, o.now ?? new Date())) {
    const locales = Object.keys(page.slugs).filter((l) => !settings || settings.locales.includes(l));
    for (const l of locales) {
      lines.push("  <url>");
      lines.push(`    <loc>${xml(base + pathFor(page.slugs[l]!, l, settings))}</loc>`);
      if (page.publishedAt ?? page.publishAt) lines.push(`    <lastmod>${xml((page.publishedAt ?? page.publishAt)!)}</lastmod>`);
      if (locales.length > 1) {
        for (const alt of locales) lines.push(`    <xhtml:link rel="alternate" hreflang="${xml(alt)}" href="${xml(base + pathFor(page.slugs[alt]!, alt, settings))}"/>`);
        if (settings) lines.push(`    <xhtml:link rel="alternate" hreflang="x-default" href="${xml(base + pathFor(page.slugs[settings.defaultLocale] ?? page.slugs[l]!, page.slugs[settings.defaultLocale] !== undefined ? settings.defaultLocale : l, settings))}"/>`);
      }
      lines.push("  </url>");
    }
  }
  lines.push("</urlset>");
  return lines.join("\n") + "\n";
}

/** robots.txt: blocks the admin, links the sitemap; blocks everything while the site is noindex. */
export async function robotsTxt(store: DataStore, o: PublicUrlOptions & { adminPath?: string; extra?: string[] } = {}): Promise<string> {
  const settings = await settingsRepo(store).get();
  if (settings?.seo.noindex) return "User-agent: *\nDisallow: /\n";
  const base = o.baseUrl ?? settings?.url;
  const admin = (o.adminPath ?? "/admin").replace(/\/$/, "");
  return ["User-agent: *", `Disallow: ${admin}/`, ...(o.extra ?? []), ...(base ? ["", `Sitemap: ${base.replace(/\/+$/, "")}/sitemap.xml`] : [])].join("\n") + "\n";
}

/** llms.txt (llmstxt.org): site name, summary and a link list of published pages in one locale. */
export async function llmsTxt(store: DataStore, o: PublicUrlOptions & { locale?: string } = {}): Promise<string> {
  const settings = await settingsRepo(store).get();
  const base = origin(settings, o);
  const pathFor = o.pathFor ?? defaultPathFor;
  const locale = o.locale ?? settings?.defaultLocale ?? "en";
  const fallback = settings ? [settings.defaultLocale] : ["en"];
  const pick = (v: unknown) => (v === undefined ? undefined : (pickLocale(v as Record<string, string>, locale, { fallback }) as string | undefined));
  const out = [`# ${settings?.name ?? new URL(base).host}`, ""];
  const summary = pick(settings?.tagline) ?? pick(settings?.seo.description);
  if (summary) out.push(`> ${summary.replace(/\s+/g, " ").trim()}`, "");
  if (settings?.seo.noindex) return out.join("\n");
  const items: string[] = [];
  for (const { page, doc } of await livePages(store, o.now ?? new Date())) {
    const slug = page.slugs[locale];
    if (slug === undefined) continue;
    const title = (pick(doc.seo?.title) ?? pick(page.title) ?? slug) || "Home";
    const desc = pick(doc.seo?.description);
    items.push(`- [${title.replace(/[[\]]/g, "")}](${base}${pathFor(slug, locale, settings)})${desc ? `: ${desc.replace(/\s+/g, " ").trim()}` : ""}`);
  }
  if (items.length) out.push("## Pages", "", ...items, "");
  return out.join("\n");
}

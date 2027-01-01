// Page-level helpers: titles per locale, preview links, schedule times, slug checks.

import { SLUG_RE, type SiteSettings } from "../../../model/schemas";

/** The page title in `locale` (falls back to the default locale, then any). */
export function titleIn(title: string | Record<string, string> | undefined, locale: string, fallback?: string): string {
  if (!title) return "";
  if (typeof title === "string") return title;
  return title[locale] ?? (fallback ? title[fallback] : undefined) ?? Object.values(title)[0] ?? "";
}

/** Writes the title for `locale`, keeping the other locales. */
export function withTitle(title: string | Record<string, string>, locale: string, value: string, locales: readonly string[]): string | Record<string, string> {
  if (typeof title === "string") {
    if (locales.length <= 1) return value;
    return { [locales[0]!]: title, [locale]: value };
  }
  return { ...title, [locale]: value };
}

/** Public path of a page (same rule as `defaultPathFor` on the site: non-default locales get a prefix). */
export function pagePath(slug: string, locale: string, settings: Pick<SiteSettings, "defaultLocale"> | null): string {
  const prefix = settings && locale !== settings.defaultLocale ? `/${locale}` : "";
  return `${prefix}/${slug}`.replace(/\/+$/, "") || "/";
}

/** Draft preview link for the public site. */
export function previewHref(slug: string, locale: string, settings: Pick<SiteSettings, "defaultLocale" | "url"> | null, token: string): string {
  const base = settings?.url?.replace(/\/+$/, "") ?? "";
  return `${base}${pagePath(slug, locale, settings)}?preview=${encodeURIComponent(token)}`;
}

export const isValidSlug = (s: string) => SLUG_RE.test(s);

const pad = (n: number) => String(n).padStart(2, "0");

/** ISO (any offset) → local wall-clock `YYYY-MM-DDTHH:mm` (DateTimePicker value). */
export function isoToLocal(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Local wall-clock `YYYY-MM-DDTHH:mm` → ISO with offset (UTC `Z`). */
export function localToIso(local: string | null | undefined): string | null {
  if (!local) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

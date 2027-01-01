// Public-site helpers: settings, locale from the path, the shared header/footer. NODE-ONLY.
import { cache } from "react";
import { cookies } from "next/headers";
import { pickLocale } from "@vamos-ui/react/blocks/schema";
import { settingsRepo, type SiteSettings } from "@vamos-ui/builder";
import { sessionCookieName } from "@vamos-ui/builder/server";
import { store } from "./data";
import { adminApi } from "./admin-api";

export const getSettings = cache(async (): Promise<SiteSettings | null> => settingsRepo(store()).get());

/** `/tr/about` → { locale: "tr", path: "/about" }; the default locale has no prefix. */
export function splitLocale(segments: string[], settings: SiteSettings | null): { locale: string; path: string } {
  const def = settings?.defaultLocale ?? "en";
  const [first, ...rest] = segments;
  if (first && settings && first !== def && settings.locales.includes(first)) return { locale: first, path: `/${rest.join("/")}` };
  return { locale: def, path: `/${segments.join("/")}` };
}

export function text(v: unknown, locale: string, settings: SiteSettings | null): string | undefined {
  if (v === undefined || v === null) return undefined;
  return pickLocale(v as Record<string, string>, locale, { fallback: [settings?.defaultLocale ?? "en"] }) as string | undefined;
}

/** True when a signed-in admin user is looking (maintenance bypass). */
export async function isEditor(): Promise<boolean> {
  const jar = await cookies();
  return hasAdminSession((name) => jar.get(name)?.value);
}

/** True when the session cookie (secure or dev name) belongs to a signed-in admin user. */
export async function hasAdminSession(cookie: (name: string) => string | undefined): Promise<boolean> {
  const token = cookie(sessionCookieName(true)) ?? cookie(sessionCookieName(false));
  if (!token) return false;
  try {
    return !!(await adminApi().services.auth.session(token));
  } catch {
    return false;
  }
}

/** Absolute origin for sitemap/robots/llms: SITE_URL, the saved site URL, else the request. */
export function originFor(req: Request, settings: SiteSettings | null): string {
  return (process.env.SITE_URL?.trim() || settings?.url || new URL(req.url).origin).replace(/\/+$/, "");
}

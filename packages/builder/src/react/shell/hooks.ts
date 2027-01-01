"use client";
// Small data helpers shared by screens.

import * as React from "react";
import { slugify } from "@vamos-ui/react";
import type { SiteSettings } from "../../model/schemas";
import { useAdmin } from "./context";

export type SiteWithVersion = SiteSettings & { version: number };

/** Site settings when the user may read them (locales for slugs and menus); `null` otherwise. */
export function useSite(): { site: SiteWithVersion | null; loading: boolean; defaultLocale: string; locales: string[]; reload: () => void } {
  const { client, can, locale } = useAdmin();
  const [site, setSite] = React.useState<SiteWithVersion | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [n, setN] = React.useState(0);
  React.useEffect(() => {
    let live = true;
    if (!can("site.read")) {
      setLoading(false);
      return;
    }
    setLoading(true);
    client.site
      .get()
      .then((s) => live && setSite(s))
      .catch(() => live && setSite(null))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [client, can, n]);
  const fallback = locale.split("-")[0]!;
  return {
    site,
    loading,
    defaultLocale: site?.defaultLocale ?? fallback,
    locales: site?.locales ?? [fallback],
    reload: () => setN((x) => x + 1),
  };
}

/** "Services / Web Design" → "services/web-design" (each segment slugified for the locale). */
export function slugPath(input: string, locale?: string): string {
  return input
    .split("/")
    .map((seg) => slugify(seg, locale ? { locale } : {}))
    .filter(Boolean)
    .join("/");
}

/** Next free slug: "about" → "about-copy", "about-copy-2"… */
export function uniqueSlug(base: string, taken: Set<string>, suffix: string): string {
  const root = base ? `${base}-${suffix}` : suffix;
  if (!taken.has(root)) return root;
  for (let i = 2; ; i++) if (!taken.has(`${root}-${i}`)) return `${root}-${i}`;
}

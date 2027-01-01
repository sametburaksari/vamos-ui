// Site theme → the attributes the canvas `<html>` gets (the seven axes of packages/ui/src/styles).

import { accentForeground } from "@vamos-ui/react/blocks";
import type { SiteTheme } from "../../../model/schemas";

const BUILT_IN = new Set(["lime", "ocean", "ember", "rose", "graphite"]);

export interface HtmlThemeAttrs {
  /** `"dark"` or `""`. */
  className: string;
  attrs: Record<string, string | undefined>;
  /** Custom properties for a custom oklch accent. */
  style: Record<string, string>;
}

/**
 * `mode: system` follows `prefersDark` (the admin's own scheme). Defaults are left off the element
 * (`data-radius="default"`, `data-scene="none"`) exactly like the public site.
 */
export function htmlThemeAttrs(theme: Partial<SiteTheme> | undefined, prefersDark = false): HtmlThemeAttrs {
  const t = theme ?? {};
  const dark = t.mode === "dark" || ((t.mode ?? "system") === "system" && prefersDark);
  const accent = t.accent ?? "graphite";
  const custom = !BUILT_IN.has(accent);
  return {
    className: dark ? "dark" : "",
    attrs: {
      "data-material": t.material ?? "solid",
      "data-accent": custom ? "custom" : accent,
      "data-density": t.density ?? "comfortable",
      "data-font": t.font ?? "system",
      "data-radius": t.radius && t.radius !== "default" ? t.radius : undefined,
      "data-scene": t.scene && t.scene !== "none" ? t.scene : undefined,
    },
    style: custom
      ? {
          "--accent-base": accent,
          "--accent-fg": accentForeground(accent),
          "--accent-ink-light": `color-mix(in oklch, ${accent} 70%, black)`,
          "--accent-ink-dark": `color-mix(in oklch, ${accent} 72%, white)`,
        }
      : {},
  };
}

/** Applies `htmlThemeAttrs` to an element, removing axes that are now absent. */
export function applyHtmlTheme(el: HTMLElement, a: HtmlThemeAttrs): void {
  el.classList.toggle("dark", a.className === "dark");
  for (const [k, v] of Object.entries(a.attrs)) {
    if (v === undefined) el.removeAttribute(k);
    else el.setAttribute(k, v);
  }
  for (const p of ["--accent-base", "--accent-fg", "--accent-ink-light", "--accent-ink-dark"]) el.style.removeProperty(p);
  for (const [k, v] of Object.entries(a.style)) el.style.setProperty(k, v);
}

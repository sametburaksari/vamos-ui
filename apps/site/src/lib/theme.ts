// Theme axes on <html> (server-safe helpers). Names match @vamos-ui/react's styles.
import { sectionThemeAttributes } from "@vamos-ui/react/blocks";
import type { SiteSettings } from "@vamos-ui/builder";

/** Applies a stored light/dark/system choice before first paint (same rule as the kit's ModeToggle). */
export function modeScript(storageKey: string, fallback: "light" | "dark" | "system" = "system"): string {
  return `(function(){try{var m=localStorage.getItem(${JSON.stringify(storageKey)})||${JSON.stringify(fallback)};if(m==="system")m=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.classList.toggle("dark",m==="dark")}catch(e){}})()`;
}

/** Follows the visitor's system setting live (site theme mode "system"). */
export const systemModeScript = `(function(){try{var q=matchMedia("(prefers-color-scheme: dark)");var a=function(){document.documentElement.classList.toggle("dark",q.matches)};a();q.addEventListener("change",a)}catch(e){}})()`;

const BUILT_IN_ACCENTS = new Set(["lime", "ocean", "ember", "rose", "graphite"]);

/**
 * `<html>` attributes for the site theme (seven axes). A custom oklch accent becomes CSS
 * variables, text on the accent included (light or dark, whichever reads).
 */
export function siteHtmlAttributes(theme: SiteSettings["theme"] | undefined) {
  const t = theme ?? { mode: "system", material: "solid", accent: "graphite", density: "comfortable", font: "system", radius: "default", scene: "none" };
  const custom = !BUILT_IN_ACCENTS.has(t.accent);
  return {
    className: t.mode === "dark" ? "dark" : undefined,
    attrs: {
      "data-material": t.material,
      "data-accent": custom ? "custom" : t.accent,
      "data-density": t.density,
      "data-font": t.font,
      "data-radius": t.radius === "default" ? undefined : t.radius,
      "data-scene": t.scene === "none" ? undefined : t.scene,
    },
    style: custom ? sectionThemeAttributes({ accent: t.accent }).style : undefined,
    script: t.mode === "system" ? systemModeScript : null,
  };
}

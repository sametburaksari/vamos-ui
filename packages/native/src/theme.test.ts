import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alpha, contrast, mix, parseColor, toRgb } from "./color";
import { createTheme, type AccentName } from "./theme";
import { accents } from "./tokens";
// @ts-expect-error plain script without types
import { build } from "../scripts/tokens.mjs";

describe("colours", () => {
  it("converts oklch like a browser does", () => {
    expect(toRgb("oklch(0.62796 0.25768 29.234)")).toBe("#ff0000");
    expect(toRgb("oklch(0.51975 0.17686 142.495)")).toBe("#008000");
    expect(toRgb("oklch(100% 0 0)")).toBe("#ffffff");
    expect(toRgb("oklch(0.5 0 0 / 50%)")).toBe("rgba(99, 99, 99, 0.5)");
  });

  it("reads hex and rgb, and refuses the rest", () => {
    expect(toRgb("#abc")).toBe("#aabbcc");
    expect(toRgb("rgb(1 2 3 / 0.5)")).toBe("rgba(1, 2, 3, 0.5)");
    expect(parseColor("tomato")).toBeNull();
    expect(parseColor("oklch(x y z)")).toBeNull();
    expect(() => createTheme({ accent: "var(--brand)" })).toThrow(/not a colour/);
  });

  it("mixes and fades", () => {
    expect(mix("#123456", 1, "#ffffff")).toBe("#123456");
    expect(mix("#123456", 0, "#fedcba")).toBe("#fedcba");
    expect(alpha("#000000", 0.25)).toBe("rgba(0, 0, 0, 0.25)");
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
  });
});

describe("tokens", () => {
  it("match packages/ui/src/styles.css (run scripts/tokens.mjs after changing it)", () => {
    expect(readFileSync(new URL("./tokens.ts", import.meta.url), "utf8")).toBe(build());
  });
});

describe("createTheme", () => {
  const brand = ["#ffee00", "#0a2540", "oklch(0.51 0.175 28)", "oklch(0.7 0.2 150)", "#ffffff", "#000000"];
  const names = Object.keys(accents) as AccentName[];
  it.each([...names, ...brand].flatMap((a) => [[a, "light"] as const, [a, "dark"] as const]))("%s in %s mode is readable", (accent, mode) => {
    const t = createTheme({ accent, mode });
    expect(contrast(t.colors.accentFg, t.colors.accent), "text on the accent").toBeGreaterThanOrEqual(4.4);
    expect(contrast(t.colors.accentInk, t.colors.scene), "accent text on the page").toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.colors.fgMuted, t.colors.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it("maps density and corners", () => {
    expect(createTheme({ density: "compact" }).control.md).toBe(40);
    expect(createTheme({ radius: "none" }).radius).toEqual({ sm: 0, control: 0, card: 0 });
    expect(createTheme({ radius: "pill" }).radius.control).toBe(999);
    expect(createTheme({ radius: "pill" }).radius.card).toBe(20);
  });
});

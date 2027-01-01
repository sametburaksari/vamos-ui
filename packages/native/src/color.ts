// Colour maths for the theme: oklch → hex, alpha and mixes. React Native reads hex and rgba(),
// not oklch() or color-mix(). No dependencies.

type Rgba = [r: number, g: number, b: number, a: number];
type Oklab = [l: number, a: number, b: number];

const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n));
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

function oklabToRgb([L, a, b]: Oklab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toGamma(clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    toGamma(clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    toGamma(clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}

function rgbToOklab([r, g, b]: [number, number, number]): Oklab {
  const [R, G, B] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

const num = (s: string) => (s.endsWith("%") ? Number.parseFloat(s) / 100 : Number.parseFloat(s));

/** Reads `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()/rgba()` and `oklch()`; `null` for anything else. */
export function parseColor(value: string): Rgba | null {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v)?.[1];
  if (hex) {
    const full = hex.length <= 4 ? [...hex].map((c) => c + c).join("") : hex;
    const at = (i: number) => Number.parseInt(full.slice(i, i + 2), 16) / 255;
    return [at(0), at(2), at(4), full.length === 8 ? at(6) : 1];
  }
  const fn = /^(rgba?|oklch)\(([^)]+)\)$/.exec(v);
  if (!fn) return null;
  const p = fn[2]!.split(/[\s,/]+/).filter(Boolean);
  if (p.length < 3) return null;
  const alpha = p[3] === undefined ? 1 : num(p[3]);
  let out: Rgba;
  if (fn[1] === "oklch") {
    const chroma = p[1]!.endsWith("%") ? num(p[1]!) * 0.4 : Number.parseFloat(p[1]!);
    const h = (Number.parseFloat(p[2]!) * Math.PI) / 180;
    out = [...oklabToRgb([num(p[0]!), chroma * Math.cos(h), chroma * Math.sin(h)]), alpha];
  } else {
    const c = (s: string) => (s.endsWith("%") ? num(s) : Number.parseFloat(s) / 255);
    out = [c(p[0]!), c(p[1]!), c(p[2]!), alpha];
  }
  return out.some(Number.isNaN) ? null : (out.map((n) => clamp(n)) as Rgba);
}

function must(value: string): Rgba {
  const c = parseColor(value);
  if (!c) throw new Error(`@vamos-ui/native: "${value}" is not a colour the theme can read (use hex, rgb() or oklch()).`);
  return c;
}

function format([r, g, b, a]: Rgba): string {
  const [R, G, B] = [r, g, b].map((n) => Math.round(n * 255)) as [number, number, number];
  if (a < 1) return `rgba(${R}, ${G}, ${B}, ${Math.round(a * 1000) / 1000})`;
  return `#${[R, G, B].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** Any readable colour as `#rrggbb`, or `rgba()` when it is translucent. */
export const toRgb = (value: string): string => format(must(value));

/** The colour at `amount` of its opacity (CSS: `color-mix(in oklch, value amount, transparent)`). */
export function alpha(value: string, amount: number): string {
  const [r, g, b, a] = must(value);
  return format([r, g, b, a * clamp(amount)]);
}

/** `amount` of `value` and the rest of `other`, mixed in OKLab. */
export function mix(value: string, amount: number, other: string): string {
  const [x, y] = [must(value), must(other)];
  const [p, q] = [rgbToOklab([x[0], x[1], x[2]]), rgbToOklab([y[0], y[1], y[2]])];
  const t = clamp(amount);
  const lab = p.map((n, i) => n * t + q[i]! * (1 - t)) as Oklab;
  return format([...oklabToRgb(lab), x[3] * t + y[3] * (1 - t)]);
}

/** WCAG contrast ratio of two opaque colours (1–21). */
export function contrast(a: string, b: string): number {
  const lum = (v: string) => {
    const [r, g, bl] = must(v);
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(bl);
  };
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

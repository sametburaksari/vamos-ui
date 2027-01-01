// The theme: the web kit's axes (mode, accent, density, radius) as plain numbers and colours.
import { alpha, contrast, mix, toRgb } from "./color";
import { accents, palettes } from "./tokens";

export type AccentName = keyof typeof accents;
export type Mode = "light" | "dark";
export type Density = "compact" | "comfortable" | "spacious";
export type Radius = "none" | "sharp" | "default" | "round" | "pill";
export type Tone = "neutral" | "accent" | "success" | "warning" | "danger" | "info";

/** Font family names as loaded by the app (`expo-font`). Leave a weight out to use `regular`. */
export interface ThemeFonts {
  regular?: string;
  medium?: string;
  semibold?: string;
  bold?: string;
}

export interface ThemeOptions {
  mode?: Mode;
  /** A built-in accent, or your brand colour (hex, rgb() or oklch()). Default `"lime"`, like the web kit. */
  accent?: AccentName | (string & {});
  density?: Density;
  radius?: Radius;
  fonts?: ThemeFonts;
}

export interface ToneColors {
  /** The hue itself: dots, icons. */
  base: string;
  /** Text on `soft` or on a surface. */
  ink: string;
  /** Tinted background. */
  soft: string;
  /** Hairline around a tinted box. */
  border: string;
}

export interface Theme {
  mode: Mode;
  colors: { [K in keyof (typeof palettes)["light"]]: string } & { accent: string; accentFg: string; accentInk: string; accentSoft: string };
  tones: Record<Tone, ToneColors>;
  /** Corner radii: `control` for buttons and fields, `card`, `sm` for small boxes. */
  radius: { sm: number; control: number; card: number };
  /** Control heights. `md` is at least 40, and every control keeps a 44-point touch area. */
  control: { xs: number; sm: number; md: number; lg: number; xl: number };
  /** Space between and inside blocks. */
  gap: number;
  fonts: ThemeFonts;
}

const isBuiltIn = (a: string): a is AccentName => Object.hasOwn(accents, a);

const DENSITY = {
  compact: { radius: 10, control: 40, gap: 12 },
  comfortable: { radius: 14, control: 44, gap: 16 },
  spacious: { radius: 16, control: 48, gap: 20 },
} as const;
const RADIUS = { none: 0, sharp: 0.4, default: 1, round: 1.4, pill: 1 } as const;

function accentColors(accent: string, mode: Mode) {
  if (isBuiltIn(accent)) return accents[accent][mode];
  const base = toRgb(accent);
  const dark = "#12150f";
  // The web kit picks by lightness; here the text colour with the better contrast wins.
  const fg = contrast("#ffffff", base) >= 4.5 || contrast("#ffffff", base) >= contrast(dark, base) ? "#ffffff" : dark;
  // Accent-coloured text: darken or lighten the brand colour until it reads on the page.
  const scene = palettes[mode].scene;
  let ink: string = base;
  for (let keep = 1; keep > 0 && contrast(ink, scene) < 4.5; keep -= 0.1) ink = mix(base, keep, mode === "light" ? "#000000" : "#ffffff");
  return { base, fg, ink };
}

/** Builds a theme object. `VamosProvider` calls it for you; use it directly for a one-off theme. */
export function createTheme({ mode = "light", accent = "lime", density = "comfortable", radius = "default", fonts = {} }: ThemeOptions = {}): Theme {
  const p = palettes[mode];
  const a = accentColors(accent, mode);
  const d = DENSITY[density];
  const r = d.radius * RADIUS[radius];
  const tone = (base: string, ink: string): ToneColors => ({ base, ink, soft: alpha(base, 0.13), border: alpha(base, 0.26) });
  return {
    mode,
    colors: { ...p, accent: a.base, accentFg: a.fg, accentInk: a.ink, accentSoft: alpha(a.base, mode === "light" ? 0.22 : 0.16) },
    tones: {
      neutral: { base: p.fgMuted, ink: p.fgMuted, soft: p.selected, border: p.fieldBorder },
      accent: { ...tone(a.base, a.ink), soft: alpha(a.base, mode === "light" ? 0.22 : 0.16) },
      success: tone(p.success, p.successInk),
      warning: tone(p.warning, p.warningInk),
      danger: tone(p.danger, p.dangerInk),
      info: tone(p.info, p.infoInk),
    },
    radius: { sm: Math.max(0, r - 4), control: radius === "pill" ? 999 : r, card: radius === "none" ? 0 : r + 6 },
    control: { xs: d.control - 14, sm: d.control - 8, md: d.control, lg: d.control + 6, xl: d.control + 12 },
    gap: d.gap,
    fonts,
  };
}

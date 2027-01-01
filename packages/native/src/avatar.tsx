"use client";
import * as React from "react";
import { Image, View, type ViewProps } from "react-native";
import { mix } from "./color";
import { useKit } from "./provider";
import { asText, fontStyle } from "./text";

const SIZES = { xs: 20, sm: 24, md: 32, lg: 40, xl: 56 } as const;

export interface AvatarProps extends Omit<ViewProps, "children"> {
  /** Photo address. Missing or broken: initials. */
  src?: string | null;
  /** Person or organisation: initials, colour and the accessible name. */
  name: string;
  /** 20 / 24 / 32 / 40 / 56 points. Default `"md"`. */
  size?: keyof typeof SIZES;
  /** `"square"` for organisation logos. */
  shape?: "circle" | "square";
  /** Instead of the initials. */
  fallback?: React.ReactNode;
  /** One neutral colour instead of one per name. */
  neutral?: boolean;
}

/** First letters of the first and last word, upper-cased for the language ("ilker şahin" → "İŞ" in Turkish). */
export function initials(name: string, locale: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = (w: string | undefined) => (w ? [...w][0]! : "");
  return (first(words[0]) + (words.length > 1 ? first(words[words.length - 1]) : "")).toLocaleUpperCase(locale);
}

/** Same hash as the web kit, so a person keeps their colour. */
function hue(seed: string): 1 | 2 | 3 | 4 | 5 | 6 {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return (((h >>> 0) % 6) + 1) as 1 | 2 | 3 | 4 | 5 | 6;
}

/** A person or organisation: photo, or initials on a colour picked from the name. */
export function Avatar({ src, name, size = "md", shape = "circle", fallback, neutral, style, ...props }: AvatarProps) {
  const { theme, locale } = useKit();
  const [broken, setBroken] = React.useState<string | null>(null);
  const px = SIZES[size];
  const ink = neutral ? theme.colors.fgMuted : theme.colors[`cat${hue(name)}Ink`];
  return (
    <View role="img" aria-label={name} {...props} style={[{ width: px, height: px, borderRadius: shape === "circle" ? px / 2 : Math.min(theme.radius.sm, px / 4), overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: neutral ? theme.colors.selected : mix(ink, 0.18, theme.colors.surface) }, style]}>
      {src && broken !== src ? <Image source={{ uri: src }} onError={() => setBroken(src)} style={{ width: px, height: px }} /> : asText(fallback ?? initials(name, locale), { "aria-hidden": true, allowFontScaling: false, style: [fontStyle(theme, "semibold"), { color: ink, fontSize: Math.round(px * 0.38), lineHeight: Math.round(px * 0.5) }] })}
    </View>
  );
}

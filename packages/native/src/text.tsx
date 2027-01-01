"use client";
import * as React from "react";
import { Text as RNText, type TextProps as RNTextProps, type TextStyle } from "react-native";
import { useTheme } from "./provider";
import type { Theme } from "./theme";

const VARIANTS = {
  title: { fontSize: 28, lineHeight: 34, weight: "bold", letterSpacing: -0.5 },
  heading: { fontSize: 20, lineHeight: 26, weight: "semibold", letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 24, weight: "regular", letterSpacing: 0 },
  label: { fontSize: 15, lineHeight: 20, weight: "medium", letterSpacing: 0 },
  small: { fontSize: 14, lineHeight: 20, weight: "regular", letterSpacing: 0 },
  caption: { fontSize: 12, lineHeight: 16, weight: "medium", letterSpacing: 0 },
} as const;

export type Weight = "regular" | "medium" | "semibold" | "bold";
const NUMERIC = { regular: "400", medium: "500", semibold: "600", bold: "700" } as const;

/** Weight as a style: the loaded family for it, or the system font with a numeric weight. */
export function fontStyle(theme: Theme, weight: Weight): TextStyle {
  const family = theme.fonts[weight] ?? theme.fonts.regular;
  // A family loaded for this weight already is that weight; asking again would fake-bold it on Android.
  return family ? { fontFamily: family, ...(theme.fonts[weight] ? {} : { fontWeight: NUMERIC[weight] }) } : { fontWeight: NUMERIC[weight] };
}

export interface TextProps extends RNTextProps {
  /** Size and weight. `title` and `heading` are announced as headings. Default `"body"`. */
  variant?: keyof typeof VARIANTS;
  /** Default `"default"`. */
  tone?: "default" | "muted" | "subtle" | "accent" | "success" | "warning" | "danger" | "info";
  weight?: Weight;
  ref?: React.Ref<React.ComponentRef<typeof RNText>>;
}

/** Text in the theme's font and colours. Follows the phone's text size setting. */
export function Text({ variant = "body", tone = "default", weight, style, ...props }: TextProps) {
  const theme = useTheme();
  const { weight: own, ...size } = VARIANTS[variant];
  const color = tone === "default" ? theme.colors.fg : tone === "muted" ? theme.colors.fgMuted : tone === "subtle" ? theme.colors.fgSubtle : theme.tones[tone].ink;
  return <RNText role={variant === "title" || variant === "heading" ? "heading" : undefined} {...props} style={[size, fontStyle(theme, weight ?? own), { color }, style]} />;
}

/** Strings and numbers become text in `style`; anything else is left alone. */
export function asText(node: React.ReactNode, props: TextProps): React.ReactNode {
  if (node === null || node === undefined || typeof node === "boolean") return null;
  const parts = React.Children.toArray(node);
  return parts.every((p) => typeof p === "string" || typeof p === "number") ? <Text {...props}>{parts}</Text> : node;
}

/** The plain text of a node when it has any (accessible names). */
export function plainText(node: React.ReactNode): string | undefined {
  const parts = React.Children.toArray(node);
  return parts.length && parts.every((p) => typeof p === "string" || typeof p === "number") ? parts.join("") : undefined;
}

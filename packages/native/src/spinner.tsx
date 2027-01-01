"use client";
import { ActivityIndicator, type ActivityIndicatorProps } from "react-native";
import { useKit } from "./provider";

const SIZES = { xs: 14, sm: 16, md: 20, lg: 28 } as const;

export interface SpinnerProps extends Omit<ActivityIndicatorProps, "size"> {
  size?: keyof typeof SIZES | number;
  /** Ignored when `color` is set. Default `"accent"`. */
  tone?: "accent" | "muted";
  /** Announced text. Default "Loading…"; pass `""` when the surrounding control says it. */
  label?: string;
}

/** The platform's own spinner in the theme's colour. */
export function Spinner({ size = "md", tone = "accent", color, label, style, ...props }: SpinnerProps) {
  const { theme, messages } = useKit();
  const px = typeof size === "number" ? size : SIZES[size];
  const name = label ?? messages.loading;
  return <ActivityIndicator {...props} size={px} color={color ?? (tone === "muted" ? theme.colors.fgMuted : theme.colors.accentInk)} style={[{ width: px, height: px }, style]} {...(name ? { role: "progressbar", "aria-label": name } : { "aria-hidden": true })} />;
}

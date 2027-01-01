"use client";
import * as React from "react";
import { Pressable, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { useTheme } from "./provider";
import { Spinner } from "./spinner";
import { asText, fontStyle, plainText } from "./text";
import { alpha } from "./color";
import type { Theme } from "./theme";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "soft" | "solid" | "danger" | "danger-ghost" | "link";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "xl";

/** An icon, or a function that gets the button's text colour and icon size. */
export type IconSlot = React.ReactNode | ((icon: { color: string; size: number }) => React.ReactNode);

const TEXT = { xs: 12, sm: 13, md: 15, lg: 16, xl: 17 } as const;
const PAD = { xs: 10, sm: 12, md: 16, lg: 20, xl: 26 } as const;
const ICON = { xs: 14, sm: 16, md: 18, lg: 20, xl: 20 } as const;

function look(t: Theme, v: ButtonVariant): { bg: string; pressed: string; fg: string; border?: string } {
  const c = t.colors;
  switch (v) {
    case "primary":
      return { bg: c.accent, pressed: c.accent, fg: c.accentFg };
    case "ghost":
      return { bg: "transparent", pressed: c.selected, fg: c.fg };
    case "soft":
      return { bg: c.accentSoft, pressed: c.accentSoft, fg: c.accentInk };
    case "solid":
      return { bg: c.fg, pressed: c.fg, fg: c.scene };
    case "danger":
      return { bg: c.dangerSolid, pressed: c.dangerSolid, fg: "#ffffff" };
    case "danger-ghost":
      return { bg: "transparent", pressed: alpha(c.danger, 0.1), fg: c.dangerInk };
    case "link":
      return { bg: "transparent", pressed: "transparent", fg: c.accentInk };
    default:
      return { bg: c.field, pressed: c.surface2, fg: c.fg, border: c.fieldBorder };
  }
}

const slot = (icon: IconSlot | undefined, color: string, size: number) => (typeof icon === "function" ? icon({ color, size }) : icon);
/** Grows the touch area of a small control to 44 points. */
const touchArea = (height: number) => Math.max(0, Math.ceil((44 - height) / 2));

export interface ButtonProps extends Omit<PressableProps, "children" | "style"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Full width. */
  block?: boolean;
  pill?: boolean;
  /** Spinner, `aria-busy`, and presses are ignored. */
  loading?: boolean;
  /** Text shown while loading, e.g. "Saving…". Replaces the label. */
  loadingText?: string;
  /** Icon before the label. */
  leading?: IconSlot;
  /** Icon after the label. */
  trailing?: IconSlot;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  ref?: React.Ref<React.ComponentRef<typeof View>>;
}

/**
 * Starts an action. One `primary` per screen; the rest `secondary` or `ghost`.
 *
 * ```tsx
 * <Button variant="primary" loading={saving} loadingText="Saving…" onPress={save}>Save</Button>
 * <Button leading={({ color, size }) => <Plus color={color} size={size} />}>Add item</Button>
 * ```
 */
export function Button({ variant = "secondary", size = "md", block, pill, loading, loadingText, leading, trailing, disabled, children, style, ...props }: ButtonProps) {
  const theme = useTheme();
  const l = look(theme, variant);
  const height = theme.control[size];
  const link = variant === "link";
  const off = Boolean(disabled || loading);
  const label = loading && loadingText ? loadingText : children;
  return (
    <Pressable
      role={link ? "link" : "button"}
      aria-label={plainText(label)}
      hitSlop={touchArea(link ? 20 : height)}
      {...props}
      disabled={off}
      aria-disabled={off}
      aria-busy={loading || undefined}
      style={({ pressed }) => [
        { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, alignSelf: block ? "stretch" : "flex-start", backgroundColor: pressed ? l.pressed : l.bg, borderRadius: pill ? 999 : size === "xs" || size === "sm" ? Math.min(theme.radius.control, Math.max(theme.radius.sm, theme.radius.control - 4)) : theme.radius.control },
        link ? null : { minHeight: height, paddingHorizontal: PAD[size], paddingVertical: 4 },
        l.border ? { borderWidth: 1, borderColor: l.border } : null,
        { opacity: off ? 0.45 : pressed && !l.border ? 0.85 : 1 },
        style,
      ]}
    >
      {loading ? <Spinner size={ICON[size]} color={l.fg} label="" /> : slot(leading, l.fg, ICON[size])}
      {asText(label, { style: [fontStyle(theme, variant === "primary" ? "semibold" : "medium"), { color: l.fg, fontSize: TEXT[size], lineHeight: Math.round(TEXT[size] * 1.35), flexShrink: 1, textAlign: "center", textDecorationLine: link ? "underline" : "none" }] })}
      {loading ? null : slot(trailing, l.fg, ICON[size])}
    </Pressable>
  );
}

export interface IconButtonProps extends Omit<ButtonProps, "children" | "leading" | "trailing" | "loadingText" | "block"> {
  /** Accessible name; required because there is no visible text. */
  label: string;
  /** The icon. */
  children: IconSlot;
}

/**
 * Icon-only button.
 *
 * ```tsx
 * <IconButton label="Delete post" variant="danger-ghost">{({ color, size }) => <Trash color={color} size={size} />}</IconButton>
 * ```
 */
export function IconButton({ label, size = "md", variant = "ghost", loading, pill, disabled, children, style, ...props }: IconButtonProps) {
  const theme = useTheme();
  const l = look(theme, variant);
  const px = theme.control[size];
  const off = Boolean(disabled || loading);
  return (
    <Pressable
      role="button"
      hitSlop={touchArea(px)}
      {...props}
      aria-label={label}
      disabled={off}
      aria-disabled={off}
      aria-busy={loading || undefined}
      style={({ pressed }) => [
        { width: px, height: px, alignItems: "center", justifyContent: "center", borderRadius: pill ? 999 : theme.radius.control, backgroundColor: pressed ? l.pressed : l.bg, opacity: off ? 0.45 : pressed && !l.border ? 0.85 : 1 },
        l.border ? { borderWidth: 1, borderColor: l.border } : null,
        style,
      ]}
    >
      {loading ? <Spinner size={ICON[size]} color={l.fg} label="" /> : slot(children, l.fg, ICON[size])}
    </Pressable>
  );
}

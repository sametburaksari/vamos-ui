"use client";
import * as React from "react";
import { Pressable, View, type ViewProps } from "react-native";
import { alpha, mix } from "./color";
import { useKit } from "./provider";
import { asText, fontStyle, plainText } from "./text";
import { Cross } from "./glyphs";
import type { Tone } from "./theme";

const SIZES = { sm: { height: 20, pad: 8, font: 11 }, md: { height: 24, pad: 10, font: 12 }, lg: { height: 28, pad: 12, font: 13 } } as const;

export interface BadgeProps extends ViewProps {
  tone?: Tone | "outline";
  size?: keyof typeof SIZES;
  shape?: "pill" | "square";
  /** Small status dot before the label. */
  dot?: boolean;
  /** A colour the user picked (hex, rgb() or oklch()). Overrides `tone`. */
  color?: string;
  /** A number instead of children, capped at `max`. */
  count?: number;
  /** Cap for `count`: 120 → "99+". Default 99. */
  max?: number;
  /** Adds a × button. */
  onRemove?: () => void;
  /** Accessible name of the × button. Default "Remove {label}". */
  removeLabel?: string;
  disabled?: boolean;
}

/**
 * Status, count and label pill.
 *
 * ```tsx
 * <Badge tone="success" dot>Delivered</Badge>
 * <Badge count={128} tone="accent" />            // "99+"
 * ```
 *
 * It sits at the start of its parent. In a centred row add `style={{ alignSelf: "center" }}`.
 */
export function Badge({ tone = "neutral", size = "sm", shape = "pill", dot, color, count, max = 99, onRemove, removeLabel, disabled, children, style, ...props }: BadgeProps) {
  const { theme, locale, messages } = useKit();
  const s = SIZES[size];
  const t = theme.tones[tone === "outline" ? "neutral" : tone];
  const ink = color ? mix(color, theme.mode === "light" ? 0.65 : 1, theme.colors.fg) : t.ink;
  const label = count === undefined ? children : count > max ? `${new Intl.NumberFormat(locale).format(max)}+` : new Intl.NumberFormat(locale).format(count);
  return (
    <View
      {...props}
      style={[
        { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, minHeight: s.height, paddingHorizontal: s.pad, paddingVertical: 2, borderRadius: shape === "pill" ? 999 : theme.radius.sm, opacity: disabled ? 0.5 : 1 },
        tone === "outline" && !color ? { borderWidth: 1, borderColor: theme.colors.fieldBorder } : { backgroundColor: color ? alpha(color, 0.13) : t.soft },
        style,
      ]}
    >
      {dot ? <View aria-hidden style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: color ?? t.base }} /> : null}
      {asText(label, { style: [fontStyle(theme, "medium"), { color: ink, fontSize: s.font, lineHeight: s.font + 4, fontVariant: count === undefined ? undefined : ["tabular-nums"] }] })}
      {onRemove ? (
        <Pressable role="button" aria-label={removeLabel ?? messages.remove.replace("{label}", plainText(label) ?? "").trim()} onPress={onRemove} disabled={disabled} hitSlop={12}>
          <Cross color={ink} size={s.font} />
        </Pressable>
      ) : null}
    </View>
  );
}

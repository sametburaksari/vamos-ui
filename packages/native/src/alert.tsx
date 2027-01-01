"use client";
import * as React from "react";
import { Pressable, View, type ViewProps } from "react-native";
import { Cross, Disc } from "./glyphs";
import { useKit } from "./provider";
import { asText } from "./text";
import type { Tone } from "./theme";

export type AlertTone = Tone;

const MARK = { neutral: "i", info: "i", accent: "i", success: "check", warning: "!", danger: "!" } as const;

export interface AlertProps extends ViewProps {
  tone?: AlertTone;
  /** `"banner"`: full width without corners, under the header. */
  variant?: "soft" | "outline" | "banner";
  title?: React.ReactNode;
  /** Your own icon, or `false` for none. Each tone has a default. */
  icon?: React.ReactNode | false;
  /** Buttons below the text. */
  actions?: React.ReactNode;
  /** Adds a close button. */
  onDismiss?: () => void;
  /** Accessible name of the close button. Default "Dismiss". */
  dismissLabel?: string;
  /** For messages that appear while the screen is open: `"assertive"` interrupts, `"polite"` waits. */
  live?: "polite" | "assertive";
}

/**
 * A message that stays on the screen.
 *
 * ```tsx
 * <Alert tone="warning" title="Delivery is delayed">Your order arrives tomorrow.</Alert>
 * ```
 */
export function Alert({ tone = "neutral", variant = "soft", title, icon, actions, onDismiss, dismissLabel, live, children, style, ...props }: AlertProps) {
  const { theme, messages } = useKit();
  const t = theme.tones[tone];
  const banner = variant === "banner";
  return (
    <View
      role={live === "assertive" ? "alert" : live === "polite" ? "status" : undefined}
      aria-live={live}
      {...props}
      style={[
        { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: theme.gap, paddingVertical: Math.round(theme.gap * 0.8), backgroundColor: variant === "outline" ? "transparent" : t.soft },
        banner ? { borderBottomWidth: 1, borderBottomColor: t.border } : { borderWidth: 1, borderColor: t.border, borderRadius: Math.min(theme.radius.card, 20) },
        style,
      ]}
    >
      {icon === false ? null : <View style={{ paddingTop: 1 }}>{icon ?? <Disc color={t.ink} ink={theme.colors.surface} size={18} mark={MARK[tone]} />}</View>}
      <View style={{ flex: 1, gap: 3 }}>
        {asText(title, { variant: "small", weight: "semibold" })}
        {asText(children, { variant: "small" })}
        {actions ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 }}>{actions}</View> : null}
      </View>
      {onDismiss ? (
        <Pressable role="button" aria-label={dismissLabel ?? messages.dismiss} onPress={onDismiss} hitSlop={14} style={{ paddingTop: 3 }}>
          <Cross color={theme.colors.fgMuted} size={14} />
        </Pressable>
      ) : null}
    </View>
  );
}

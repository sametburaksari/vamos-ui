"use client";
import * as React from "react";
import { Platform, Pressable, View, type PressableProps, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { useTheme } from "./provider";
import { Skeleton } from "./skeleton";
import { asText } from "./text";
import type { Theme } from "./theme";

export type CardVariant = "surface" | "outline" | "ghost" | "inset";

const skin = (t: Theme, variant: CardVariant): ViewStyle => ({
  borderRadius: variant === "inset" ? t.radius.control === 999 ? t.radius.card : t.radius.control : t.radius.card,
  backgroundColor: variant === "surface" ? t.colors.surface : variant === "inset" ? t.colors.surface2 : "transparent",
  borderWidth: variant === "ghost" ? 0 : 1,
  borderColor: variant === "outline" ? t.colors.line : t.colors.surfaceBorder,
});

export interface CardProps extends Omit<PressableProps, "children" | "style"> {
  variant?: CardVariant;
  /** `"none"` (default): the parts bring their own padding. */
  padding?: "none" | "sm" | "md";
  /** Accent border. Announced as selected when the card can be pressed. */
  selected?: boolean;
  /** Sets `aria-busy`; render `<CardBody loading />` for placeholder lines. */
  loading?: boolean;
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  ref?: React.Ref<React.ComponentRef<typeof View>>;
}

/**
 * The main content surface. With `onPress` the whole card is one button.
 *
 * ```tsx
 * <Card>
 *   <CardHeader title="Open orders" description="Waiting to be packed" action={<Badge count={4} tone="accent" />} />
 *   <CardBody>…</CardBody>
 * </Card>
 * ```
 */
export function Card({ variant = "surface", padding = "none", selected, loading, onPress, onLongPress, children, style, ref, ...props }: CardProps) {
  const theme = useTheme();
  const base: StyleProp<ViewStyle> = [skin(theme, variant), { padding: padding === "none" ? 0 : padding === "sm" ? Math.round(theme.gap * 0.7) : theme.gap }, selected ? { borderWidth: 1, borderColor: theme.colors.accentInk } : null];
  if (!onPress && !onLongPress)
    return (
      <View {...(props as ViewProps)} ref={ref} aria-busy={loading || undefined} style={[base, style]}>
        {children}
      </View>
    );
  return (
    <Pressable role="button" {...props} ref={ref} onPress={onPress} onLongPress={onLongPress} aria-busy={loading || undefined} {...(Platform.OS === "web" ? { "aria-pressed": selected } : { "aria-selected": selected })} style={({ pressed }) => [base, pressed ? { opacity: 0.85 } : null, style]}>
      {children}
    </Pressable>
  );
}

export interface CardHeaderProps extends ViewProps {
  eyebrow?: React.ReactNode;
  title?: React.ReactNode;
  description?: React.ReactNode;
  /** At the end of the row: a button or badge. */
  action?: React.ReactNode;
}

export function CardHeader({ eyebrow, title, description, action, children, style, ...props }: CardHeaderProps) {
  const { gap } = useTheme();
  return (
    <View {...props} style={[{ flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: gap, paddingTop: gap, paddingBottom: Math.round(gap / 2) }, style]}>
      <View style={{ flex: 1, gap: 2 }}>
        {asText(eyebrow, { variant: "caption", tone: "muted" })}
        {asText(title, { variant: "label", weight: "semibold", role: "heading", style: { fontSize: 17, lineHeight: 23 } })}
        {asText(description, { variant: "small", tone: "muted" })}
        {children}
      </View>
      {action}
    </View>
  );
}

export interface CardBodyProps extends ViewProps {
  /** Placeholder lines instead of the children. */
  loading?: boolean;
  /** Default 3. */
  loadingLines?: number;
}

export function CardBody({ loading, loadingLines = 3, children, style, ...props }: CardBodyProps) {
  const { gap } = useTheme();
  return (
    <View {...props} style={[{ paddingHorizontal: gap, paddingTop: Math.round(gap / 2), paddingBottom: gap, gap: Math.round(gap * 0.75) }, style]}>
      {loading ? Array.from({ length: loadingLines }, (_, i) => <Skeleton key={i} height={14} width={i === loadingLines - 1 && i > 0 ? "60%" : "100%"} />) : asText(children, { variant: "small" })}
    </View>
  );
}

export function CardFooter({ style, ...props }: ViewProps) {
  const { gap, colors } = useTheme();
  return <View {...props} style={[{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, paddingHorizontal: gap, paddingVertical: Math.round(gap * 0.75), borderTopWidth: 1, borderTopColor: colors.line }, style]} />;
}

"use client";
import * as React from "react";
import { Pressable, View, type PressableProps, type StyleProp, type ViewProps, type ViewStyle } from "react-native";
import { useTheme } from "./provider";
import { Separator } from "./separator";
import { asText } from "./text";

/** Rows on one surface with hairlines between them. */
export function ItemList({ children, style, ...props }: ViewProps) {
  const { colors, radius } = useTheme();
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View role="list" {...props} style={[{ borderRadius: radius.card, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface, overflow: "hidden" }, style]}>
      {rows.map((row, i) => (
        <View role="listitem" key={React.isValidElement(row) ? row.key : i}>
          {i > 0 ? <Separator aria-hidden role="presentation" /> : null}
          {row}
        </View>
      ))}
    </View>
  );
}

export interface ItemProps extends Omit<PressableProps, "children" | "style"> {
  title: React.ReactNode;
  description?: React.ReactNode;
  /** Before the text: an avatar, icon or thumbnail. */
  leading?: React.ReactNode;
  /** After the text: a price, badge, switch or button. */
  trailing?: React.ReactNode;
  size?: "sm" | "md" | "lg";
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * The generic list row. With `onPress` the whole row is one button.
 *
 * ```tsx
 * <ItemList>
 *   <Item leading={<Avatar name="Deniz Ak" />} title="Deniz Ak" description="2 items" trailing={<Badge tone="success">Paid</Badge>} onPress={open} />
 * </ItemList>
 * ```
 */
export function Item({ title, description, leading, trailing, size = "md", onPress, disabled, children, style, ...props }: ItemProps) {
  const theme = useTheme();
  const base: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 12, minHeight: theme.control.md + (size === "sm" ? 0 : size === "lg" ? 24 : 12), paddingHorizontal: theme.gap, paddingVertical: 8, opacity: disabled ? 0.5 : 1 };
  const inner = (
    <>
      {leading}
      <View style={{ flex: 1, gap: 1 }}>
        {asText(title, { variant: "label" })}
        {asText(description, { variant: "small", tone: "muted" })}
        {children}
      </View>
      {trailing ? <View style={{ justifyContent: "center" }}>{asText(trailing, { variant: "small", tone: "muted" })}</View> : null}
    </>
  );
  if (!onPress) return <View {...(props as ViewProps)} style={[base, style]}>{inner}</View>;
  return (
    <Pressable role="button" {...props} onPress={onPress} disabled={disabled} style={({ pressed }) => [base, pressed ? { backgroundColor: theme.colors.hover } : null, style]}>
      {inner}
    </Pressable>
  );
}

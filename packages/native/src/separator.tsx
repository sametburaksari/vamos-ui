"use client";
import * as React from "react";
import { View, type ViewProps } from "react-native";
import { useTheme } from "./provider";
import { asText } from "./text";

export interface SeparatorProps extends ViewProps {
  orientation?: "horizontal" | "vertical";
  tone?: "line" | "strong";
  /** Text in the middle of a horizontal line ("or"). */
  label?: React.ReactNode;
}

/** A hairline between groups. */
export function Separator({ orientation = "horizontal", tone = "line", label, style, ...props }: SeparatorProps) {
  const { colors } = useTheme();
  const backgroundColor = tone === "strong" ? colors.fieldBorder : colors.line;
  if (label === undefined) return <View {...props} role={props.role ?? "separator"} style={[orientation === "vertical" ? { width: 1, alignSelf: "stretch" } : { height: 1, alignSelf: "stretch" }, { backgroundColor }, style]} />;
  const line = <View style={{ flex: 1, height: 1, backgroundColor }} />;
  return (
    <View {...props} style={[{ flexDirection: "row", alignItems: "center", gap: 12, alignSelf: "stretch" }, style]}>
      {line}
      {asText(label, { variant: "caption", tone: "muted" })}
      {line}
    </View>
  );
}

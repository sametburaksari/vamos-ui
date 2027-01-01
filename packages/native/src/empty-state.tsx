"use client";
import * as React from "react";
import { View, type ViewProps } from "react-native";
import { Button } from "./button";
import { Disc } from "./glyphs";
import { useKit } from "./provider";
import { asText } from "./text";

export type EmptyStateKind = "first-use" | "no-results" | "error" | "forbidden" | "done";

const TITLE = { "first-use": "emptyFirstUse", "no-results": "emptyNoResults", error: "emptyError", forbidden: "emptyForbidden", done: "emptyDone" } as const;
const LOOK = { "first-use": ["accent", "i"], "no-results": ["neutral", "i"], error: ["danger", "!"], forbidden: ["neutral", "!"], done: ["success", "check"] } as const;

export interface EmptyStateProps extends Omit<ViewProps, "children"> {
  /** Picks the icon and a default title. Default `"first-use"`. */
  kind?: EmptyStateKind;
  /** Your own icon, or `false` for none. */
  icon?: React.ReactNode | false;
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Shows a "Try again" button. */
  onRetry?: () => void;
  /** Dashed border around it. */
  framed?: boolean;
}

/** What a list or screen shows when there is nothing in it. */
export function EmptyState({ kind = "first-use", icon, title, description, actions, onRetry, framed, style, ...props }: EmptyStateProps) {
  const { theme, messages } = useKit();
  const [tone, mark] = LOOK[kind];
  const t = theme.tones[tone];
  return (
    <View {...props} style={[{ alignItems: "center", gap: 10, paddingHorizontal: 24, paddingVertical: 40 }, framed ? { borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.fieldBorder, borderRadius: theme.radius.card } : null, style]}>
      {icon === false ? null : <View style={{ width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", backgroundColor: t.soft }}>{icon ?? <Disc color={t.ink} ink={theme.colors.surface} size={22} mark={mark} />}</View>}
      {asText(title ?? messages[TITLE[kind]], { variant: "heading", style: { textAlign: "center", fontSize: 18, lineHeight: 24 } })}
      {asText(description, { variant: "small", tone: "muted", style: { textAlign: "center", maxWidth: 320 } })}
      {actions || onRetry ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 6 }}>
          {onRetry ? <Button onPress={onRetry}>{messages.retry}</Button> : null}
          {actions}
        </View>
      ) : null}
    </View>
  );
}

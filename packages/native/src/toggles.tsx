"use client";
import * as React from "react";
import { Platform, Pressable, Switch as RNSwitch, View, type StyleProp, type ViewStyle } from "react-native";
import { useField } from "./field";
import { Check, Dash } from "./glyphs";
import { useTheme } from "./provider";
import { Spinner } from "./spinner";
import { asText, plainText } from "./text";

function useControlled<T>(value: T | undefined, initial: T, onChange?: (v: T) => void): [T, (v: T) => void] {
  const [own, setOwn] = React.useState(initial);
  return [
    value ?? own,
    (next) => {
      if (value === undefined) setOwn(next);
      onChange?.(next);
    },
  ];
}

interface ToggleText {
  /** Text beside the control; pressing it toggles too. */
  label?: React.ReactNode;
  /** Second line under the label. */
  description?: React.ReactNode;
  /** Accessible name when there is no visible `label`. */
  "aria-label"?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

function Lines({ label, description }: Pick<ToggleText, "label" | "description">) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      {asText(label, { variant: "label" })}
      {asText(description, { variant: "small", tone: "muted" })}
    </View>
  );
}

export interface SwitchProps extends ToggleText {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** `"start"`: label first, switch at the far end (settings rows). Default `"end"`. */
  labelPosition?: "start" | "end";
  /** A save is in flight: spinner, and changes are locked. */
  loading?: boolean;
}

/**
 * Instant on/off setting, with the platform's own switch.
 *
 * ```tsx
 * <Switch label="Order updates" description="When a parcel is on its way" labelPosition="start" checked={on} onCheckedChange={setOn} />
 * ```
 */
export function Switch({ checked, defaultChecked = false, onCheckedChange, label, description, labelPosition = "end", loading, disabled: disabledProp, style, testID, "aria-label": ariaLabel }: SwitchProps) {
  const { colors } = useTheme();
  const field = useField();
  const [on, setOn] = useControlled(checked, defaultChecked, onCheckedChange);
  const disabled = Boolean(disabledProp ?? field?.disabled) || Boolean(loading);
  const name = ariaLabel ?? plainText(label) ?? field?.label;
  const control = (
    <RNSwitch
      testID={testID}
      value={on}
      onValueChange={setOn}
      disabled={disabled}
      aria-label={name}
      accessibilityHint={plainText(description) ?? field?.hint}
      trackColor={{ true: colors.accent, false: colors.track }}
      ios_backgroundColor={colors.track}
      thumbColor={Platform.OS === "ios" ? undefined : "#ffffff"}
      {...(Platform.OS === "web" ? { activeThumbColor: "#ffffff" } : null)}
    />
  );
  const spinner = loading ? <Spinner size="sm" tone="muted" label="" /> : null;
  if (label === undefined && description === undefined)
    return (
      <View style={[{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start" }, style]}>
        {control}
        {spinner}
      </View>
    );
  // The text is a second way to press the switch; screen readers meet the switch once, with its name.
  const lines = (
    <Pressable accessible={false} aria-hidden focusable={false} tabIndex={-1} disabled={disabled} onPress={() => setOn(!on)} style={{ flex: 1 }}>
      <Lines label={label} description={description} />
    </Pressable>
  );
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, alignSelf: "stretch", opacity: disabled && !loading ? 0.6 : 1 }, style]}>
      {labelPosition === "start" ? lines : control}
      {spinner}
      {labelPosition === "start" ? control : lines}
    </View>
  );
}

export type CheckboxCheckedState = boolean | "indeterminate";

export interface CheckboxProps extends ToggleText {
  checked?: CheckboxCheckedState;
  defaultChecked?: CheckboxCheckedState;
  onCheckedChange?: (checked: boolean) => void;
  /** 18 / 22 point box. Default `"md"`. */
  size?: "sm" | "md";
  /** `"card"`: a bordered tile. Needs `label`. */
  variant?: "default" | "card";
  invalid?: boolean;
}

/**
 * A choice that is saved with the form.
 *
 * ```tsx
 * <Checkbox label="I accept the terms" checked={ok} onCheckedChange={setOk} />
 * ```
 */
export function Checkbox({ checked, defaultChecked = false, onCheckedChange, label, description, size = "md", variant = "default", invalid: invalidProp, disabled: disabledProp, style, testID, "aria-label": ariaLabel }: CheckboxProps) {
  const theme = useTheme();
  const field = useField();
  const [state, setState] = useControlled<CheckboxCheckedState>(checked, defaultChecked, onCheckedChange as (v: CheckboxCheckedState) => void);
  const disabled = Boolean(disabledProp ?? field?.disabled);
  const invalid = invalidProp ?? field?.invalid ?? false;
  const filled = state !== false;
  const c = theme.colors;
  const px = size === "sm" ? 18 : 22;
  const card = variant === "card";
  const hasText = label !== undefined || description !== undefined;
  return (
    <Pressable
      testID={testID}
      role="checkbox"
      aria-checked={state === "indeterminate" ? "mixed" : state}
      aria-label={ariaLabel ?? plainText(label) ?? field?.label}
      accessibilityHint={plainText(description) ?? field?.hint}
      aria-disabled={disabled}
      disabled={disabled}
      hitSlop={hasText ? undefined : Math.ceil((44 - px) / 2)}
      onPress={() => setState(state !== true)}
      style={({ pressed }) => [
        { flexDirection: "row", alignItems: description === undefined ? "center" : "flex-start", gap: 12, alignSelf: hasText ? "stretch" : "flex-start", opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
        hasText ? { minHeight: 44, paddingVertical: 6 } : null,
        card ? { paddingHorizontal: theme.gap, paddingVertical: theme.gap * 0.75, borderWidth: 1, borderRadius: Math.min(theme.radius.card, 24), borderColor: filled ? c.accentInk : c.fieldBorder, backgroundColor: c.field } : null,
        style,
      ]}
    >
      <View style={{ width: px, height: px, borderRadius: Math.min(theme.radius.sm, 7), borderWidth: filled ? 0 : 1.5, borderColor: invalid ? c.danger : c.fgSubtle, backgroundColor: filled ? c.accent : c.field, alignItems: "center", justifyContent: "center" }}>
        {state === true ? <Check color={c.accentFg} size={px * 0.72} /> : state === "indeterminate" ? <Dash color={c.accentFg} size={px * 0.8} /> : null}
      </View>
      {hasText ? <Lines label={label} description={description} /> : null}
    </Pressable>
  );
}

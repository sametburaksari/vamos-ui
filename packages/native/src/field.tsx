"use client";
import * as React from "react";
import { Pressable, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from "react-native";
import { Cross } from "./glyphs";
import { useKit } from "./provider";
import { asText, fontStyle, plainText, Text } from "./text";

interface FieldContextValue {
  label?: string;
  hint?: string;
  invalid: boolean;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}

const FieldContext = /*#__PURE__*/ React.createContext<FieldContextValue | null>(null);

/** What a control inside a `<Field>` needs: name, hint or error, and state. `null` outside one. */
export const useField = (): FieldContextValue | null => React.useContext(FieldContext);

export interface FieldProps {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  /** Error text; an array shows the first entry. Replaces the hint and is announced. */
  error?: React.ReactNode | React.ReactNode[];
  /** Adds an asterisk. */
  required?: boolean;
  /** Shows "(optional)". */
  optional?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  /** At the end of the label row ("Forgot password?"). */
  labelAction?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  /** One control of this kit. It takes its name, error and state from the field. */
  children: React.ReactNode;
}

/**
 * Label, control and hint or error, wired together for screen readers.
 *
 * ```tsx
 * <Field label="Email" hint="We send the receipt here." error={errors.email} required>
 *   <Input keyboardType="email-address" value={email} onChangeText={setEmail} />
 * </Field>
 * ```
 */
export function Field({ label, hint, error, required, optional, disabled, readOnly, labelAction, style, children }: FieldProps) {
  const { messages } = useKit();
  const shown = Array.isArray(error) ? error.find(Boolean) : error;
  const invalid = Boolean(shown);
  const [name, help] = [plainText(label), plainText(invalid ? (shown as React.ReactNode) : hint)];
  const context = React.useMemo(() => ({ label: name, hint: help, invalid, required, disabled, readOnly }), [name, help, invalid, required, disabled, readOnly]);
  return (
    <View style={[{ gap: 6, alignSelf: "stretch" }, style]}>
      {label !== undefined || labelAction ? (
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
          <Text variant="label" style={{ flexShrink: 1 }}>
            {label}
            {required ? <Text variant="label" tone="danger" aria-hidden>{" *"}</Text> : null}
            {optional && !required ? <Text variant="small" tone="muted">{` ${messages.optional}`}</Text> : null}
          </Text>
          {labelAction}
        </View>
      ) : null}
      <FieldContext.Provider value={context}>{children}</FieldContext.Provider>
      {invalid ? asText(shown as React.ReactNode, { variant: "small", tone: "danger", role: "alert", "aria-live": "polite" }) : asText(hint, { variant: "small", tone: "muted" })}
    </View>
  );
}

export interface InputProps extends Omit<TextInputProps, "style"> {
  /** Height. Default `"md"`. */
  size?: "sm" | "md" | "lg";
  /** Icon or short text inside the box, at the start. */
  leading?: React.ReactNode;
  /** Icon, unit or small button inside the box, at the end. */
  trailing?: React.ReactNode;
  /** A clear (×) button while there is text. */
  clearable?: boolean;
  onClear?: () => void;
  /** `12 / 60` under the box; needs `maxLength`. */
  showCount?: boolean;
  /** Red border. A `<Field>` with an `error` sets it for you. */
  invalid?: boolean;
  disabled?: boolean;
  /** Style of the box. */
  style?: StyleProp<ViewStyle>;
  /** Style of the text inside. */
  inputStyle?: TextInputProps["style"];
  ref?: React.Ref<React.ComponentRef<typeof TextInput>>;
}

/** One line of text. Takes every `TextInput` prop (`keyboardType`, `autoComplete`, `secureTextEntry`…). */
export function Input({ size = "md", leading, trailing, clearable, onClear, showCount, invalid: invalidProp, disabled: disabledProp, readOnly: readOnlyProp, style, inputStyle, value, defaultValue, onChangeText, onFocus, onBlur, multiline, maxLength, ref, ...props }: InputProps) {
  const { theme, messages } = useKit();
  const field = useField();
  const [focused, setFocused] = React.useState(false);
  const [own, setOwn] = React.useState(defaultValue ?? "");
  const text = value ?? own;
  const disabled = disabledProp ?? field?.disabled ?? false;
  const readOnly = readOnlyProp ?? field?.readOnly ?? false;
  const invalid = invalidProp ?? field?.invalid ?? false;
  const change = (next: string) => {
    if (value === undefined) setOwn(next);
    onChangeText?.(next);
  };
  const c = theme.colors;
  const border = invalid ? c.danger : focused ? c.accentInk : c.fieldBorder;
  const height = theme.control[size];
  return (
    <View style={{ alignSelf: "stretch", gap: 4 }}>
      <View
        style={[
          { flexDirection: "row", alignItems: multiline ? "flex-start" : "center", gap: 8, minHeight: height, paddingHorizontal: 14, borderWidth: 1, borderRadius: multiline ? Math.min(theme.radius.control, 20) : theme.radius.control, borderColor: border, backgroundColor: c.field, opacity: disabled ? 0.5 : 1 },
          // A ring outside the border, so focus doesn't move the text.
          focused ? { boxShadow: `0 0 0 3px ${invalid ? theme.tones.danger.soft : c.accentSoft}` } : null,
          style,
        ]}
      >
        {asText(leading, { variant: "small", tone: "muted" })}
        <TextInput
          aria-label={field?.label}
          accessibilityHint={field?.hint}
          placeholderTextColor={c.fgSubtle}
          selectionColor={c.accentInk}
          {...props}
          {...({ "aria-invalid": invalid || undefined, "aria-required": field?.required || undefined } as object)}
          ref={ref}
          value={text}
          onChangeText={change}
          onFocus={(e) => {
            setFocused(true);
            onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            onBlur?.(e);
          }}
          multiline={multiline}
          maxLength={maxLength}
          editable={!disabled && !readOnly}
          aria-disabled={disabled || undefined}
          // 16 points: iOS Safari zooms in on anything smaller when the app runs on the web.
          style={[{ flex: 1, minWidth: 0, paddingVertical: multiline ? 10 : 0, minHeight: height - 2, color: c.fg, fontSize: 16, textAlignVertical: multiline ? "top" : "center", outlineStyle: "none" } as object, fontStyle(theme, "regular"), inputStyle]}
        />
        {clearable && text && !disabled && !readOnly ? (
          <Pressable
            role="button"
            aria-label={messages.clear}
            hitSlop={14}
            onPress={() => {
              change("");
              onClear?.();
            }}
          >
            <Cross color={c.fgMuted} size={13} />
          </Pressable>
        ) : null}
        {asText(trailing, { variant: "small", tone: "muted" })}
      </View>
      {showCount && maxLength ? (
        <Text variant="caption" tone="muted" style={{ alignSelf: "flex-end", fontVariant: ["tabular-nums"] }}>{`${text.length} / ${maxLength}`}</Text>
      ) : null}
    </View>
  );
}

export interface TextareaProps extends Omit<InputProps, "multiline" | "size" | "leading" | "trailing" | "clearable"> {
  /** Visible lines. Default 3. */
  rows?: number;
}

/** Several lines of text. */
export function Textarea({ rows = 3, inputStyle, ...props }: TextareaProps) {
  return <Input {...props} multiline inputStyle={[{ minHeight: rows * 22 + 20, lineHeight: 22 }, inputStyle]} />;
}

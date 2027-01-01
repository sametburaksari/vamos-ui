"use client";
import * as React from "react";
import { AccessibilityInfo, useColorScheme } from "react-native";
import { en, messagesFor, type Messages } from "./messages";
import { createTheme, type Theme, type ThemeOptions } from "./theme";

interface KitContext {
  theme: Theme;
  locale: string;
  messages: Messages;
}

const Context = /*#__PURE__*/ React.createContext<KitContext | null>(null);

export interface VamosProviderProps extends Omit<ThemeOptions, "mode"> {
  /** `"system"` (default) follows the phone's setting. */
  mode?: "light" | "dark" | "system";
  /** Language of the kit's own strings and of initials: `"en"` (default), `"tr"`. */
  locale?: string;
  /** Overrides for the kit's own strings. */
  messages?: Partial<Messages>;
  children: React.ReactNode;
}

/**
 * Gives every component below it the theme. One at the root of the app; nest another to re-theme
 * part of a screen.
 *
 * ```tsx
 * <VamosProvider accent="ocean" locale="tr">
 *   <App />
 * </VamosProvider>
 * ```
 */
export function VamosProvider({ mode = "system", accent, density, radius, fonts, locale = "en", messages, children }: VamosProviderProps) {
  const system = useColorScheme();
  const resolved = mode === "system" ? (system === "dark" ? "dark" : "light") : mode;
  const { regular, medium, semibold, bold } = fonts ?? {};
  const theme = React.useMemo(() => createTheme({ mode: resolved, accent, density, radius, fonts: { regular, medium, semibold, bold } }), [resolved, accent, density, radius, regular, medium, semibold, bold]);
  const value = React.useMemo(() => ({ theme, locale, messages: { ...messagesFor(locale), ...messages } }), [theme, locale, messages]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

let fallback: KitContext | undefined;

/** Theme, locale and strings. Works without a provider (light, lime, English). */
export function useKit(): KitContext {
  return React.useContext(Context) ?? (fallback ??= { theme: createTheme(), locale: "en", messages: en });
}

/** The current theme, for your own components. */
export const useTheme = (): Theme => useKit().theme;

/** True when the person asked the system for less motion. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => live && setReduced(v), () => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      live = false;
      sub?.remove?.();
    };
  }, []);
  return reduced;
}

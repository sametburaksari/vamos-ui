"use client";
import * as React from "react";
import { Animated, Platform, type DimensionValue, type StyleProp, type ViewStyle } from "react-native";
import { useReducedMotion, useTheme } from "./provider";

export interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  /** A circle of `height`. */
  circle?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** Placeholder while content loads. Hidden from screen readers; still when motion is reduced. */
export function Skeleton({ width = "100%", height = 16, circle, style }: SkeletonProps) {
  const { colors, radius } = useTheme();
  const still = useReducedMotion();
  const [pulse] = React.useState(() => new Animated.Value(1));
  React.useEffect(() => {
    if (still) {
      pulse.setValue(1);
      return;
    }
    const step = (toValue: number) => Animated.timing(pulse, { toValue, duration: 800, useNativeDriver: Platform.OS !== "web" });
    const loop = Animated.loop(Animated.sequence([step(0.45), step(1)]));
    loop.start();
    return () => loop.stop();
  }, [pulse, still]);
  return <Animated.View aria-hidden style={[{ width: circle ? height : width, height, borderRadius: circle ? height / 2 : Math.min(radius.sm, height / 2), backgroundColor: colors.skeleton, opacity: pulse }, style]} />;
}

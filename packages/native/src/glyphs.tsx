// Marks drawn with plain views, so the kit needs no icon or SVG package.
import { View } from "react-native";
import { Text } from "./text";

interface Glyph {
  color: string;
  size: number;
}

export function Cross({ color, size }: Glyph) {
  const bar = { position: "absolute", width: size * 0.9, height: Math.max(1.5, size / 9), borderRadius: 1, backgroundColor: color } as const;
  return (
    <View aria-hidden style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={[bar, { transform: [{ rotate: "45deg" }] }]} />
      <View style={[bar, { transform: [{ rotate: "-45deg" }] }]} />
    </View>
  );
}

export function Check({ color, size }: Glyph) {
  const stroke = Math.max(2, size / 8);
  return (
    <View aria-hidden style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <View style={{ width: size * 0.36, height: size * 0.68, borderRightWidth: stroke, borderBottomWidth: stroke, borderColor: color, transform: [{ translateY: -size * 0.08 }, { rotate: "45deg" }] }} />
    </View>
  );
}

export function Dash({ color, size }: Glyph) {
  return <View aria-hidden style={{ width: size * 0.6, height: Math.max(2, size / 8), borderRadius: 1, backgroundColor: color }} />;
}

/** A filled disc with a check, "!" or "i". */
export function Disc({ color, ink, size, mark }: Glyph & { ink: string; mark: "check" | "!" | "i" }) {
  return (
    <View aria-hidden style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color, alignItems: "center", justifyContent: "center" }}>
      {mark === "check" ? (
        <Check color={ink} size={size * 0.7} />
      ) : (
        <Text allowFontScaling={false} weight="bold" style={{ color: ink, fontSize: size * 0.68, lineHeight: size }}>
          {mark}
        </Text>
      )}
    </View>
  );
}

# @vamos-ui/native

[Vamos UI](https://ui.vamos.ist) for React Native and Expo: the same themes, tones and component names as `@vamos-ui/react`, drawn with native views. iOS, Android and the web (through `react-native-web`). MIT.

```bash
npx expo install @vamos-ui/native
```

It has no dependencies besides `react` (19) and `react-native` (0.81 or newer), no native code, and needs no config.

```tsx
import { Button, Card, CardBody, CardHeader, Field, Input, VamosProvider } from "@vamos-ui/native";

export default function App() {
  return (
    <VamosProvider accent="ocean" locale="tr">
      <Card>
        <CardHeader title="Yeni ürün" />
        <CardBody>
          <Field label="Ad" required>
            <Input autoCapitalize="sentences" />
          </Field>
          <Button variant="primary" onPress={save}>Kaydet</Button>
        </CardBody>
      </Card>
    </VamosProvider>
  );
}
```

## Theme

| `VamosProvider` prop | Values |
|---|---|
| `mode` | `system` (default, follows the phone), `light`, `dark` |
| `accent` | `lime` (default), `ocean`, `ember`, `rose`, `graphite`, or your brand colour as hex, `rgb()` or `oklch()` |
| `density` | `compact`, `comfortable` (default), `spacious` |
| `radius` | `none`, `sharp`, `default`, `round`, `pill` |
| `fonts` | `{ regular, medium, semibold, bold }`: family names you loaded with `expo-font` |
| `locale` | `en` (default), `tr`: the kit's own strings and initials |
| `messages` | Overrides for single strings |

Text on a brand accent and accent-coloured text are picked for contrast. `useTheme()` gives the colours, radii and heights to your own components.

## Components

`Text` · `Button` `IconButton` · `Card` `CardHeader` `CardBody` `CardFooter` · `Field` `Input` `Textarea` · `Switch` `Checkbox` · `Badge` · `Alert` · `Avatar` · `ItemList` `Item` · `EmptyState` · `Separator` · `Skeleton` · `Spinner`

Small controls keep a 44-point touch area, text follows the phone's text size, and skeletons stand still when the person asked for less motion.

## What differs from the web kit

- Events have React Native's names: `onPress`, `onChangeText`. `onCheckedChange` and `onDismiss` are the same.
- `style` instead of `className`, and no `asChild`.
- Icons in buttons go in `leading` / `trailing`; a function gets the right colour and size: `leading={({ color, size }) => <Plus color={color} size={size} />}`. Use any icon package.
- Controls are a little taller (44 instead of 40 at `comfortable`).
- Only the solid material; no glass.

## Working on it

The demo app is `apps/mobile`: `pnpm --dir apps/mobile start`, then open it in Expo Go or press `w` for the web. Colours come from `packages/ui/src/styles.css`; after changing a token there run `pnpm --dir packages/native tokens` (a test fails when they differ).

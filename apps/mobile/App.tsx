// A small shop app that shows every component of @vamos-ui/native, with the theme axes on top.
import * as React from "react";
import { Platform, ScrollView, StatusBar, View } from "react-native";
import { Alert, Avatar, Badge, Button, Card, CardBody, CardFooter, CardHeader, Checkbox, EmptyState, Field, Input, Item, ItemList, Separator, Switch, Text, Textarea, useTheme, VamosProvider, type Density, type Radius, type VamosProviderProps } from "@vamos-ui/native";

const copy = {
  en: { title: "Fieldstone Supply", sub: "Three orders to pack today", look: "Look", dark: "Dark mode", delayed: "Courier is running late", delayedText: "Pick-up moves to 17:30. Customers are told.", orders: "Orders", ordersText: "Newest first", paid: "Paid", pack: "To pack", refund: "Refunded", items: (n: number) => `${n} items`, product: "New product", name: "Name", nameHint: "Shown in the shop and on receipts.", price: "Price", priceError: "Enter a price above zero.", note: "Description", fragile: "Fragile", fragileText: "Adds a label to the parcel", save: "Save product", saving: "Saving…", cancel: "Cancel", or: "or", settings: "Settings", push: "Order updates", pushText: "A notification for every new order", stock: "Low stock warning", returns: "No returns", returnsText: "New return requests show up here.", search: "Search orders" },
  tr: { title: "Fieldstone Supply", sub: "Bugün paketlenecek üç sipariş var", look: "Görünüm", dark: "Koyu mod", delayed: "Kurye gecikiyor", delayedText: "Teslim alma 17.30'a kaydı. Müşterilere haber verildi.", orders: "Siparişler", ordersText: "En yeniler önce", paid: "Ödendi", pack: "Paketlenecek", refund: "İade edildi", items: (n: number) => `${n} ürün`, product: "Yeni ürün", name: "Ad", nameHint: "Mağazada ve fişte görünür.", price: "Fiyat", priceError: "Sıfırdan büyük bir fiyat girin.", note: "Açıklama", fragile: "Kırılabilir", fragileText: "Pakete etiket ekler", save: "Ürünü kaydet", saving: "Kaydediliyor…", cancel: "Vazgeç", or: "veya", settings: "Ayarlar", push: "Sipariş bildirimleri", pushText: "Her yeni siparişte bildirim", stock: "Düşük stok uyarısı", returns: "İade yok", returnsText: "Yeni iade talepleri burada görünür.", search: "Sipariş ara" },
};

const ACCENTS = ["lime", "ocean", "ember", "rose", "graphite", "oklch(0.5 0.17 28)"];
const DENSITIES: Density[] = ["compact", "comfortable", "spacious"];
const CORNERS: Radius[] = ["none", "sharp", "default", "round", "pill"];

interface Look {
  mode: "light" | "dark" | "system";
  accent: string;
  density: Density;
  radius: Radius;
  locale: "en" | "tr";
}

/** Web only: `?mode=dark&accent=ember&locale=tr` opens the demo in that look. */
function initialLook(): Look {
  const q = new URLSearchParams(Platform.OS === "web" ? globalThis.location?.search : "");
  const pick = <T extends string>(key: string, allowed: readonly T[], fallback: T) => allowed.find((v) => v === q.get(key)) ?? fallback;
  return { mode: pick("mode", ["light", "dark", "system"], "system"), accent: pick("accent", ACCENTS, "ocean"), density: pick("density", DENSITIES, "comfortable"), radius: pick("radius", CORNERS, "default"), locale: pick("locale", ["en", "tr"], "en") };
}

export default function App() {
  const [look, setLook] = React.useState(initialLook);
  const provider: Omit<VamosProviderProps, "children"> = look;
  return (
    <VamosProvider {...provider}>
      <Shop look={look} onLook={(next) => setLook((l) => ({ ...l, ...next }))} />
    </VamosProvider>
  );
}

function Shop({ look, onLook }: { look: Look; onLook: (next: Partial<Look>) => void }) {
  const theme = useTheme();
  const t = copy[look.locale];
  const [price, setPrice] = React.useState("0");
  const [saving, setSaving] = React.useState(false);
  const [alertOpen, setAlertOpen] = React.useState(true);
  const money = new Intl.NumberFormat(look.locale, { style: "currency", currency: "TRY", maximumFractionDigits: 0 });
  const save = () => {
    setSaving(true);
    setTimeout(() => setSaving(false), 1200);
  };
  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.scene }}>
      <StatusBar barStyle={theme.mode === "dark" ? "light-content" : "dark-content"} />
      <ScrollView contentContainerStyle={{ padding: theme.gap, paddingTop: 64, paddingBottom: 48, gap: theme.gap * 1.5, width: "100%", maxWidth: 560, alignSelf: "center" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <Text variant="title">{t.title}</Text>
            <Text tone="muted">{t.sub}</Text>
          </View>
          <Avatar name="İpek Şahin" size="lg" />
        </View>

        {alertOpen ? (
          <Alert tone="warning" title={t.delayed} onDismiss={() => setAlertOpen(false)}>
            {t.delayedText}
          </Alert>
        ) : null}

        <Input placeholder={t.search} aria-label={t.search} clearable />

        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text variant="heading">{t.orders}</Text>
            <Badge count={3} tone="accent" style={{ alignSelf: "center" }} />
          </View>
          <ItemList>
            <Item leading={<Avatar name="Deniz Ak" />} title="Deniz Ak" description={`#1042 · ${t.items(2)}`} trailing={<Badge tone="warning" dot>{t.pack}</Badge>} onPress={() => {}} />
            <Item leading={<Avatar name="Mert Yalın" />} title="Mert Yalın" description={`#1041 · ${money.format(1480)}`} trailing={<Badge tone="success" dot>{t.paid}</Badge>} onPress={() => {}} />
            <Item leading={<Avatar name="Ada Kurt" />} title="Ada Kurt" description={`#1039 · ${money.format(260)}`} trailing={<Badge>{t.refund}</Badge>} onPress={() => {}} />
          </ItemList>
        </View>

        <Card>
          <CardHeader title={t.product} action={<Badge tone="info">SKU 2210</Badge>} />
          <CardBody>
            <Field label={t.name} hint={t.nameHint} required>
              <Input defaultValue="Linen apron" maxLength={60} />
            </Field>
            <Field label={t.price} error={Number(price) > 0 ? undefined : t.priceError} required>
              <Input value={price} onChangeText={setPrice} keyboardType="decimal-pad" leading="₺" />
            </Field>
            <Field label={t.note} optional>
              <Textarea rows={3} maxLength={200} showCount />
            </Field>
            <Checkbox label={t.fragile} description={t.fragileText} defaultChecked />
          </CardBody>
          <CardFooter>
            <Button variant="primary" loading={saving} loadingText={t.saving} disabled={!(Number(price) > 0)} onPress={save}>
              {t.save}
            </Button>
            <Button variant="ghost">{t.cancel}</Button>
          </CardFooter>
        </Card>

        <Card>
          <CardHeader title={t.settings} />
          <CardBody>
            <Switch label={t.push} description={t.pushText} labelPosition="start" defaultChecked />
            <Separator />
            <Switch label={t.stock} labelPosition="start" />
          </CardBody>
        </Card>

        <EmptyState kind="done" title={t.returns} description={t.returnsText} framed />

        <Card variant="outline">
          <CardHeader title={t.look} />
          <CardBody>
            <Switch label={t.dark} labelPosition="start" checked={theme.mode === "dark"} onCheckedChange={(on) => onLook({ mode: on ? "dark" : "light" })} />
            <Choices label="accent" values={ACCENTS} value={look.accent} onChange={(accent) => onLook({ accent })} />
            <Choices label="density" values={DENSITIES} value={look.density} onChange={(density) => onLook({ density })} />
            <Choices label="radius" values={CORNERS} value={look.radius} onChange={(radius) => onLook({ radius })} />
            <Choices label="locale" values={["en", "tr"] as const} value={look.locale} onChange={(locale) => onLook({ locale })} />
          </CardBody>
        </Card>
      </ScrollView>
    </View>
  );
}

function Choices<T extends string>({ label, values, value, onChange }: { label: string; values: readonly T[]; value: T; onChange: (v: T) => void }) {
  return (
    <View role="radiogroup" aria-label={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {values.map((v) => (
        <Button key={v} size="sm" variant={v === value ? "solid" : "secondary"} role="radio" aria-checked={v === value} onPress={() => onChange(v)}>
          {v}
        </Button>
      ))}
    </View>
  );
}

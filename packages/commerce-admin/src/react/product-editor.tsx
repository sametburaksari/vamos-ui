"use client";
import * as React from "react";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import type { MediaAsset } from "@vamos-ui/builder";
import {
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  CurrencyInput,
  EmptyState,
  Field,
  Input,
  NativeSelect,
  PageHeader,
  Skeleton,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from "@vamos-ui/react";
import { toDecimal } from "@vamos-ui/react/commerce";
import type { StockLevel } from "./api";
import { buildVariants, emptyDraft, fromDraft, stockChanges, toDraft, variantLabel, type ImageDraft, type ProductDraft, type VariantDraft } from "./product-draft";
import { AdminLink, ErrorNote, MoneyField, SavedNote, Screen, useAction, useCommerce, useLoad, type CommerceUi } from "./shared";

const num = (s: string) => (s.trim() === "" ? undefined : Number(s));
const decimalToMinor = (raw: string | null) => {
  if (raw === null || raw === "") return undefined;
  const [w, f = ""] = raw.split(".");
  return Number(w) * 100 + Number((f + "00").slice(0, 2));
};

export function ProductEditorScreen(props: AdminScreenProps) {
  const id = props.params.id;
  const isNew = !id || id === "new";
  const ui0 = useCommerce(props);
  const meta = useLoad(() => ui0.api.meta(), [ui0.api]);
  const ui = useCommerce(props, meta.data?.currency);
  const { t } = ui;
  const loaded = useLoad(async () => (isNew ? null : ui.api.product(id!)), [ui.api, id, isNew]);
  const [draft, setDraft] = React.useState<ProductDraft>(emptyDraft);
  const [version, setVersion] = React.useState<number | undefined>(undefined);
  const [stockBefore, setStockBefore] = React.useState<Record<string, StockLevel | null>>({});
  const [saved, setSaved] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const act = useAction();

  React.useEffect(() => {
    if (!loaded.data) return;
    setDraft(toDraft(loaded.data.product, loaded.data.stock));
    setVersion(loaded.data.version);
    setStockBefore(loaded.data.stock);
  }, [loaded.data]);

  const set = <K extends keyof ProductDraft>(k: K, v: ProductDraft[K]) => {
    setSaved(false);
    setDraft((d) => ({ ...d, [k]: v }));
  };
  const setVariant = (i: number, patch: Partial<VariantDraft>) => {
    setSaved(false);
    setDraft((d) => ({ ...d, variants: d.variants.map((v, k) => (k === i ? { ...v, ...patch } : v)) }));
  };

  const save = () =>
    act.run("save", async () => {
      const body = fromDraft(draft);
      const res = isNew ? await ui.api.createProduct(body) : await ui.api.updateProduct(id!, { ...body, ...(version !== undefined ? { baseVersion: version } : {}) });
      for (const c of stockChanges(draft, stockBefore)) {
        const { sku, ...patch } = c;
        await ui.api.setStock(sku, patch);
      }
      setSaved(true);
      if (isNew) props.navigate(ui.href(`products/${res.product.id}`), { replace: true });
      else await loaded.reload();
    });

  if (!isNew && loaded.loading && !loaded.data) return <Skeleton className="h-64" />;
  if (!isNew && !loaded.data) return <ErrorNote error={loaded.error} t={t} onRetry={loaded.reload} />;

  const currency = meta.data?.currency ?? "TRY";
  const canSave = draft.name.trim() && (draft.price ?? 0) > 0 && draft.variants.every((v) => v.sku.trim());
  return (
    <Screen>
      <PageHeader
        size="sm"
        eyebrow={<AdminLink ui={ui} to="products" className="text-[13px] text-fg-muted hover:text-fg focus-ring rounded-ui-sm">← {t.products.title}</AdminLink>}
        title={isNew ? t.product.newTitle : draft.name || loaded.data?.product.name}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SavedNote show={saved} t={t} />
            {!isNew ? (
              confirmDelete ? (
                <Button variant="danger" loading={act.busy === "delete"} onClick={() => act.run("delete", async () => (await ui.api.deleteProduct(id!), ui.go("products")))}>
                  {t.common.delete}
                </Button>
              ) : (
                <Button variant="ghost" onClick={() => setConfirmDelete(true)} title={t.product.deleteConfirm}>
                  {t.common.delete}
                </Button>
              )
            ) : null}
            <Button variant="primary" loading={act.busy === "save"} disabled={!canSave} onClick={save}>
              {t.common.save}
            </Button>
          </div>
        }
      />
      {confirmDelete ? <p className="text-sm text-fg-muted">{t.product.deleteConfirm}</p> : null}
      <ErrorNote error={act.error} t={t} />
      <div className="grid gap-6 @4xl:grid-cols-[minmax(0,2fr)_minmax(16rem,1fr)]">
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardHeader title={t.product.details} />
            <CardBody className="grid gap-4">
              <Field label={t.product.name} required>
                <Input value={draft.name} onChange={(e) => set("name", e.target.value)} />
              </Field>
              <Field label={t.product.description} optional>
                <Textarea rows={5} value={draft.description} onChange={(e) => set("description", e.target.value)} />
              </Field>
              <div className="grid gap-4 @xl:grid-cols-2">
                <MoneyField label={t.product.price} currency={currency} value={draft.price} onChange={(v) => set("price", v)} required />
                <MoneyField label={t.product.compareAt} currency={currency} value={draft.compareAtPrice} onChange={(v) => set("compareAtPrice", v)} />
              </div>
            </CardBody>
          </Card>
          <ImagesCard ui={ui} images={draft.images} onChange={(v) => set("images", v)} />
          <VariantsCard ui={ui} draft={draft} currency={currency} set={set} setVariant={setVariant} />
          <Card>
            <CardHeader title={t.product.seo} />
            <CardBody className="grid gap-4">
              <Field label={t.product.seoTitle} optional>
                <Input value={draft.seoTitle} maxLength={200} onChange={(e) => set("seoTitle", e.target.value)} />
              </Field>
              <Field label={t.product.seoDescription} optional>
                <Textarea rows={2} value={draft.seoDescription} maxLength={500} onChange={(e) => set("seoDescription", e.target.value)} />
              </Field>
              <Checkbox label={t.product.noindex} checked={draft.noindex} onCheckedChange={(v) => set("noindex", v === true)} />
            </CardBody>
          </Card>
        </div>
        <div className="grid min-w-0 content-start gap-6">
          <Card>
            <CardBody className="grid gap-4">
              <Field label={t.product.status}>
                <NativeSelect value={draft.status} onChange={(e) => set("status", e.target.value as ProductDraft["status"])} items={(["draft", "active", "archived"] as const).map((s) => ({ value: s, label: t.productStatus[s] }))} />
              </Field>
              <Field label={t.product.slug} optional>
                <Input value={draft.slug} onChange={(e) => set("slug", e.target.value)} autoComplete="off" />
              </Field>
              <Field label={t.product.categories} hint={t.product.categoriesHint} optional>
                <Input value={draft.categories} onChange={(e) => set("categories", e.target.value)} />
              </Field>
              <Field label={t.product.vatRate} optional>
                <Input type="number" min={0} max={100} value={draft.vatRate ?? ""} onChange={(e) => set("vatRate", num(e.target.value))} />
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t.product.weight} optional>
                  <Input type="number" min={0} value={draft.weight ?? ""} onChange={(e) => set("weight", num(e.target.value))} />
                </Field>
                <Field label={t.product.desi} optional>
                  <Input type="number" min={0} step="0.01" value={draft.desi ?? ""} onChange={(e) => set("desi", num(e.target.value))} />
                </Field>
              </div>
              {!draft.variants.length ? (
                <>
                  <Field label={t.product.sku} optional>
                    <Input value={draft.sku} onChange={(e) => set("sku", e.target.value)} autoComplete="off" />
                  </Field>
                  <Field label={t.product.barcode} optional>
                    <Input value={draft.barcode} onChange={(e) => set("barcode", e.target.value)} autoComplete="off" />
                  </Field>
                  {draft.sku.trim() ? (
                    <div className="grid grid-cols-2 gap-3">
                      <Field label={t.product.onHand}>
                        <Input type="number" min={0} value={draft.onHand ?? ""} onChange={(e) => set("onHand", num(e.target.value))} />
                      </Field>
                      <Field label={t.product.lowAt} optional>
                        <Input type="number" min={0} value={draft.lowStockAt ?? ""} onChange={(e) => set("lowStockAt", num(e.target.value))} />
                      </Field>
                    </div>
                  ) : null}
                </>
              ) : null}
            </CardBody>
          </Card>
        </div>
      </div>
    </Screen>
  );
}

function VariantsCard({ ui, draft, currency, set, setVariant }: { ui: CommerceUi; draft: ProductDraft; currency: string; set: <K extends keyof ProductDraft>(k: K, v: ProductDraft[K]) => void; setVariant: (i: number, patch: Partial<VariantDraft>) => void }) {
  const { t } = ui;
  return (
    <Card>
      <CardHeader title={t.product.variants} description={t.product.optionsHint} />
      <CardBody className="grid gap-4">
        <fieldset className="grid gap-3">
          <legend className="sr-only">{t.product.options}</legend>
          {draft.options.map((o, i) => (
            <div key={i} className="grid items-end gap-3 @xl:grid-cols-[1fr_2fr_auto]">
              <Field label={`${t.product.optionName} ${i + 1}`}>
                <Input value={o.name} onChange={(e) => set("options", draft.options.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
              </Field>
              <Field label={`${t.product.optionValues} ${i + 1}`}>
                <Input value={o.values} onChange={(e) => set("options", draft.options.map((x, k) => (k === i ? { ...x, values: e.target.value } : x)))} />
              </Field>
              <Button variant="ghost" onClick={() => set("options", draft.options.filter((_, k) => k !== i))}>
                {t.common.remove}
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            {draft.options.length < 3 ? (
              <Button size="sm" variant="secondary" onClick={() => set("options", [...draft.options, { name: "", values: "" }])}>
                {t.product.addOption}
              </Button>
            ) : null}
            {draft.options.length ? (
              <Button size="sm" onClick={() => set("variants", buildVariants(draft))}>
                {t.product.generate}
              </Button>
            ) : null}
          </div>
        </fieldset>
        {draft.variants.length ? (
          <TableContainer aria-label={t.product.variants}>
            <Table density="compact">
              <TableHeader>
                <TableRow>
                  <TableHead>{t.product.variant}</TableHead>
                  <TableHead>{t.product.sku}</TableHead>
                  <TableHead>{t.product.variantPrice}</TableHead>
                  <TableHead>{t.product.onHand}</TableHead>
                  <TableHead>{t.product.lowAt}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t.common.remove}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {draft.variants.map((v, i) => {
                  const label = variantLabel(v);
                  return (
                    <TableRow key={v.id ?? `${label}-${i}`}>
                      <TableCell className="whitespace-nowrap">{label}</TableCell>
                      <TableCell>
                        <Input aria-label={`${t.product.sku} ${label}`} value={v.sku} onChange={(e) => setVariant(i, { sku: e.target.value })} className="min-w-32" />
                      </TableCell>
                      <TableCell>
                        <CurrencyInput aria-label={`${t.product.variantPrice} ${label}`} currency={currency} value={v.price === undefined ? null : toDecimal(v.price)} placeholder={draft.price !== undefined ? toDecimal(draft.price) : undefined} onValueChange={(raw) => setVariant(i, { price: decimalToMinor(raw) })} className="min-w-28" />
                      </TableCell>
                      <TableCell>
                        <Input aria-label={`${t.product.onHand} ${label}`} type="number" min={0} value={v.onHand ?? ""} onChange={(e) => setVariant(i, { onHand: num(e.target.value) })} className="w-24" />
                      </TableCell>
                      <TableCell>
                        <Input aria-label={`${t.product.lowAt} ${label}`} type="number" min={0} value={v.lowStockAt ?? ""} onChange={(e) => setVariant(i, { lowStockAt: num(e.target.value) })} className="w-20" />
                      </TableCell>
                      <TableCell>
                        <Button size="xs" variant="ghost" aria-label={`${t.common.remove} ${label}`} onClick={() => set("variants", draft.variants.filter((_, k) => k !== i))}>
                          {t.common.remove}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        ) : (
          <p className="text-sm text-fg-muted">{t.product.noVariants}</p>
        )}
      </CardBody>
    </Card>
  );
}

function ImagesCard({ ui, images, onChange }: { ui: CommerceUi; images: ImageDraft[]; onChange: (v: ImageDraft[]) => void }) {
  const { t } = ui;
  const [picking, setPicking] = React.useState(false);
  const [assets, setAssets] = React.useState<MediaAsset[] | null>(null);
  const [error, setError] = React.useState<unknown>(null);
  const open = async () => {
    setPicking(true);
    try {
      setAssets((await ui.client.media.list({ type: "image", limit: 60 })).items);
    } catch (e) {
      setError(e);
      setAssets([]);
    }
  };
  const altText = (a: ImageDraft) => (typeof a.alt === "string" ? a.alt : (a.alt?.[ui.locale] ?? Object.values(a.alt ?? {})[0] ?? ""));
  return (
    <Card>
      <CardHeader title={t.product.images} action={<Button size="sm" variant="secondary" onClick={open}>{t.product.addImage}</Button>} />
      <CardBody className="grid gap-4">
        {images.length ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
            {images.map((img, i) => (
              <li key={i} className="grid gap-2">
                <img src={"src" in img ? img.src : img.preview} alt="" className="aspect-square w-full rounded-ui-sm bg-selected object-cover" />
                <Input aria-label={`${t.product.imageAlt} ${i + 1}`} value={altText(img)} placeholder={t.product.imageAlt} onChange={(e) => onChange(images.map((x, k) => (k === i ? { ...x, alt: e.target.value } : x)) as ImageDraft[])} />
                <Button size="xs" variant="ghost" onClick={() => onChange(images.filter((_, k) => k !== i))}>
                  {t.common.remove}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">{t.product.noImages}</p>
        )}
        {picking ? (
          <div className="grid gap-2">
            {assets === null ? (
              <Skeleton className="h-24" />
            ) : assets.length ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2">
                {assets.map((a) => (
                  <li key={a.id}>
                    <button
                      type="button"
                      className="block w-full rounded-ui-sm focus-ring"
                      onClick={() => {
                        onChange([...images, { assetId: a.id, alt: typeof a.alt === "string" ? a.alt : (a.alt?.[ui.locale] ?? ""), preview: a.url }]);
                        setPicking(false);
                      }}
                    >
                      <img src={a.url} alt={typeof a.alt === "string" ? a.alt : (a.alt?.[ui.locale] ?? a.filename)} className="aspect-square w-full rounded-ui-sm object-cover" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState size="sm" title={t.product.noMedia} />
            )}
            <ErrorNote error={error} t={t} />
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

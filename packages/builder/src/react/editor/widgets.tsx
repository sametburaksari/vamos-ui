"use client";
// Extra SchemaForm widgets the site blocks ask for (`f.*({ widget })`) plus the image picker that
// stores an `ImageRef` from the media library.

import * as React from "react";
import type { ImageRef } from "@vamos-ui/react/blocks/schema";
import type { WidgetComponent, WidgetProps } from "@vamos-ui/react/editor";
import { MediaPicker } from "@vamos-ui/react/media";
import { Button, Field, Input, NativeSelect, Switch, Textarea } from "@vamos-ui/react";
import { useEditor } from "./context";
import { assetToImageRef } from "./state/media";
import { IconImage } from "./icons";

const humanize = (s: string) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function enumOptions(schema: WidgetProps["schema"]): string[] {
  const def = (schema as unknown as { _zod?: { def?: { entries?: Record<string, string>; values?: unknown[]; innerType?: unknown } } })._zod?.def;
  if (def?.entries) return Object.values(def.entries);
  if (def?.values) return def.values.map(String);
  if (def?.innerType) return enumOptions(def.innerType as WidgetProps["schema"]);
  return [];
}

/** Link targets: a path or URL. */
function LinkWidget({ id, value, onChange, placeholder, invalid, disabled }: WidgetProps) {
  return <Input id={id} size="sm" inputMode="url" value={typeof value === "string" ? value : ""} placeholder={placeholder ?? "/contact"} invalid={invalid} disabled={disabled} onChange={(e) => onChange(e.target.value || undefined)} />;
}

function CodeWidget({ id, value, onChange, invalid, disabled }: WidgetProps) {
  return <Textarea id={id} rows={6} spellCheck={false} className="font-mono text-xs" value={typeof value === "string" ? value : ""} invalid={invalid} disabled={disabled} onChange={(e) => onChange(e.target.value || undefined)} />;
}

/** Enum as a compact select (the kit's radio cards need thumbnails we do not have here). */
function ChoiceWidget({ id, value, onChange, schema, invalid, disabled }: WidgetProps) {
  const options = enumOptions(schema);
  return <NativeSelect id={id} size="sm" value={typeof value === "string" ? value : ""} invalid={invalid} disabled={disabled} items={options.map((o) => ({ value: o, label: humanize(o) }))} onChange={(e) => onChange(e.target.value)} />;
}

/** `{ base, md, lg }` counts per container width. */
function ResponsiveCountWidget({ id, value, onChange, invalid, disabled }: WidgetProps) {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, number | undefined>;
  const set = (k: string, raw: string) => {
    const next = { ...v, [k]: raw === "" ? undefined : Math.max(1, Math.round(Number(raw))) };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    onChange(Object.keys(next).length ? next : undefined);
  };
  const cells: [string, string][] = [
    ["base", "≥ 0"],
    ["md", "≥ 42rem"],
    ["lg", "≥ 56rem"],
  ];
  return (
    <div id={id} className="vbe-count-grid">
      {cells.map(([k, label]) => (
        <label key={k} className="vbe-count-cell">
          <span>{label}</span>
          <Input size="sm" type="number" min={1} max={12} inputMode="numeric" className="tabular" value={v[k] === undefined ? "" : String(v[k])} invalid={invalid} disabled={disabled} onChange={(e) => set(k, e.target.value)} />
        </label>
      ))}
    </div>
  );
}

/** Alt text of an ImageRef in the edited locale. */
function readAlt(alt: ImageRef["alt"], locale: string): string {
  if (typeof alt === "string") return alt;
  if (alt && typeof alt === "object") return (alt as Record<string, string>)[locale] ?? "";
  return "";
}
function writeAlt(alt: ImageRef["alt"], text: string, locale: string, defaultLocale: string): ImageRef["alt"] {
  if (alt && typeof alt === "object") return { ...(alt as Record<string, string>), [locale]: text };
  if (locale !== defaultLocale && typeof alt === "string" && alt) return { [defaultLocale]: alt, [locale]: text };
  return text;
}

/** Image field: pick from the media library, alt text per use, decorative switch. */
export function ImagePickerField({ value, onChange, disabled, locale, id }: { value: ImageRef | undefined; onChange: (v: ImageRef | undefined) => void; disabled?: boolean; locale: string; id?: string }) {
  const { media, t, defaultLocale } = useEditor();
  const [open, setOpen] = React.useState(false);
  const [problem, setProblem] = React.useState<string | null>(null);
  const alt = readAlt(value?.alt, locale);
  return (
    <div className="vbe-image-field" id={id}>
      <div className="vbe-image-preview" data-empty={value ? undefined : ""}>
        {value ? <img src={value.src} alt="" /> : <IconImage width={22} height={22} />}
      </div>
      <div className="vbe-image-actions">
        <MediaPicker
          adapter={media}
          accept="image/*"
          open={open}
          onOpenChange={setOpen}
          title={t("chooseImage")}
          onSelect={([asset]) => {
            if (!asset) return;
            const ref = assetToImageRef(asset, value);
            if (!ref) return setProblem(t("imageNeedsSize"));
            setProblem(null);
            onChange(ref);
          }}
        />
        <Button size="xs" variant="secondary" disabled={disabled} onClick={() => setOpen(true)}>
          {value ? t("replaceImage") : t("chooseImage")}
        </Button>
        {value ? (
          <Button size="xs" variant="ghost" disabled={disabled} onClick={() => onChange(undefined)}>
            {t("removeImage")}
          </Button>
        ) : null}
      </div>
      {problem ? (
        <p className="text-xs text-danger" role="alert">
          {problem}
        </p>
      ) : null}
      {value ? (
        <>
          <Field label={t("imageAlt")}>
            <Input size="sm" value={alt} disabled={disabled || !!value.decorative} onChange={(e) => onChange({ ...value, alt: writeAlt(value.alt, e.target.value, locale, defaultLocale) })} />
          </Field>
          <Field orientation="horizontal" label={t("imageDecorative")}>
            <Switch size="sm" checked={!!value.decorative} disabled={disabled} onCheckedChange={(c) => onChange(c ? { ...value, decorative: true } : (({ decorative: _d, ...rest }) => rest)(value))} />
          </Field>
        </>
      ) : null}
    </div>
  );
}

function ImageWidget({ id, value, onChange, disabled, locale }: WidgetProps) {
  return <ImagePickerField id={id} value={(value as ImageRef | undefined) ?? undefined} onChange={onChange} disabled={disabled} locale={locale} />;
}

/** Widgets passed to every SchemaForm in the inspector. */
export const editorWidgets: Record<string, WidgetComponent> = {
  link: LinkWidget,
  code: CodeWidget,
  "radio-cards": ChoiceWidget,
  "responsive-count": ResponsiveCountWidget,
  /** Every `f.image()` field (SchemaForm uses `widgets.image` for nested images too). */
  image: ImageWidget,
  "vbe-image": ImageWidget,
};

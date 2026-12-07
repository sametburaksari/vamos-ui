"use client";
// Right panel: settings of the selected block in three tabs — Content (SchemaForm from the block
// schema + variant picker), Style (BlockTheme axes) and Advanced (anchor, visibility, schedule).

import * as React from "react";
import { ACCENTS, getFieldMeta, inlineToText } from "@vamos-ui/react/blocks/schema";
import type { BlockNode, BlockTheme, ImageRef, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { BlockEditor, SchemaForm, type SchemaFieldHints } from "@vamos-ui/react/editor";
import { Button, DateTimePicker, EmptyState, Field, Input, NativeSelect, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea, ToggleGroup, ToggleGroupItem } from "@vamos-ui/react";
import { GLOBAL_SECTION_TYPE, findNode } from "../../doc/ops";
import { useEditor, useEditorState } from "./context";
import { useTypeTitle } from "./canvas";
import { defOf, nodeLabel } from "./state/blocks";
import { localizeEdit } from "./state/localize";
import { isoToLocal, localToIso } from "./state/page-meta";
import { cleanAnchor, isRichTextType, mergeEditedText, textNodeToDoc, textToInline } from "./state/text";
import type { InspectorTab } from "./state/store";
import { editorWidgets, ImagePickerField } from "./widgets";
import { iconForType } from "./icons";

export function Inspector() {
  const { t, store } = useEditor();
  const selectedId = useEditorState((s) => s.selectedId);
  const doc = useEditorState((s) => s.doc);
  const tab = useEditorState((s) => s.inspectorTab);
  const node = selectedId ? (findNode(doc, selectedId)?.node ?? null) : null;
  const ref = React.useRef<HTMLDivElement>(null);

  // Double-click in the canvas focuses the first field.
  React.useEffect(() => {
    const focus = () => requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>("input:not([type=hidden]),textarea,select,[contenteditable=true]")?.focus());
    window.addEventListener("vbe:focus-inspector", focus);
    return () => window.removeEventListener("vbe:focus-inspector", focus);
  }, []);

  if (!node) {
    return (
      <aside className="vbe-inspector" aria-label={t("inspector")}>
        <EmptyState size="sm" className="vbe-inspector-empty" title={t("noSelection")} description={t("noSelectionHint")} />
      </aside>
    );
  }

  return (
    <aside className="vbe-inspector" aria-label={t("inspector")} ref={ref}>
      <InspectorHeader node={node} />
      <Tabs value={tab} onValueChange={(v) => store.setInspectorTab(v as InspectorTab)} className="vbe-inspector-tabs">
        <TabsList fill size="sm" className="vbe-inspector-tablist">
          <TabsTrigger value="content">{t("tabContent")}</TabsTrigger>
          <TabsTrigger value="style">{t("tabStyle")}</TabsTrigger>
          <TabsTrigger value="advanced">{t("tabAdvanced")}</TabsTrigger>
        </TabsList>
        <div className="vbe-inspector-body" onBlur={() => store.seal()}>
          <TabsContent value="content">
            <ContentTab node={node} />
          </TabsContent>
          <TabsContent value="style">
            <StyleTab node={node} />
          </TabsContent>
          <TabsContent value="advanced">
            <AdvancedTab node={node} />
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}

function InspectorHeader({ node }: { node: BlockNode }) {
  const { registry } = useEditor();
  const typeTitle = useTypeTitle();
  const def = defOf(registry, node.type);
  const Icon = iconForType(node.type, def?.category);
  return (
    <header className="vbe-inspector-head">
      <span className="vbe-inspector-icon" aria-hidden>
        <Icon />
      </span>
      <div className="min-w-0">
        <h2 className="truncate text-sm font-semibold text-fg">{nodeLabel(registry, node, typeTitle)}</h2>
        <p className="truncate font-mono text-[10.5px] uppercase tracking-[0.08em] text-fg-subtle">
          {node.type}
          {def ? ` · v${def.version}` : ""}
        </p>
      </div>
    </header>
  );
}

// ---------------------------------------------------------------------------------------------
// Content

function ContentTab({ node }: { node: BlockNode }) {
  const { registry, t, store, can, defaultLocale, actions } = useEditor();
  const contentLocale = useEditorState((s) => s.contentLocale);
  const def = registry.get(node.type);

  if (node.type === GLOBAL_SECTION_TYPE) {
    return (
      <div className="vbe-section-stack">
        <p className="text-sm text-fg-muted">{t("globalSectionHint")}</p>
        <Button size="sm" variant="secondary" disabled={!can.write} onClick={() => void actions.unlinkSection(node.id)}>
          {t("insertCopy")}
        </Button>
      </div>
    );
  }
  if (!def) {
    if (["heading", "paragraph", "list", "list-item", "quote", "code", "divider"].includes(node.type)) return <CoreTextForm node={node} />;
    return (
      <div className="vbe-section-stack">
        <p className="text-sm font-medium text-fg">{t("unknownBlock", { type: node.type })}</p>
        <p className="text-xs text-fg-muted">{t("unknownBlockHint")}</p>
        <pre className="vbe-json">{JSON.stringify(node.props ?? {}, null, 2)}</pre>
      </div>
    );
  }

  const props = (node.props ?? {}) as Record<string, unknown>;
  const variant = node.variant ?? def.defaultVariant ?? def.variants?.[0];
  const parsed = def.schema.safeParse(props);
  const variants = def.variants ?? [];
  const hints: SchemaFieldHints = { ...(def.fields as SchemaFieldHints | undefined) };
  // Top-level images get the media library picker.
  for (const [k, s] of Object.entries((def.schema as unknown as { shape: Record<string, Parameters<typeof getFieldMeta>[0]> }).shape ?? {})) {
    if (getFieldMeta(s)?.field === "image" && !hints[k]?.widget) hints[k] = { ...hints[k], widget: "vbe-image" };
  }

  return (
    <div className="vbe-section-stack">
      {variants.length > 1 ? (
        <Field label={t("variant")}>
          {variants.length <= 3 ? (
            <ToggleGroup aria-label={t("variant")} size="sm" block value={variant} disabled={!can.write} onValueChange={(v) => v && store.setVariant(node.id, v)}>
              {variants.map((v) => (
                <ToggleGroupItem key={v} value={v}>
                  {def.variantMeta?.[v]?.label ?? v}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : (
            <NativeSelect size="sm" value={variant} disabled={!can.write} items={variants.map((v) => ({ value: v, label: def.variantMeta?.[v]?.label ?? v }))} onChange={(e) => store.setVariant(node.id, e.target.value)} />
          )}
        </Field>
      ) : null}
      {def.description ? <p className="text-xs text-fg-muted">{def.description}</p> : null}
      <SchemaForm
        key={node.id}
        schema={def.schema}
        value={props}
        fields={hints}
        widgets={editorWidgets}
        errors={parsed.success ? null : parsed.error.issues}
        variant={variant}
        locale={contentLocale}
        disabled={!can.write}
        onChange={(next) => {
          const cur = (findNode(store.getState().doc, node.id)?.node.props ?? {}) as Record<string, unknown>;
          store.setProps(node.id, localizeEdit(def.schema, cur, next, contentLocale, defaultLocale));
        }}
      />
    </div>
  );
}

/** Heading / paragraph / list / list item / quote: the kit's rich-text editor (bold, italic, links… kept). */
function RichTextField({ node }: { node: BlockNode }) {
  const { t, store, can } = useEditor();
  // The doc the editor last emitted and the node it produced in the store. While the store still
  // holds that node, hand the editor its own doc back so it is not reset while typing (it may hold
  // several paragraphs that the node folds into line breaks).
  const emitted = React.useRef<{ node: BlockNode; doc: VamosDoc } | null>(null);
  const value = React.useMemo(() => (emitted.current?.node === node ? emitted.current.doc : textNodeToDoc(node)), [node]);
  return (
    <Field label={t("textContent")}>
      <BlockEditor
        variant="rich-text"
        size="sm"
        minHeight={node.type === "heading" ? "2.75rem" : "6rem"}
        maxHeight="20rem"
        aria-label={t("textContent")}
        value={value}
        readOnly={!can.write}
        allowedBlocks={["paragraph", "heading", "list", "quote"]}
        onChange={(doc) => {
          const cur = findNode(store.getState().doc, node.id)?.node;
          if (!cur) return;
          const r = store.setTextBlock(node.id, mergeEditedText(cur, doc.blocks));
          const next = r.ok ? findNode(store.getState().doc, node.id)?.node : undefined;
          emitted.current = next ? { node: next, doc } : null;
        }}
      />
    </Field>
  );
}

/** Heading / paragraph / list / list item / quote / code / divider: the text + the few props they have. */
function CoreTextForm({ node }: { node: BlockNode }) {
  const { t, store, can } = useEditor();
  const text = inlineToText(node.content);
  const props = (node.props ?? {}) as { level?: number; ordered?: boolean; cite?: string; language?: string };
  const setText = (value: string) => store.setText(node.id, textToInline(value));
  return (
    <div className="vbe-section-stack">
      {node.type === "heading" ? (
        <Field label={t("headingLevel")}>
          <ToggleGroup aria-label={t("headingLevel")} size="sm" block value={String(props.level ?? 2)} disabled={!can.write} onValueChange={(v) => v && store.patchProps(node.id, { level: Number(v) })}>
            {["1", "2", "3", "4"].map((l) => (
              <ToggleGroupItem key={l} value={l}>
                H{l}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Field>
      ) : null}
      {node.type === "list" ? (
        <Field orientation="horizontal" label={t("listOrdered")}>
          <Switch size="sm" checked={!!props.ordered} disabled={!can.write} onCheckedChange={(c) => store.patchProps(node.id, { ordered: c })} />
        </Field>
      ) : null}
      {isRichTextType(node.type) ? <RichTextField key={node.id} node={node} /> : null}
      {node.type === "code" ? (
        <Field label={t("textContent")}>
          <Textarea rows={5} value={text} disabled={!can.write} className="font-mono text-xs" onChange={(e) => setText(e.target.value)} />
        </Field>
      ) : null}
      {node.type === "quote" ? (
        <Field label={t("quoteCite")}>
          <Input size="sm" value={props.cite ?? ""} disabled={!can.write} onChange={(e) => store.patchProps(node.id, { cite: e.target.value || undefined }, `${node.id}:cite`)} />
        </Field>
      ) : null}
      {node.type === "code" ? (
        <Field label={t("codeLanguage")}>
          <Input size="sm" value={props.language ?? ""} disabled={!can.write} onChange={(e) => store.patchProps(node.id, { language: e.target.value || undefined }, `${node.id}:lang`)} />
        </Field>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Style

type Opt = { value: string; label: string };

function Choice({ label, value, options, onChange, disabled }: { label: string; value: string; options: Opt[]; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <Field label={label}>
      {options.length <= 3 ? (
        <ToggleGroup aria-label={label} size="sm" block value={value} disabled={disabled} onValueChange={(v) => v && onChange(v)}>
          {options.map((o) => (
            <ToggleGroupItem key={o.value} value={o.value}>
              {o.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      ) : (
        <NativeSelect size="sm" value={value} disabled={disabled} items={options} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}

function StyleTab({ node }: { node: BlockNode }) {
  const { registry, t, store, can } = useEditor();
  const contentLocale = useEditorState((s) => s.contentLocale);
  const error = useEditorState((s) => s.error);
  const def = defOf(registry, node.type);
  const [pendingMedia, setPendingMedia] = React.useState(false);
  if (def?.supports.theme === false || node.type === GLOBAL_SECTION_TYPE || !def) return <p className="vbe-muted-note">{t("noStyle")}</p>;
  const theme: BlockTheme = node.theme ?? {};
  const set = (patch: Partial<BlockTheme>) => {
    const next: BlockTheme = { ...theme, ...patch };
    for (const k of Object.keys(next) as (keyof BlockTheme)[]) if (next[k] === undefined) delete next[k];
    store.setTheme(node.id, Object.keys(next).length ? next : undefined);
  };
  const opts = (prefix: string, values: readonly string[]): Opt[] => values.map((v) => ({ value: v, label: t(`${prefix}_${v}` as "mode_light") }));
  const builtIn = (ACCENTS as readonly string[]).includes(theme.accent ?? "");
  const accentValue = !theme.accent ? "inherit" : builtIn ? theme.accent : "custom";
  const surface = pendingMedia ? "media" : (theme.surface ?? "inherit");

  return (
    <div className="vbe-section-stack">
      <Choice
        label={t("themeSurface")}
        value={surface}
        disabled={!can.write}
        options={opts("surface", ["inherit", "scene", "surface", "surface-2", "accent", "media"])}
        onChange={(v) => {
          if (v === "media" && !theme.background) return setPendingMedia(true);
          setPendingMedia(false);
          set({ surface: v === "inherit" ? undefined : (v as BlockTheme["surface"]) });
        }}
      />
      {surface === "media" ? (
        <Field label={t("themeBackground")} hint={t("themeBackgroundHint")}>
          <ImagePickerField
            value={theme.background}
            locale={contentLocale}
            disabled={!can.write}
            onChange={(img?: ImageRef) => {
              setPendingMedia(false);
              if (img) set({ surface: "media", background: img });
              else set({ surface: undefined, background: undefined });
            }}
          />
        </Field>
      ) : null}
      <Choice label={t("themeMode")} value={theme.mode ?? "inherit"} disabled={!can.write} options={opts("mode", ["inherit", "light", "dark"])} onChange={(v) => set({ mode: v === "inherit" ? undefined : (v as BlockTheme["mode"]) })} />
      <Field label={t("themeAccent")}>
        <NativeSelect
          size="sm"
          value={accentValue}
          disabled={!can.write}
          items={[{ value: "inherit", label: t("accent_inherit") }, ...ACCENTS.map((a) => ({ value: a, label: a.charAt(0).toUpperCase() + a.slice(1) })), { value: "custom", label: t("accentCustom") }]}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "custom") set({ accent: "oklch(0.62 0.15 160)" });
            else set({ accent: v === "inherit" ? undefined : v });
          }}
        />
      </Field>
      {accentValue === "custom" ? <CustomAccent value={theme.accent!} onCommit={(a) => set({ accent: a })} disabled={!can.write} /> : null}
      <Choice label={t("themeMaterial")} value={theme.material ?? "inherit"} disabled={!can.write} options={opts("material", ["inherit", "solid", "glass"])} onChange={(v) => set({ material: v === "inherit" ? undefined : (v as BlockTheme["material"]) })} />
      <Choice label={t("themeDensity")} value={theme.density ?? "inherit"} disabled={!can.write} options={opts("density", ["inherit", "comfortable", "compact"])} onChange={(v) => set({ density: v === "inherit" ? undefined : (v as BlockTheme["density"]) })} />
      {def.supports.spacing !== false ? (
        <Choice label={t("themeRhythm")} value={theme.rhythm ?? "normal"} disabled={!can.write} options={opts("rhythm", ["tight", "normal", "loose"])} onChange={(v) => set({ rhythm: v === "normal" ? undefined : (v as BlockTheme["rhythm"]) })} />
      ) : null}
      {error && error.code === "invalid_value" ? (
        <p className="text-xs text-danger" role="alert">
          {error.message}
        </p>
      ) : null}
      {node.theme ? (
        <Button size="xs" variant="ghost" className="self-start" disabled={!can.write} onClick={() => store.setTheme(node.id, undefined)}>
          {t("themeReset")}
        </Button>
      ) : null}
    </div>
  );
}

function CustomAccent({ value, onCommit, disabled }: { value: string; onCommit: (v: string) => void; disabled?: boolean }) {
  const { t } = useEditor();
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => setDraft(value), [value]);
  const valid = /^oklch\(\s*[\d.]+%?\s+[\d.]+\s+[\d.]+(deg)?\s*(\/\s*[\d.]+%?\s*)?\)$/.test(draft);
  return (
    <Field label={t("accentCustom")} hint={t("accentCustomHint")}>
      <Input
        size="sm"
        className="font-mono"
        value={draft}
        disabled={disabled}
        invalid={!valid}
        leading={<span className="vbe-swatch" style={{ background: valid ? draft : "transparent" }} aria-hidden />}
        onChange={(e) => {
          setDraft(e.target.value);
          if (/^oklch\(\s*[\d.]+%?\s+[\d.]+\s+[\d.]+(deg)?\s*(\/\s*[\d.]+%?\s*)?\)$/.test(e.target.value)) onCommit(e.target.value);
        }}
      />
    </Field>
  );
}

// ---------------------------------------------------------------------------------------------
// Advanced

function AdvancedTab({ node }: { node: BlockNode }) {
  const { registry, t, store, can, uiLocale } = useEditor();
  const error = useEditorState((s) => s.error);
  const def = defOf(registry, node.type);
  const anchorOk = def?.supports.anchor !== false;
  const [anchorError, setAnchorError] = React.useState<string | null>(null);
  const schedule = node.schedule ?? {};
  const setSchedule = (k: "from" | "until", local: string | null) => {
    const iso = localToIso(local);
    const next = { ...schedule, [k]: iso ?? undefined };
    if (!next.from) delete next.from;
    if (!next.until) delete next.until;
    store.setSchedule(node.id, next.from || next.until ? next : undefined);
  };
  return (
    <div className="vbe-section-stack">
      {anchorOk ? (
        <Field label={t("anchor")} hint={node.anchor ? t("anchorHint", { anchor: node.anchor }) : undefined} error={anchorError ?? undefined}>
          <Input
            size="sm"
            addonStart="#"
            value={node.anchor ?? ""}
            disabled={!can.write}
            onChange={(e) => {
              const r = store.setAnchor(node.id, cleanAnchor(e.target.value) || undefined);
              setAnchorError(r.ok ? null : (r.error?.message ?? null));
            }}
          />
        </Field>
      ) : (
        <p className="vbe-muted-note">{t("anchorUnsupported")}</p>
      )}
      <section className="vbe-subsection" aria-label={t("visibility")}>
        <h3 className="vbe-eyebrow">{t("visibility")}</h3>
        <Field orientation="horizontal" label={t("hideBlock")} hint={t("hideBlockHint")}>
          <Switch size="sm" checked={!!node.hidden} disabled={!can.write} onCheckedChange={(c) => store.setHidden(node.id, c)} />
        </Field>
        <p className="text-xs font-medium text-fg">{t("scheduleBlock")}</p>
        <div className="vbe-schedule">
          <Field label={t("scheduleFrom")}>
            <DateTimePicker value={isoToLocal(schedule.from)} onValueChange={(v) => setSchedule("from", v)} disabled={!can.write} />
          </Field>
          <Field label={t("scheduleUntil")}>
            <DateTimePicker value={isoToLocal(schedule.until)} onValueChange={(v) => setSchedule("until", v)} disabled={!can.write} />
          </Field>
        </div>
        {node.schedule ? (
          <Button size="xs" variant="ghost" className="self-start" disabled={!can.write} onClick={() => store.setSchedule(node.id, undefined)}>
            {t("scheduleClear")}
          </Button>
        ) : null}
        {error && (error.message.includes("schedule") || error.message.includes("Schedule")) ? (
          <p className="text-xs text-danger" role="alert">
            {error.message}
          </p>
        ) : null}
        <p className="vbe-muted-note">{t("visibilityNote")}</p>
      </section>
      <dl className="vbe-meta-list" lang={uiLocale}>
        <dt>{t("blockType")}</dt>
        <dd className="font-mono">{node.type}</dd>
        <dt>{t("blockId")}</dt>
        <dd className="font-mono">{node.id}</dd>
      </dl>
    </div>
  );
}

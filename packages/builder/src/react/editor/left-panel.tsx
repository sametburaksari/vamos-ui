"use client";
// Left panel: Widgets (inserter), Navigator (block tree), Library (saved sections/templates)
// and Page (title, address, SEO).

import * as React from "react";
import type { BlockNode, SeoMeta } from "@vamos-ui/react/blocks/schema";
import { SortableTree } from "@vamos-ui/react/sortable";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Field,
  IconButton,
  Input,
  Skeleton,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from "@vamos-ui/react";
import { findNode, type ContainerRef } from "../../doc/ops";
import type { LibraryItem } from "../../model/schemas";
import { useEditor, useEditorState } from "./context";
import { useTypeTitle } from "./canvas";
import { canRename, checkPlacement, lineage, newNodeFor, nodeLabel, probeNode, slotNames } from "./state/blocks";
import { groupItems, insertItems, type InsertItem } from "./state/inserter";
import { buildNavTree, checkTreeMove, containerForTreeParent, type NavNode } from "./state/tree";
import { isValidSlug, titleIn, withTitle } from "./state/page-meta";
import type { LeftTab } from "./state/store";
import type { EditorT } from "./i18n";
import { ImagePickerField } from "./widgets";
import { CATEGORY_ICONS, IconBookmark, IconClose, IconEye, IconEyeOff, IconFile, IconGrid, IconLayers, IconMore, IconSearch, iconForType } from "./icons";

export function LeftPanel() {
  const { t, store } = useEditor();
  const tab = useEditorState((s) => s.leftTab);
  return (
    <aside className="vbe-left" aria-label={t("panelWidgets")}>
      <Tabs value={tab} onValueChange={(v) => store.setLeftTab(v as LeftTab)} className="vbe-left-tabs">
        <TabsList fill size="sm" className="vbe-left-tablist">
          <TabsTrigger value="widgets" icon={<IconGrid />}>
            {t("panelWidgets")}
          </TabsTrigger>
          <TabsTrigger value="navigator" icon={<IconLayers />}>
            {t("panelNavigator")}
          </TabsTrigger>
          <TabsTrigger value="library" icon={<IconBookmark />}>
            {t("panelLibrary")}
          </TabsTrigger>
          <TabsTrigger value="page" icon={<IconFile />}>
            {t("panelPage")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="widgets" className="vbe-left-body">
          <WidgetsPanel />
        </TabsContent>
        <TabsContent value="navigator" className="vbe-left-body" data-vbe-keys="">
          <NavigatorPanel />
        </TabsContent>
        <TabsContent value="library" className="vbe-left-body">
          <LibraryPanel />
        </TabsContent>
        <TabsContent value="page" className="vbe-left-body">
          <PagePanel />
        </TabsContent>
      </Tabs>
    </aside>
  );
}

// ---------------------------------------------------------------------------------------------
// Widgets

function coreTitle(t: EditorT) {
  return (type: string) => t(`core_${type}` as "core_heading");
}

function targetDescription(t: EditorT, label: (id: string) => string, container: ContainerRef, index: number | undefined, listLength: number, ids: string[]) {
  if ("region" in container) {
    if (index === undefined || index >= listLength) return t("insertingRegion");
    return t("insertingBefore", { target: label(ids[index]!) });
  }
  if (index === undefined || index >= listLength) return t("insertingInto", { target: label(container.parentId) });
  return t("insertingBefore", { target: label(ids[index]!) });
}

export function WidgetsPanel() {
  const { t, registry, store, actions, can, drag, uiLocale } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const target = useEditorState((s) => s.insertTarget);
  const contentLocale = useEditorState((s) => s.contentLocale);
  const typeTitle = useTypeTitle();
  const [query, setQuery] = React.useState("");
  const items = React.useMemo(() => insertItems(registry, doc, coreTitle(t)), [registry, doc, t]);
  const allow = React.useMemo(() => {
    if (!target) return undefined;
    return (type: string) => checkPlacement(doc, registry, { node: probeNode(type) }, target.container, target.index).ok;
  }, [target, doc, registry]);
  const groups = React.useMemo(() => groupItems(items, { query, allow }), [items, query, allow]);
  const label = (id: string) => {
    const n = findNode(doc, id)?.node;
    return n ? nodeLabel(registry, n, typeTitle) : id;
  };
  const list = target ? (("region" in target.container ? (target.container.region === "body" ? doc.blocks : doc.layout?.[target.container.region]) : findNode(doc, target.container.parentId)?.node.slots?.[target.container.slot]) ?? []) : [];

  const startDrag = (e: React.DragEvent, item: InsertItem) => {
    const node = newNodeFor(registry, item.type, { locale: contentLocale, text: { heading: t("sampleHeading"), paragraph: t("sampleParagraph"), listItem: t("sampleListItem"), quote: t("sampleQuote") } });
    drag.current = { kind: "new", node };
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("text/plain", item.title);
  };

  return (
    <div className="vbe-widgets">
      <Input size="sm" type="search" leading={<IconSearch />} placeholder={t("searchWidgets")} aria-label={t("searchWidgets")} value={query} onChange={(e) => setQuery(e.target.value)} clearable onClear={() => setQuery("")} />
      {target ? (
        <div className="vbe-target-banner" role="status">
          <span className="min-w-0 truncate">{targetDescription(t, label, target.container, target.index, list.length, list.map((n) => n.id))}</span>
          <IconButton size="xs" label={t("cancel")} onClick={() => store.setInsertTarget(null)}>
            <IconClose />
          </IconButton>
        </div>
      ) : (
        <p className="vbe-muted-note">{t("dragHint")}</p>
      )}
      {groups.length === 0 ? <p className="vbe-muted-note">{t("noWidgets", { query })}</p> : null}
      {groups.map((g) => {
        const CatIcon = CATEGORY_ICONS[g.category] ?? IconGrid;
        return (
          <section key={g.category} className="vbe-widget-group" aria-label={t(`cat_${g.category}` as "cat_layout")}>
            <h3 className="vbe-eyebrow">
              <CatIcon width={12} height={12} />
              {t(`cat_${g.category}` as "cat_layout")}
            </h3>
            <ul className="vbe-widget-grid" lang={uiLocale}>
              {g.items.map((item) => {
                const Icon = iconForType(item.type, item.category);
                return (
                  <li key={item.type}>
                    <button
                      type="button"
                      className="vbe-widget"
                      draggable={can.write}
                      disabled={!can.write}
                      title={item.description ?? item.title}
                      aria-label={t("addWidget", { name: item.title })}
                      onDragStart={(e) => startDrag(e, item)}
                      onDragEnd={() => (drag.current = null)}
                      onClick={() => actions.insertType(item.type)}
                    >
                      <Icon width={18} height={18} />
                      <span className="vbe-widget-title">{item.title}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Navigator

function treeIds(nodes: NavNode[], out: string[] = []): string[] {
  for (const n of nodes) {
    if (n.children?.length) {
      out.push(n.id);
      treeIds(n.children, out);
    }
  }
  return out;
}

export function NavigatorPanel() {
  const { t, registry, store, can, actions } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const selectedId = useEditorState((s) => s.selectedId);
  const typeTitle = useTypeTitle();
  const nodes = React.useMemo(
    () =>
      buildNavTree(doc, registry, {
        region: (r) => t(`region_${r}` as "region_body"),
        slot: (_p, s, l) => l ?? s,
        type: typeTitle,
      }),
    [doc, registry, t, typeTitle],
  );
  const [expanded, setExpanded] = React.useState<string[]>(() => treeIds(nodes));
  // Reveal the selection.
  React.useEffect(() => {
    if (!selectedId) return;
    const up = lineage(doc, selectedId).slice(0, -1).map((n) => n.id);
    const loc = findNode(doc, selectedId);
    const extra = [`region:${loc?.region ?? "body"}`, ...up];
    setExpanded((prev) => (extra.every((id) => prev.includes(id)) ? prev : [...new Set([...prev, ...extra])]));
  }, [selectedId, doc]);

  if (!doc.blocks.length && !doc.layout) return <p className="vbe-muted-note">{t("navEmpty")}</p>;

  return (
    <SortableTree<NavNode>
      nodes={nodes}
      aria-label={t("panelNavigator")}
      size="sm"
      indent={14}
      expanded={expanded}
      onExpandedChange={setExpanded}
      selected={selectedId}
      onSelect={(n) => n.kind === "block" && store.select(n.id)}
      disabled={(n) => n.kind !== "block" || !can.write}
      moveMenu={false}
      getLabel={(n) => n.label}
      canDrop={(c) => checkTreeMove(doc, registry, c.id, c.parentId, c.index, t("navTopLevel"))}
      onMove={(e) => {
        const container = containerForTreeParent(doc, registry, e.parentId);
        if (!container) return;
        const r = store.move(e.id, container, e.index);
        if (!r.ok) throw new Error(r.error?.message ?? "move failed");
      }}
      renderItem={(n) => {
        const Icon = n.kind === "block" ? iconForType(n.type ?? "", registry.get(n.type ?? "")?.category) : n.kind === "region" ? IconFile : IconLayers;
        return (
          <span className="vbe-nav-row" data-kind={n.kind} data-hidden={n.hidden ? "" : undefined} onMouseEnter={() => n.kind === "block" && store.hover(n.id)} onMouseLeave={() => store.hover(null)}>
            <Icon width={14} height={14} />
            <span className="truncate">{n.label}</span>
            {n.scheduled ? (
              <Badge size="sm" tone="info">
                {t("scheduledBlock")}
              </Badge>
            ) : null}
          </span>
        );
      }}
      renderActions={(n) => (n.kind === "block" && can.write ? <NavActions node={n} /> : null)}
    />
  );
}

function NavActions({ node }: { node: NavNode }) {
  const { t, store, registry, actions } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const block = findNode(doc, node.id)?.node;
  if (!block) return null;
  const hasSlots = slotNames(registry, block).length > 0;
  return (
    <span className="vbe-nav-actions">
      <IconButton size="xs" label={block.hidden ? t("show") : t("hide")} onClick={() => store.setHidden(block.id, !block.hidden)}>
        {block.hidden ? <IconEyeOff /> : <IconEye />}
      </IconButton>
      <BlockMenu node={block} hasSlots={hasSlots} trigger={<IconButton size="xs" label={t("actions")}><IconMore /></IconButton>} />
    </span>
  );
}

/** The "…" menu of a block (navigator rows). */
export function BlockMenu({ node, hasSlots, trigger }: { node: BlockNode; hasSlots: boolean; trigger: React.ReactElement }) {
  const { t, store, registry, actions, can } = useEditor();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={!can.write || !canRename(registry, node)} onSelect={() => actions.openRename(node.id)}>
          {t("rename")}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => store.duplicate(node.id)}>{t("duplicate")}</DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            store.select(node.id);
            void actions.copy();
          }}
        >
          {t("copy")}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            store.select(node.id);
            void actions.paste();
          }}
        >
          {t("pasteAfter")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => store.wrap(node.id)}>{t("wrap")}</DropdownMenuItem>
        {hasSlots ? <DropdownMenuItem onSelect={() => store.unwrap(node.id)}>{t("unwrap")}</DropdownMenuItem> : null}
        <DropdownMenuItem disabled={!can.library} onSelect={() => actions.openSaveSection(node.id)}>
          {t("saveAsSection")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-danger" onSelect={() => store.remove(node.id)}>
          {t("delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------------------------------------
// Library

export function LibraryPanel() {
  const { t, client, actions, can } = useEditor();
  const [items, setItems] = React.useState<LibraryItem[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const load = React.useCallback(() => {
    setFailed(false);
    client.library.list().then(setItems, () => setFailed(true));
  }, [client]);
  React.useEffect(load, [load]);
  // Reload when a section was saved from the editor.
  React.useEffect(() => {
    window.addEventListener("vbe:library-changed", load);
    return () => window.removeEventListener("vbe:library-changed", load);
  }, [load]);

  if (failed)
    return (
      <div className="vbe-section-stack">
        <p className="vbe-muted-note">{t("libraryLoadFailed")}</p>
        <Button size="xs" variant="secondary" className="self-start" onClick={load}>
          {t("retry")}
        </Button>
      </div>
    );
  if (!items)
    return (
      <div className="vbe-section-stack" aria-busy>
        <Skeleton className="h-14" />
        <Skeleton className="h-14" />
      </div>
    );
  if (!items.length) return <p className="vbe-muted-note">{t("libraryEmpty")}</p>;
  const sections = items.filter((i) => i.kind === "section");
  const templates = items.filter((i) => i.kind === "template");
  const list = (title: string, rows: LibraryItem[]) =>
    rows.length ? (
      <section className="vbe-widget-group" aria-label={title}>
        <h3 className="vbe-eyebrow">{title}</h3>
        <ul className="vbe-library-list">
          {rows.map((item) => (
            <li key={item.id} className="vbe-library-item">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-fg">{item.name}</p>
                <p className="truncate text-xs text-fg-muted">
                  {[item.category, `${item.blocks.length} blocks`].filter(Boolean).join(" · ")}
                  {item.global ? (
                    <Badge size="sm" className="ms-1.5">
                      {t("globalSection")}
                    </Badge>
                  ) : null}
                </p>
              </div>
              <div className="vbe-library-actions">
                <Button size="xs" variant="secondary" disabled={!can.write} onClick={() => void actions.insertLibrary(item, "copy")}>
                  {t("insertCopy")}
                </Button>
                {item.global ? (
                  <Button size="xs" variant="ghost" disabled={!can.write} title={t("linkedHint")} onClick={() => void actions.insertLibrary(item, "linked")}>
                    {t("insertLinked")}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      </section>
    ) : null;
  return (
    <div className="vbe-section-stack">
      {list(t("librarySections"), sections)}
      {list(t("libraryTemplates"), templates)}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Page

const localized = (v: unknown, locale: string): string => (typeof v === "string" ? v : v && typeof v === "object" ? ((v as Record<string, string>)[locale] ?? "") : "");
function writeLocalized(prev: unknown, value: string, locale: string, locales: readonly string[], defaultLocale: string): string | Record<string, string> | undefined {
  if (prev && typeof prev === "object") {
    const next = { ...(prev as Record<string, string>), [locale]: value };
    if (!value) delete next[locale];
    return Object.keys(next).length ? next : undefined;
  }
  if (locales.length > 1 && locale !== defaultLocale && typeof prev === "string" && prev) return { [defaultLocale]: prev, ...(value ? { [locale]: value } : {}) };
  return value || undefined;
}

export function PagePanel() {
  const { t, page, store, actions, can, locales, defaultLocale } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const contentLocale = useEditorState((s) => s.contentLocale);
  const [title, setTitle] = React.useState(() => titleIn(page.title, contentLocale, defaultLocale));
  const [slug, setSlug] = React.useState(() => page.slugs[contentLocale] ?? "");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    setTitle(titleIn(page.title, contentLocale, defaultLocale));
    setSlug(page.slugs[contentLocale] ?? "");
  }, [page, contentLocale, defaultLocale]);
  const slugOk = isValidSlug(slug);
  const metaChanged = title.trim() !== titleIn(page.title, contentLocale, defaultLocale) || slug !== (page.slugs[contentLocale] ?? "");
  const seo: SeoMeta = doc.seo ?? {};
  const setSeo = (patch: Partial<SeoMeta>) => {
    const next: SeoMeta = { ...seo, ...patch };
    for (const k of Object.keys(next) as (keyof SeoMeta)[]) if (next[k] === undefined || next[k] === false || next[k] === "") delete next[k];
    store.setSeo(next);
  };
  const locField = (k: "title" | "description", value: string) => setSeo({ [k]: writeLocalized(seo[k], value, contentLocale, locales, defaultLocale) });

  return (
    <form
      className="vbe-section-stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!slugOk || !title.trim() || !metaChanged) return;
        setBusy(true);
        await actions.updatePageMeta({ title: withTitle(page.title, contentLocale, title.trim(), locales), slugs: { ...page.slugs, [contentLocale]: slug } });
        setBusy(false);
      }}
    >
      <Field label={t("pageTitle")} required>
        <Input size="sm" value={title} disabled={!can.write} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label={t("pageSlug")} hint={t("pageSlugHint")} error={slugOk ? undefined : t("pageSlugInvalid")}>
        <Input size="sm" addonStart="/" value={slug} disabled={!can.write} invalid={!slugOk} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
      </Field>
      <Button size="xs" type="submit" variant="secondary" className="self-start" disabled={!can.write || !metaChanged || !slugOk || !title.trim()} loading={busy}>
        {t("pageSaveMeta")}
      </Button>
      <section className="vbe-subsection" aria-label={t("seo")}>
        <h3 className="vbe-eyebrow">{t("seo")}</h3>
        <Field label={t("seoTitle")} hint={t("seoTitleHint")}>
          <Input size="sm" maxLength={120} showCount value={localized(seo.title, contentLocale)} disabled={!can.write} onChange={(e) => locField("title", e.target.value)} />
        </Field>
        <Field label={t("seoDescription")} hint={t("seoDescriptionHint")}>
          <Textarea rows={3} maxLength={320} value={localized(seo.description, contentLocale)} disabled={!can.write} onChange={(e) => locField("description", e.target.value)} />
        </Field>
        <Field label={t("seoImage")}>
          <ImagePickerField value={seo.image} locale={contentLocale} disabled={!can.write} onChange={(img) => setSeo({ image: img })} />
        </Field>
        <Field label={t("seoCanonical")}>
          <Input size="sm" inputMode="url" value={seo.canonical ?? ""} disabled={!can.write} placeholder="https://" onChange={(e) => setSeo({ canonical: e.target.value || undefined })} />
        </Field>
        <Field orientation="horizontal" label={t("seoNoindex")}>
          <Switch size="sm" checked={!!seo.noindex} disabled={!can.write} onCheckedChange={(c) => setSeo({ noindex: c || undefined })} />
        </Field>
      </section>
    </form>
  );
}

"use client";
// The canvas: the page rendered with the site's own registry (`renderDoc(…, { editMode: true })`)
// inside an iframe, so the site CSS, container queries and theme axes behave exactly like the
// public page. React renders into the iframe body through a portal (same tree, same context);
// the parent's stylesheets are cloned into the iframe head and kept in sync.
//
// Editing chrome (hover outline, selection, toolbar, insertion points, drop indicator) is drawn
// in an overlay inside the iframe in document coordinates, so it scrolls with the page.
// Drag & drop is native HTML5 DnD (it crosses the iframe boundary without extra plumbing); where
// a drop lands is decided by the layout-free `resolveDrop` (state/drop.ts).

import * as React from "react";
import { createPortal } from "react-dom";
import { siteLabelsFor } from "@vamos-ui/react/blocks";
import { renderDoc } from "@vamos-ui/react/render";
import { defineBlock, z } from "@vamos-ui/react/blocks/schema";
import type { AnyBlockDefinition, BlockRegistry, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { cn } from "@vamos-ui/react";
import { GLOBAL_SECTION_TYPE, findNode, getContainer, mapNode, walkDoc, type ContainerRef } from "../../doc/ops";
import { useEditor, useEditorState, type DragState } from "./context";
import { checkPlacement, lineage, nodeLabel, slotNames } from "./state/blocks";
import { resolveDrop, unionRect, type DragPayload, type HitBox, type Rect } from "./state/drop";
import { DEVICE_WIDTHS } from "./state/store";
import { applyHtmlTheme, htmlThemeAttrs } from "./state/theme";
import { useEditorKeys } from "./keys";
import { IconArrowDown, IconArrowUp, IconBookmark, IconCopy, IconCornerUp, IconGrip, IconPlus, IconTrash } from "./icons";

// ---------------------------------------------------------------------------------------------
// Linked sections in the canvas

/** Canvas-only type the editor renders `global-section` nodes as (keeps the node id). */
export const CANVAS_GLOBAL_TYPE = "editor-global-section";

/** Swaps `global-section` nodes for the canvas type (their `ref` prop would clash with React's `ref`). */
export function canvasDoc(doc: VamosDoc): VamosDoc {
  let out = doc;
  walkDoc(doc, ({ node }) => {
    if (node.type === GLOBAL_SECTION_TYPE) {
      const sectionId = typeof node.props?.ref === "string" ? node.props.ref : "";
      out = mapNode(out, node.id, (n) => ({ id: n.id, type: CANVAS_GLOBAL_TYPE, props: { sectionId }, ...(n.hidden ? { hidden: true } : {}) }));
    }
  });
  return out;
}

function GlobalSectionView({ sectionId, id }: { sectionId: string; id: string }) {
  const { library, registry, t, components } = useEditor();
  const contentLocale = useEditorState((s) => s.contentLocale);
  const item = library.get(sectionId);
  React.useEffect(() => {
    if (item === undefined) library.load(sectionId);
  }, [item, library, sectionId]);
  return (
    <div className="vbe-global" data-vbe-global={id}>
      <span className="vbe-global-tag">
        <IconBookmark width={12} height={12} />
        {item ? item.name : t("globalSection")}
      </span>
      {item === null ? (
        <p className="vbe-global-missing">{t("globalSectionMissing")}</p>
      ) : item ? (
        <div className="vbe-global-body">{renderDoc({ version: 1, blocks: item.blocks }, { registry, locale: contentLocale, labels: siteLabelsFor(contentLocale), components, jsonLd: false, dev: true })}</div>
      ) : (
        <div className="vbe-global-loading" />
      )}
    </div>
  );
}

const canvasRegistries = new WeakMap<BlockRegistry, BlockRegistry>();
/** The site registry plus the canvas view of linked sections. */
export function canvasRegistry(registry: BlockRegistry): BlockRegistry {
  let r = canvasRegistries.get(registry);
  if (!r) {
    const def = defineBlock({
      type: CANVAS_GLOBAL_TYPE,
      version: 1,
      title: "Linked section",
      category: "layout",
      schema: z.object({ sectionId: z.string() }),
      supports: { anchor: false, theme: false, spacing: false },
      component: GlobalSectionView as never,
    }) as unknown as AnyBlockDefinition;
    r = registry.extend([def], { override: true });
    canvasRegistries.set(registry, r);
  }
  return r;
}

// ---------------------------------------------------------------------------------------------
// Measuring (DOM; the decisions live in state/drop.ts)

const BLOCK_SEL = "[data-block-id]";

function docRect(el: Element): Rect | null {
  const view = el.ownerDocument.defaultView;
  if (view && view.getComputedStyle(el).display === "contents") return unionRect([...el.children].map(docRect).filter((r): r is Rect => !!r));
  const r = el.getBoundingClientRect();
  if (!r.width && !r.height) return null;
  return { x: r.left + (view?.scrollX ?? 0), y: r.top + (view?.scrollY ?? 0), width: r.width, height: r.height };
}

/** The flow direction of the list a block sits in: rows/columns/grids lay out horizontally. */
function axisOf(el: Element): "x" | "y" {
  let cur = el.parentElement;
  while (cur && !cur.matches(BLOCK_SEL)) {
    const layout = cur.getAttribute("data-layout");
    if (layout) return layout === "row" || layout === "columns" || layout === "grid" ? "x" : "y";
    cur = cur.parentElement;
  }
  return "y";
}

function blockEl(root: Document, id: string): Element | null {
  return root.querySelector(`[data-block-id="${id}"]`);
}

function hitChain(from: Element | null): HitBox[] {
  const out: HitBox[] = [];
  let el = from?.closest(BLOCK_SEL) ?? null;
  while (el) {
    const id = el.getAttribute("data-block-id");
    const rect = docRect(el);
    if (id && rect) out.push({ id, rect, axis: axisOf(el) });
    el = el.parentElement?.closest(BLOCK_SEL) ?? null;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Canvas (parent side)

export function Canvas() {
  const { t, site, store } = useEditor();
  const device = useEditorState((s) => s.device);
  const zoom = useEditorState((s) => s.zoom);
  const viewport = React.useRef<HTMLDivElement>(null);
  const frame = React.useRef<HTMLIFrameElement>(null);
  const [size, setSize] = React.useState({ width: 1200, height: 800 });
  const [mount, setMount] = React.useState<HTMLElement | null>(null);

  React.useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width && r.height) setSize((s) => (Math.abs(s.width - r.width) < 1 && Math.abs(s.height - r.height) < 1 ? s : { width: r.width, height: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Iframe document: wait for the srcdoc, then mirror styles and theme.
  const attach = React.useCallback(() => {
    const d = frame.current?.contentDocument;
    if (!d?.body) return;
    if (!d.body.querySelector(":scope > .vbe-root")) {
      const root = d.createElement("div");
      root.className = "vbe-root";
      d.body.appendChild(root);
      d.body.classList.add("vbe-canvas-body");
      setMount(root);
    } else setMount(d.body.querySelector<HTMLElement>(":scope > .vbe-root"));
  }, []);
  React.useEffect(() => {
    if (frame.current?.contentDocument?.readyState === "complete") attach();
  }, [attach]);

  useMirroredStyles(frame, mount);
  useCanvasTheme(frame, mount, site?.theme);

  const pad = 24;
  const avail = Math.max(320, size.width - pad * 2);
  const deviceWidth = DEVICE_WIDTHS[device] ?? avail;
  const scale = zoom === "fit" ? Math.min(1, avail / deviceWidth) : zoom;
  const frameHeight = Math.max(200, (size.height - pad * 2) / scale);

  return (
    <div className="vbe-canvas" data-device={device}>
      <div ref={viewport} className="vbe-viewport" onPointerDown={(e) => e.target === e.currentTarget && store.select(null)}>
        <div className="vbe-stage" style={{ width: deviceWidth * scale, height: frameHeight * scale }}>
          <iframe
            ref={frame}
            title={t("canvas")}
            className="vbe-frame"
            srcDoc="<!doctype html><html><head><meta charset='utf-8'></head><body></body></html>"
            onLoad={attach}
            style={{ width: deviceWidth, height: frameHeight, transform: scale === 1 ? undefined : `scale(${scale})` }}
          />
        </div>
      </div>
      <CanvasStatus />
      {mount ? createPortal(<CanvasContent root={mount} />, mount) : null}
    </div>
  );
}

/** Clones the admin's stylesheets into the iframe and keeps them in sync (HMR, lazy CSS). */
function useMirroredStyles(frame: React.RefObject<HTMLIFrameElement | null>, mount: HTMLElement | null) {
  React.useEffect(() => {
    const d = frame.current?.contentDocument;
    if (!mount || !d) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      d.head.querySelectorAll("[data-vbe-style]").forEach((n) => n.remove());
      document.head.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => {
        const c = n.cloneNode(true) as HTMLElement;
        c.setAttribute("data-vbe-style", "");
        d.head.appendChild(c);
      });
    };
    sync();
    const mo = new MutationObserver(() => {
      if (!raf) raf = requestAnimationFrame(sync);
    });
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      mo.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [frame, mount]);
}

/** Site theme axes on the iframe `<html>`; `mode: system` follows the admin's scheme. */
function useCanvasTheme(frame: React.RefObject<HTMLIFrameElement | null>, mount: HTMLElement | null, theme: Parameters<typeof htmlThemeAttrs>[0]) {
  React.useEffect(() => {
    const d = frame.current?.contentDocument;
    if (!mount || !d) return;
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const apply = () => applyHtmlTheme(d.documentElement, htmlThemeAttrs(theme, document.documentElement.classList.contains("dark") || !!mq?.matches));
    apply();
    const mo = new MutationObserver(apply);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    mq?.addEventListener?.("change", apply);
    return () => {
      mo.disconnect();
      mq?.removeEventListener?.("change", apply);
    };
  }, [frame, mount, theme]);
}

/** Breadcrumb of the selection under the canvas. */
function CanvasStatus() {
  const { store, registry, t } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const selectedId = useEditorState((s) => s.selectedId);
  const chain = selectedId ? lineage(doc, selectedId) : [];
  const typeTitle = useTypeTitle();
  return (
    <nav className="vbe-status" aria-label={t("breadcrumb")}>
      <ol>
        <li>
          <button type="button" className="vbe-crumb" onClick={() => store.select(null)}>
            {t("region_body")}
          </button>
        </li>
        {chain.map((n, i) => (
          <li key={n.id}>
            <span aria-hidden className="vbe-crumb-sep">
              /
            </span>
            <button type="button" className="vbe-crumb" aria-current={i === chain.length - 1 ? "true" : undefined} onClick={() => store.select(n.id)}>
              {nodeLabel(registry, n, typeTitle)}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Localized titles for core text types and linked sections. */
export function useTypeTitle(): (type: string) => string | undefined {
  const { t } = useEditor();
  return React.useCallback(
    (type: string) => {
      switch (type) {
        case "heading":
        case "paragraph":
        case "list":
        case "quote":
        case "divider":
        case "code":
          return t(`core_${type}` as "core_heading");
        case "list-item":
          return t("core_list_item");
        case GLOBAL_SECTION_TYPE:
        case CANVAS_GLOBAL_TYPE:
          return t("globalSection");
        default:
          return undefined;
      }
    },
    [t],
  );
}

// ---------------------------------------------------------------------------------------------
// Inside the iframe

interface Boxes {
  hover: (Rect & { label: string }) | null;
  selected: (Rect & { label: string }) | null;
  target: (Rect & { kind: "line-x" | "line-y" | "box" }) | null;
}

function CanvasContent({ root }: { root: HTMLElement }) {
  const ctx = useEditor();
  const { store, registry, components, site, t, drag } = ctx;
  const doc = useEditorState((s) => s.doc);
  const contentLocale = useEditorState((s) => s.contentLocale);
  const selectedId = useEditorState((s) => s.selectedId);
  const hoveredId = useEditorState((s) => s.hoveredId);
  const insertTarget = useEditorState((s) => s.insertTarget);
  const typeTitle = useTypeTitle();
  const odoc = root.ownerDocument;
  const [boxes, setBoxes] = React.useState<Boxes>({ hover: null, selected: null, target: null });
  const [drop, setDrop] = React.useState<(Rect & { kind: "line-x" | "line-y" | "box" }) | null>(null);
  const [tick, setTick] = React.useState(0);

  const reg = canvasRegistry(registry);
  // Two passes so the "Add section" zone sits at the end of the body, above the footer.
  const [renderedTop, renderedBottom] = React.useMemo(() => {
    const opts = { registry: reg, locale: contentLocale, labels: siteLabelsFor(contentLocale), editMode: true, components, jsonLd: false, dev: true } as const;
    const d = canvasDoc(doc);
    return [renderDoc(d, { ...opts, regions: ["header", "body"] }), renderDoc(d, { ...opts, regions: ["footer", "overlay"] })];
  }, [doc, reg, contentLocale, components]);
  const siteRegion = (region: "header" | "footer") => {
    if (doc.layout?.[region] || !site?.regions?.[region]?.length) return null;
    return (
      <div className="vbe-site-region" data-region={region} inert>
        {renderDoc({ version: 1, blocks: [], layout: { [region]: site.regions[region] } }, { registry: reg, locale: contentLocale, labels: siteLabelsFor(contentLocale), components, jsonLd: false, regions: [region] })}
      </div>
    );
  };

  // Measure the chrome after every render and when the page reflows (images, fonts).
  const measure = React.useCallback(() => {
    const label = (id: string) => {
      const n = findNode(store.getState().doc, id)?.node;
      return n ? nodeLabel(registry, n, typeTitle) : "";
    };
    const box = (id: string | null) => {
      const el = id ? blockEl(odoc, id) : null;
      const r = el ? docRect(el) : null;
      return r && id ? { ...r, label: label(id) } : null;
    };
    const s = store.getState();
    const next: Boxes = {
      hover: s.hoveredId && s.hoveredId !== s.selectedId ? box(s.hoveredId) : null,
      selected: box(s.selectedId),
      target: s.insertTarget ? targetRect(odoc, s.doc, s.insertTarget.container, s.insertTarget.index) : null,
    };
    setBoxes((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [odoc, registry, store, typeTitle]);

  React.useLayoutEffect(measure, [measure, doc, selectedId, hoveredId, insertTarget, tick]);
  React.useEffect(() => {
    const view = odoc.defaultView;
    const ro = view && "ResizeObserver" in view ? new (view as unknown as { ResizeObserver: typeof ResizeObserver }).ResizeObserver(() => setTick((n) => n + 1)) : null;
    ro?.observe(odoc.body);
    const onLoad = () => setTick((n) => n + 1);
    odoc.addEventListener("load", onLoad, true);
    view?.addEventListener("resize", onLoad);
    return () => {
      ro?.disconnect();
      odoc.removeEventListener("load", onLoad, true);
      view?.removeEventListener("resize", onLoad);
    };
  }, [odoc]);

  // Keep the selection in view (navigator / keyboard selection).
  React.useEffect(() => {
    if (!selectedId) return;
    const el = blockEl(odoc, selectedId);
    const r = el ? docRect(el) : null;
    const view = odoc.defaultView;
    if (!r || !view) return;
    const top = view.scrollY;
    const bottom = top + view.innerHeight;
    if (r.y < top + 40 || r.y > bottom - 80) view.scrollTo({ top: Math.max(0, r.y - 80), behavior: "smooth" });
  }, [selectedId, odoc]);

  // Pointer: hover + click-to-select; links and forms inside the page never navigate.
  React.useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (!el || drag.current || el.closest?.(".vbe-ui")) return;
      const id = el.closest?.(BLOCK_SEL)?.getAttribute("data-block-id") ?? null;
      if (store.getState().hoveredId !== id) store.hover(id);
    };
    const onLeave = () => store.hover(null);
    const onClick = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (!el || el.closest?.(".vbe-ui")) return;
      e.preventDefault();
      if (el.closest(".vbe-site-region")) return;
      const empty = el.closest(".vb-layout-empty");
      const blockElement = el.closest(BLOCK_SEL);
      const id = blockElement?.getAttribute("data-block-id") ?? null;
      store.select(id);
      if (empty && id) {
        const n = findNode(store.getState().doc, id)?.node;
        const slot = n ? slotNames(registry, n)[0] : undefined;
        if (slot) store.setInsertTarget({ container: { parentId: id, slot }, index: 0 });
      }
    };
    const onDbl = (e: MouseEvent) => {
      const el = e.target as Element | null;
      if (!el || el.closest?.(".vbe-ui")) return;
      if (el.closest(BLOCK_SEL)) {
        store.setInspectorTab("content");
        window.dispatchEvent(new CustomEvent("vbe:focus-inspector"));
      }
    };
    const onSubmit = (e: Event) => e.preventDefault();
    odoc.addEventListener("mouseover", onMove);
    odoc.addEventListener("mouseleave", onLeave);
    odoc.documentElement.addEventListener("mouseleave", onLeave);
    odoc.addEventListener("click", onClick, true);
    odoc.addEventListener("dblclick", onDbl);
    odoc.addEventListener("submit", onSubmit, true);
    return () => {
      odoc.removeEventListener("mouseover", onMove);
      odoc.removeEventListener("mouseleave", onLeave);
      odoc.documentElement.removeEventListener("mouseleave", onLeave);
      odoc.removeEventListener("click", onClick, true);
      odoc.removeEventListener("dblclick", onDbl);
      odoc.removeEventListener("submit", onSubmit, true);
    };
  }, [odoc, store, registry, drag]);

  // Drag & drop (widgets from the panel, blocks via the toolbar handle).
  React.useEffect(() => {
    const view = odoc.defaultView;
    const compute = (e: DragEvent) => {
      const d = drag.current;
      if (!d) return null;
      const el = e.target as Element | null;
      const s = store.getState();
      const payload: DragPayload = d.kind === "new" ? { kind: "new", node: d.node } : { kind: "move", id: d.id };
      const point = { x: e.clientX + (view?.scrollX ?? 0), y: e.clientY + (view?.scrollY ?? 0) };
      if (el?.closest?.("[data-vbe-drop='body-end']")) {
        const what = d.kind === "new" ? { node: d.node } : { id: d.id };
        const moving = d.kind === "move" ? findNode(s.doc, d.id) : null;
        const index = s.doc.blocks.length - (moving && "region" in moving.container && moving.container.region === "body" ? 1 : 0);
        const zone = el.closest("[data-vbe-drop]")!;
        const r = docRect(zone);
        return checkPlacement(s.doc, registry, what, { region: "body" }, index).ok && r ? { container: { region: "body" } as ContainerRef, index, indicator: { ...r, kind: "box" as const } } : null;
      }
      const emptyEl = el?.closest?.(".vb-layout-empty");
      let emptySlot = null;
      if (emptyEl) {
        const owner = emptyEl.closest(BLOCK_SEL);
        const id = owner?.getAttribute("data-block-id");
        const n = id ? findNode(s.doc, id)?.node : undefined;
        const slot = n ? slotNames(registry, n)[0] : undefined;
        const r = docRect(emptyEl);
        if (id && slot && r) emptySlot = { parentId: id, slot, rect: r };
      }
      return resolveDrop(s.doc, registry, payload, point, hitChain(el), emptySlot);
    };
    const onOver = (e: DragEvent) => {
      if (!drag.current) return;
      const target = compute(e);
      if (target) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = drag.current.kind === "new" ? "copy" : "move";
      }
      setDrop((prev) => (JSON.stringify(prev) === JSON.stringify(target?.indicator ?? null) ? prev : (target?.indicator ?? null)));
    };
    const onDrop = (e: DragEvent) => {
      const d = drag.current;
      if (!d) return;
      e.preventDefault();
      const target = compute(e);
      setDrop(null);
      drag.current = null;
      if (!target) return;
      if (d.kind === "new") store.insert(d.node, { container: target.container, index: target.index });
      else store.move(d.id, target.container, target.index);
    };
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setDrop(null);
    };
    const onEnd = () => {
      setDrop(null);
      drag.current = null;
    };
    odoc.addEventListener("dragover", onOver);
    odoc.addEventListener("drop", onDrop);
    odoc.addEventListener("dragleave", onLeave);
    odoc.addEventListener("dragend", onEnd);
    return () => {
      odoc.removeEventListener("dragover", onOver);
      odoc.removeEventListener("drop", onDrop);
      odoc.removeEventListener("dragleave", onLeave);
      odoc.removeEventListener("dragend", onEnd);
    };
  }, [odoc, store, registry, drag]);

  useEditorKeys(odoc, { canvas: true });

  const empty = doc.blocks.length === 0;
  return (
    <>
      {siteRegion("header")}
      {renderedTop}
      <div className="vbe-ui vbe-add-zone" data-vbe-drop="body-end" data-empty={empty ? "" : undefined}>
        {empty ? (
          <div className="vbe-empty">
            <p className="vbe-empty-title">{t("canvasEmpty")}</p>
            <p className="vbe-empty-hint">{t("canvasEmptyHint")}</p>
          </div>
        ) : null}
        <button type="button" className="vbe-add-section" onClick={() => store.setInsertTarget({ container: { region: "body" } })}>
          <IconPlus />
          {t("addSection")}
        </button>
      </div>
      {siteRegion("footer")}
      {renderedBottom}
      <Overlay boxes={boxes} drop={drop} />
    </>
  );
}

/** Where an insert target sits: a line before the node at `index`, after the last one, or the empty slot. */
function targetRect(odoc: Document, doc: VamosDoc, container: ContainerRef, index?: number): (Rect & { kind: "line-y" | "box" }) | null {
  const list = getContainer(doc, container) ?? [];
  const at = index === undefined ? list.length : index;
  const line = (r: Rect, top: boolean) => ({ x: r.x, y: (top ? r.y : r.y + r.height) - 1, width: r.width, height: 2, kind: "line-y" as const });
  const next = list[at];
  const prev = list[at - 1];
  const nextR = next ? blockEl(odoc, next.id) : null;
  if (nextR) {
    const r = docRect(nextR);
    if (r) return line(r, true);
  }
  const prevR = prev ? blockEl(odoc, prev.id) : null;
  if (prevR) {
    const r = docRect(prevR);
    if (r) return line(r, false);
  }
  if ("parentId" in container) {
    const owner = blockEl(odoc, container.parentId);
    const emptyEl = owner?.querySelector(".vb-layout-empty");
    const r = emptyEl ? docRect(emptyEl) : owner ? docRect(owner) : null;
    return r ? { ...r, kind: "box" } : null;
  }
  const zone = odoc.querySelector("[data-vbe-drop='body-end']");
  const r = zone ? docRect(zone) : null;
  return r ? { ...r, kind: "box" } : null;
}

// ---------------------------------------------------------------------------------------------
// Overlay chrome

function Overlay({ boxes, drop }: { boxes: Boxes; drop: (Rect & { kind: string }) | null }) {
  const { store, t, drag, registry, can } = useEditor();
  const selectedId = useEditorState((s) => s.selectedId);
  const doc = useEditorState((s) => s.doc);
  const adminTheme = useAdminThemeAttrs();
  const loc = selectedId ? findNode(doc, selectedId) : null;
  const sel = boxes.selected;
  const style = (r: Rect): React.CSSProperties => ({ left: r.x, top: r.y, width: r.width, height: r.height });
  const insertAt = (index: number) => loc && store.setInsertTarget({ container: loc.container, index });
  const firstSlot = loc ? slotNames(registry, loc.node)[0] : undefined;
  const siblings = loc ? (getContainer(doc, loc.container) ?? []) : [];

  return (
    <div className={cn("vbe-ui vbe-overlay", adminTheme.className)} {...adminTheme.attrs} aria-hidden={false}>
      {boxes.hover ? (
        <div className="vbe-box vbe-box-hover" style={style(boxes.hover)}>
          <span className="vbe-box-label">{boxes.hover.label}</span>
        </div>
      ) : null}
      {boxes.target ? <div className={cn("vbe-target", boxes.target.kind === "box" ? "is-box" : "is-line")} style={style(boxes.target)} /> : null}
      {drop ? <div className={cn("vbe-drop", drop.kind === "box" ? "is-box" : "is-line")} style={style(drop)} /> : null}
      {sel && loc ? (
        <div className="vbe-box vbe-box-selected" style={style(sel)} data-near-top={sel.y < 34 ? "" : undefined}>
          {can.write ? (
            <>
              <div className="vbe-toolbar" role="toolbar" aria-label={t("actions")}>
                <span
                  className="vbe-tool vbe-grip"
                  draggable
                  title={t("dragBlock")}
                  aria-label={t("dragBlock")}
                  onDragStart={(e) => {
                    drag.current = { kind: "move", id: loc.node.id } satisfies DragState;
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", loc.node.id);
                  }}
                  onDragEnd={() => (drag.current = null)}
                >
                  <IconGrip />
                </span>
                <span className="vbe-toolbar-label">{sel.label}</span>
                {loc.ancestors.length ? (
                  <button type="button" className="vbe-tool" title={t("selectParent")} aria-label={t("selectParent")} onClick={() => store.selectParent()}>
                    <IconCornerUp />
                  </button>
                ) : null}
                <button type="button" className="vbe-tool" title={t("moveUp")} aria-label={t("moveUp")} disabled={loc.index === 0} onClick={() => store.nudge(loc.node.id, -1)}>
                  <IconArrowUp />
                </button>
                <button type="button" className="vbe-tool" title={t("moveDown")} aria-label={t("moveDown")} disabled={loc.index >= siblings.length - 1} onClick={() => store.nudge(loc.node.id, 1)}>
                  <IconArrowDown />
                </button>
                {firstSlot ? (
                  <button type="button" className="vbe-tool" title={t("addInside")} aria-label={t("addInside")} onClick={() => store.setInsertTarget({ container: { parentId: loc.node.id, slot: firstSlot } })}>
                    <IconPlus />
                  </button>
                ) : null}
                <button type="button" className="vbe-tool" title={t("duplicate")} aria-label={t("duplicate")} onClick={() => store.duplicate(loc.node.id)}>
                  <IconCopy />
                </button>
                <button type="button" className="vbe-tool is-danger" title={t("delete")} aria-label={t("delete")} onClick={() => store.remove(loc.node.id)}>
                  <IconTrash />
                </button>
              </div>
              <button type="button" className="vbe-insert is-top" title={t("addBefore")} aria-label={t("addBefore")} onClick={() => insertAt(loc.index)}>
                <IconPlus />
              </button>
              <button type="button" className="vbe-insert is-bottom" title={t("addAfter")} aria-label={t("addAfter")} onClick={() => insertAt(loc.index + 1)}>
                <IconPlus />
              </button>
            </>
          ) : (
            <span className="vbe-box-label">{sel.label}</span>
          )}
        </div>
      ) : null}
      {/* keeps paste/duplicate reachable from the overlay for assistive tech */}
      <span className="sr-only" aria-live="polite">
        {sel ? sel.label : ""}
      </span>
    </div>
  );
}

/** The admin's own theme (class + data-*) so the chrome matches the admin, not the site. */
function useAdminThemeAttrs(): { className: string; attrs: Record<string, string> } {
  const [v, setV] = React.useState(() => read());
  function read() {
    const html = document.documentElement;
    const attrs: Record<string, string> = {};
    for (const a of ["data-accent", "data-material", "data-density", "data-radius", "data-font"]) {
      const x = html.getAttribute(a);
      if (x) attrs[a] = x;
    }
    return { className: html.classList.contains("dark") ? "dark" : "light", attrs };
  }
  React.useEffect(() => {
    const mo = new MutationObserver(() => setV(read()));
    mo.observe(document.documentElement, { attributes: true });
    return () => mo.disconnect();
  }, []);
  return v;
}

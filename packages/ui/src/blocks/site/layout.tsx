// Layout blocks (layer 1): container, columns, column, and the frame every widget block uses.
// Server components. Responsive through container queries only (D5): `.vb-layout` roots are query
// containers, their `.vb-layout-items` lay out by the root's width — so the same tree works in a
// narrow sidebar, in a builder iframe at phone width and full width. CSS: styles/layout.css.

import * as React from "react";
import { cn } from "../../lib/cn";
import { Container, Section } from "../section";
import { layoutText, type LayoutBlockLabels } from "./shared/labels-layout";
import type { BlockAdapters, BlockBaseProps } from "../types";
import type { BlockTheme } from "../schema/types";

export type LayoutKind = "stack" | "row" | "grid";
export type LayoutGap = "none" | "xs" | "sm" | "md" | "lg" | "xl";
export type LayoutAlign = "start" | "center" | "end" | "stretch" | "baseline";
export type LayoutJustify = "start" | "center" | "end" | "between";
export type LayoutWidth = "content" | "wide" | "full";
export type LayoutMinHeight = "none" | "sm" | "md" | "lg" | "screen";
export type LayoutTag = "div" | "section" | "aside" | "article";
/** A count per container breakpoint: base (< 42rem), md (≥ 42rem, `@2xl`), lg (≥ 56rem, `@4xl`). */
export interface ResponsiveCount {
  base?: number;
  md?: number;
  lg?: number;
}

type CssVars = React.CSSProperties & Record<`--${string}`, string | number>;
/** Every responsive custom property is set on each element (`initial` = unset), so a nested layout never inherits its parent's counts. */
const responsiveVars = (prefix: string, v: ResponsiveCount | undefined, base: number): CssVars => ({
  [`--${prefix}`]: v?.base ?? base,
  [`--${prefix}-md`]: v?.md ?? "initial",
  [`--${prefix}-lg`]: v?.lg ?? "initial",
});

interface LayoutCommon extends Pick<BlockBaseProps, "id" | "theme" | "anchor" | "editMode" | "locale" | "className"> {
  /** Inside another layout block: no section padding or gutters of its own. The renderer sets it. */
  nested?: boolean;
  labels?: LayoutBlockLabels | Record<string, unknown>;
  components?: BlockAdapters;
  /** Accessible name (useful with `tag="aside"` or `"section"`). */
  label?: string;
  children?: React.ReactNode;
}

const hasChildren = (c: React.ReactNode) => React.Children.toArray(c).length > 0;

function EmptySlot({ text }: { text: string }) {
  return (
    <div className="vb-layout-empty" data-empty="">
      {text}
    </div>
  );
}

/** Root of a layout block: a full Section + Container at the top of a page, a padded box when nested. */
function LayoutRoot({
  nested,
  tag = "div",
  width = "content",
  theme,
  anchor,
  id,
  type,
  editMode,
  label,
  className,
  style,
  components,
  children,
}: {
  nested?: boolean;
  tag?: LayoutTag;
  width?: LayoutWidth;
  theme?: BlockTheme;
  anchor?: string;
  id?: string;
  type: string;
  editMode?: boolean;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
  components?: BlockAdapters;
  children: React.ReactNode;
}) {
  const boxed = !!theme?.surface || theme?.mode === "dark" || theme?.mode === "light";
  if (nested)
    return (
      <Section
        as={tag}
        theme={theme}
        anchor={anchor}
        blockId={id}
        blockType={type}
        editMode={editMode}
        components={components}
        aria-label={label}
        data-nested=""
        data-boxed={boxed ? "" : undefined}
        className={cn("vb-layout", boxed && "rounded-ui", className)}
        style={style}
      >
        {children}
      </Section>
    );
  return (
    <Section as={tag} theme={theme} anchor={anchor} blockId={id} blockType={type} editMode={editMode} components={components} aria-label={label} className={cn("vb-layout", className)} style={style}>
      <Container size={width}>{children}</Container>
    </Section>
  );
}

/* ------------------------------------------------------------------ container */

export interface LayoutContainerProps extends LayoutCommon {
  /** stack: one column · row: side by side, wrapping · grid: equal tracks per breakpoint. Default `"stack"`. */
  layout?: LayoutKind;
  /** grid: tracks per container breakpoint. Default `{ base: 1, md: 2 }`. */
  columns?: ResponsiveCount;
  /** Space between children. Default `"md"`. */
  gap?: LayoutGap;
  /** Cross-axis alignment. Default: stretch (stack, grid), center (row). */
  align?: LayoutAlign;
  /** Main-axis distribution. Default `"start"`. */
  justify?: LayoutJustify;
  /** row: wrap onto new lines when narrow. Default true. */
  wrap?: boolean;
  /** Top-level width: content 76rem, wide 90rem, full (edge to edge, gutters kept). Default `"content"`. */
  width?: LayoutWidth;
  minHeight?: LayoutMinHeight;
  /** Landmark element. Default `"div"`. */
  tag?: LayoutTag;
}

/**
 * A layout box (Elementor's "container"): children stacked, in a wrapping row or in a grid whose
 * track count changes per container breakpoint. Theme it through `theme` like any section; nested
 * themed containers become padded boxes. Server component.
 *
 * ```tsx
 * <LayoutContainer layout="grid" columns={{ base: 1, md: 2, lg: 3 }} gap="lg">
 *   <IconBoxWidget title="Same-day repairs" text="…" />
 *   …
 * </LayoutContainer>
 * ```
 */
export function LayoutContainer({
  layout = "stack",
  columns,
  gap = "md",
  align,
  justify,
  wrap = true,
  width,
  minHeight = "none",
  tag,
  nested,
  theme,
  anchor,
  id,
  editMode,
  label,
  labels,
  locale,
  components,
  className,
  children,
}: LayoutContainerProps) {
  const filled = hasChildren(children);
  if (!filled && !editMode && !theme) return null;
  const t = layoutText(labels, locale);
  const vars = layout === "grid" ? responsiveVars("cols", columns ?? { base: 1, md: 2 }, 1) : undefined;
  return (
    <LayoutRoot nested={nested} tag={tag} width={width} theme={theme} anchor={anchor} id={id} type="container" editMode={editMode} label={label} components={components} className={className}>
      <div
        className="vb-layout-items"
        data-layout={layout}
        data-gap={gap}
        data-align={align}
        data-justify={justify && justify !== "start" ? justify : undefined}
        data-nowrap={layout === "row" && !wrap ? "" : undefined}
        data-min-height={minHeight !== "none" ? minHeight : undefined}
        style={vars}
      >
        {filled ? children : editMode ? <EmptySlot text={t("emptyContainer")} /> : null}
      </div>
    </LayoutRoot>
  );
}

/* ------------------------------------------------------------------ columns preset */

/** Column ratios. The first number is the first column's share (`7:5` → 7fr 5fr). */
export const COLUMN_RATIOS = ["1:1", "7:5", "5:7", "2:1", "1:2", "1:1:1", "2:1:1", "1:2:1", "1:1:2", "1:1:1:1"] as const;
export type ColumnRatio = (typeof COLUMN_RATIOS)[number];

/** Grid template for a ratio: `"7:5"` → `"minmax(0,7fr) minmax(0,5fr)"`. */
export function columnTemplate(ratio: string): string {
  const parts = ratio.split(":").map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return (parts.length ? parts : [1]).map((n) => `minmax(0,${n}fr)`).join(" ");
}

export interface LayoutColumnsProps extends LayoutCommon {
  /** Share of each column. Default `"7:5"` (asymmetric, D6-2). */
  ratio?: ColumnRatio | (string & {});
  /** Container width from which the columns sit side by side: md ≥ 42rem, lg ≥ 56rem. Default `"md"`. */
  breakpoint?: "md" | "lg";
  gap?: LayoutGap;
  /** Vertical alignment of the columns. Default `"stretch"`. */
  align?: Exclude<LayoutAlign, "baseline">;
  /** Stacked (narrow) order is reversed — e.g. the image column first on phones. */
  reverse?: boolean;
  width?: LayoutWidth;
  tag?: LayoutTag;
}

/**
 * The columns preset: 2–4 `LayoutColumn` children on a ratio grid that stacks below a container
 * breakpoint. Server component.
 *
 * ```tsx
 * <LayoutColumns ratio="7:5">
 *   <LayoutColumn>…</LayoutColumn>
 *   <LayoutColumn sticky>…</LayoutColumn>
 * </LayoutColumns>
 * ```
 */
export function LayoutColumns({
  ratio = "7:5",
  breakpoint = "md",
  gap = "lg",
  align,
  reverse,
  width,
  tag,
  nested,
  theme,
  anchor,
  id,
  editMode,
  label,
  labels,
  locale,
  components,
  className,
  children,
}: LayoutColumnsProps) {
  const filled = hasChildren(children);
  if (!filled && !editMode && !theme) return null;
  const t = layoutText(labels, locale);
  return (
    <LayoutRoot nested={nested} tag={tag} width={width} theme={theme} anchor={anchor} id={id} type="columns" editMode={editMode} label={label} components={components} className={className}>
      <div
        className="vb-layout-items"
        data-layout="columns"
        data-bp={breakpoint}
        data-gap={gap}
        data-align={align && align !== "stretch" ? align : undefined}
        data-reverse={reverse ? "" : undefined}
        style={{ "--tpl": columnTemplate(ratio) } as CssVars}
      >
        {filled ? children : editMode ? <EmptySlot text={t("emptyContainer")} /> : null}
      </div>
    </LayoutRoot>
  );
}

/* ------------------------------------------------------------------ column */

export interface LayoutColumnProps extends LayoutCommon {
  /** Tracks this column spans inside a container grid, per breakpoint. Ignored by the columns preset. */
  span?: ResponsiveCount;
  gap?: LayoutGap;
  /** Horizontal alignment of the column's children. Default `"stretch"`. */
  align?: Exclude<LayoutAlign, "baseline">;
  /** Vertical distribution when the column is taller than its content. */
  justify?: LayoutJustify;
  /** Sticks below the header on wide containers (≥ 56rem), e.g. a summary beside long text. */
  sticky?: boolean;
}

/** One column of a columns preset or a container grid: a vertical stack. Server component. */
export function LayoutColumn({ span, gap = "md", align, justify, sticky, theme, anchor, id, editMode, label, labels, locale, components, className, children }: LayoutColumnProps) {
  const t = layoutText(labels, locale);
  const filled = hasChildren(children);
  return (
    <LayoutRoot nested tag="div" theme={theme} anchor={anchor} id={id} type="column" editMode={editMode} label={label} components={components} className={cn("vb-column", className)} style={responsiveVars("span", span, 1)}>
      <div
        className="vb-layout-items"
        data-layout="stack"
        data-gap={gap}
        data-align={align && align !== "stretch" ? align : undefined}
        data-justify={justify && justify !== "start" ? justify : undefined}
        data-sticky={sticky ? "" : undefined}
      >
        {filled ? children : editMode ? <EmptySlot text={t("emptyColumn")} /> : null}
      </div>
    </LayoutRoot>
  );
}

/* ------------------------------------------------------------------ widget frame */

export interface WidgetFrameProps {
  /** Top of a page region: wrap in a Section + Container. Nested widgets render bare. */
  frame?: boolean;
  theme?: BlockTheme;
  anchor?: string;
  id?: string;
  type: string;
  editMode?: boolean;
  width?: "content" | "wide" | "prose" | "full";
  components?: BlockAdapters;
  children: React.ReactNode;
}

/**
 * Wraps a widget: at the top of a page it gets section rhythm and container gutters; nested with
 * a theme it becomes a padded, themed box; nested without one it renders as is.
 */
export function WidgetFrame({ frame, theme, anchor, id, type, editMode, width = "content", components, children }: WidgetFrameProps) {
  if (frame)
    return (
      <Section theme={theme} anchor={anchor} blockId={id} blockType={type} editMode={editMode} components={components} data-widget="">
        <Container size={width}>{children}</Container>
      </Section>
    );
  if (theme)
    return (
      <Section as="div" theme={theme} anchor={anchor} blockId={id} blockType={type} editMode={editMode} components={components} data-nested="" data-boxed="" className="vb-layout rounded-ui">
        {children}
      </Section>
    );
  return anchor ? <div id={anchor}>{children}</div> : <>{children}</>;
}

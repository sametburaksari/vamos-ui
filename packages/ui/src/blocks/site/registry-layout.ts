// Block definitions (layer 2) for the layout & widget blocks: container, columns, column and the
// widgets that go inside them (button, image, spacer, video, icon list, icon box, tabs, accordion,
// counter, progress, testimonial, social icons, map). `html-embed` is NOT in `layoutBlocks`: a site
// opts in with `createLayoutBlocks({ htmlEmbed: true })` (see sanitize-html.ts for the risk).
// Server / admin only — this file imports zod; components never import it.

import * as React from "react";
import { z, f, defineBlock, createRegistry, type AnyBlockDefinition, type BlockRegistry } from "../schema";
import { localizedSchema } from "../schema/fields";
import { sanitizeHref } from "../schema/safety";
import { richFromText, richToText, type RichDoc } from "../schema/rich-doc";
import type { LintIssueInput } from "../schema/lint-types";
import type { BlockNode } from "../schema/types";
import type { BlockComponentProps } from "../types";
import { COLUMN_RATIOS, LayoutColumn, LayoutColumns, LayoutContainer, type ResponsiveCount } from "./layout";
import {
  AccordionWidget,
  ButtonWidget,
  CounterWidget,
  HtmlEmbedWidget,
  IconBoxWidget,
  IconListWidget,
  ImageWidget,
  MapEmbedWidget,
  ProgressWidget,
  SocialIconsWidget,
  SpacerWidget,
  TabsWidget,
  TestimonialWidget,
  VideoWidget,
  type VideoSource,
} from "./layout-widgets";
import type { SanitizeHtmlOptions } from "../schema/sanitize-html";
import type { BrandName } from "./shared/brand-icons";
import type { ImageData } from "../types";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props<P = any> = BlockComponentProps<P>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const asBlock = <P,>(C: React.ComponentType<P>) => C as unknown as React.ComponentType<BlockComponentProps<any>>;
const h = React.createElement;

/** The renderer tells a block how deep it sits: widgets at the top of a page get a Section frame. */
const isTop = (p: Props) => !!p.block && !p.block.depth;
const isNested = (p: Props) => !!p.block?.depth;
const base = (p: Props) => ({ id: p.id, theme: p.theme, anchor: p.anchor, editMode: p.editMode, locale: p.locale, labels: p.labels as Record<string, unknown> | undefined, components: p.components });
const widget = (p: Props) => ({ ...base(p), frame: isTop(p) });

/** A localized, sanitised href (relative, #, ?, http(s), mailto, tel, sms). */
const href = (label = "Link", help?: string) =>
  localizedSchema(z.string().min(1).refine((v) => sanitizeHref(v) !== null, { message: "Unsafe or unsupported link (javascript:, data: and unknown schemes are rejected)." })).meta({
    title: label,
    description: help,
    vamos: { field: "text", localized: true, widget: "link", label, help },
  });

const gap = (dflt: "none" | "xs" | "sm" | "md" | "lg" | "xl") =>
  f.select(["none", "xs", "sm", "md", "lg", "xl"], { label: "Gap", help: "Space between the blocks inside." }).default(dflt);
const width = () => f.select(["content", "wide", "full"], { label: "Width", help: "At the top of a page: content (76rem), wide (90rem) or full width. Nested boxes fill their column." }).default("content");
const tag = () => f.select(["div", "section", "aside", "article"], { label: "HTML element", help: "Use section/aside/article only when the box is a landmark of its own; give it a label." }).default("div");
const regionLabel = () => f.text({ max: 80, label: "Accessible name", help: "Read by screen readers for section / aside landmarks." }).optional();
const titleTag = () => f.select(["h2", "h3", "h4", "p"], { label: "Title element", help: "Pick the level that fits the page outline (h3 under a section title)." }).default("h3");

/** Counts per container breakpoint: phones, from 42rem, from 56rem. */
const responsive = (label: string, max: number, opts: { help?: string; variants?: readonly string[] } = {}) =>
  f.group(
    {
      base: f.number({ min: 1, max, int: true, label: "Narrow" }).optional(),
      md: f.number({ min: 1, max, int: true, label: "From 42rem" }).optional(),
      lg: f.number({ min: 1, max, int: true, label: "From 56rem" }).optional(),
    },
    { label, widget: "responsive-count", ...opts },
  );

const RICH = { nodes: ["paragraph", "list", "heading", "blockquote", "hr"] as const, marks: ["bold", "italic", "link"] as const };

const IMG = {
  office: { src: "https://images.unsplash.com/photo-1497366216548-37526070297c?w=2400&q=70&auto=format&fit=crop", width: 2400, height: 1600 },
  team: { src: "https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=1600&q=70&auto=format&fit=crop", width: 1600, height: 1067 },
};

/** Children of a slot, ignoring nodes hidden from the page. */
const slotChildren = (node: BlockNode, slot = "items") => (node.slots?.[slot] ?? []).filter((c) => !c.hidden);
const maxCount = (c: ResponsiveCount | undefined) => Math.max(c?.base ?? 1, c?.md ?? 0, c?.lg ?? 0);

/* ------------------------------------------------------------------ container */

const containerSchema = z.object({
  columns: responsive("Columns", 6, { variants: ["grid"], help: "Equal tracks per container width. More than four rarely reads well." }).optional(),
  gap: gap("md"),
  align: f.select(["start", "center", "end", "stretch", "baseline"], { label: "Align items", help: "Cross-axis alignment. Default: stretch (stack, grid), center (row)." }).optional(),
  justify: f.select(["start", "center", "end", "between"], { label: "Justify", help: "Main-axis distribution." }).default("start"),
  wrap: f.toggle({ label: "Wrap onto new lines", variants: ["row"] }).default(true),
  width: width(),
  minHeight: f.select(["none", "sm", "md", "lg", "screen"], { label: "Minimum height" }).default("none"),
  tag: tag(),
  label: regionLabel(),
});
type ContainerProps = z.output<typeof containerSchema>;

function lintColumnsCount(count: number, code = "too-many-columns"): LintIssueInput[] {
  return count > 4 ? [{ code, message: `${count} columns side by side get cramped on most screens; keep it to four or fewer.` }] : [];
}

export const containerBlock = defineBlock({
  type: "container",
  version: 1,
  title: "Container",
  description: "A box that stacks, lines up or grids the blocks inside it. Nest containers to build any layout.",
  category: "layout",
  icon: "layout-grid",
  keywords: ["section", "box", "row", "grid", "flex", "wrapper", "kapsayıcı"],
  variants: ["stack", "row", "grid"],
  defaultVariant: "stack",
  variantMeta: {
    stack: { label: "Stack", description: "One block under another." },
    row: { label: "Row", description: "Side by side, wrapping when narrow." },
    grid: { label: "Grid", description: "Equal columns that change with the container width." },
  },
  schema: containerSchema,
  fields: {
    columns: { group: "Layout" },
    gap: { group: "Layout" },
    align: { group: "Layout" },
    justify: { group: "Layout" },
    wrap: { group: "Layout" },
    width: { group: "Style" },
    minHeight: { group: "Style" },
    tag: { group: "Advanced" },
    label: { group: "Advanced" },
  },
  slots: { items: { label: "Blocks" } },
  supports: { align: ["wide", "full"] },
  preview: {
    variant: "grid",
    props: { columns: { base: 1, md: 3 }, gap: "lg" },
    slots: {
      items: [
        { id: "pv_box001", type: "icon-box", props: { index: "01", title: "Tell us what you need", text: "Send a photo or two lines about the job. We reply with a price range the same working day." } },
        { id: "pv_box002", type: "icon-box", props: { index: "02", title: "Pick a time", text: "Choose a slot that suits you; we confirm it by text message the day before." } },
        { id: "pv_box003", type: "icon-box", props: { index: "03", title: "Pay when it is done", text: "Card, bank transfer or cash. The invoice arrives by e-mail within an hour." } },
      ],
    },
  },
  lint: (p: ContainerProps, node) => {
    const issues: LintIssueInput[] = [];
    const kids = slotChildren(node);
    if (!kids.length) issues.push({ code: "empty-container", message: "This container is empty; add blocks or remove it.", path: "slots.items" });
    if ((node.variant ?? "stack") === "grid") {
      const cols = p.columns as ResponsiveCount | undefined;
      issues.push(...lintColumnsCount(maxCount(cols)));
      for (const c of kids) {
        if (c.type !== "column") continue;
        const span = (c.props as { span?: ResponsiveCount } | undefined)?.span;
        for (const bp of ["base", "md", "lg"] as const) {
          const s = span?.[bp];
          const n = bp === "base" ? (cols?.base ?? 1) : bp === "md" ? (cols?.md ?? cols?.base ?? 1) : (cols?.lg ?? cols?.md ?? cols?.base ?? 1);
          if (s && s > n) issues.push({ code: "span-exceeds-columns", message: `A column spans ${s} tracks but the grid has ${n} at this width.`, path: `slots.items` });
        }
      }
    }
    return issues;
  },
  component: asBlock((p: Props<ContainerProps>) =>
    h(LayoutContainer, {
      ...base(p),
      layout: (p.variant as "stack" | "row" | "grid" | undefined) ?? "stack",
      columns: p.columns as ResponsiveCount | undefined,
      gap: p.gap,
      align: p.align,
      justify: p.justify,
      wrap: p.wrap,
      width: p.width,
      minHeight: p.minHeight,
      tag: p.tag,
      label: p.label as string | undefined,
      nested: isNested(p),
      children: p.slots?.items,
    }),
  ),
});

/* ------------------------------------------------------------------ columns */

const columnsSchema = z.object({
  ratio: f.select(COLUMN_RATIOS, { label: "Column widths", help: "Share of each column. Asymmetric splits (7:5) read less templated than equal ones.", widget: "radio-cards" }).default("7:5"),
  breakpoint: f.select(["md", "lg"], { label: "Side by side from", help: "md: containers from 42rem · lg: from 56rem. Narrower containers stack the columns." }).default("md"),
  gap: gap("lg"),
  align: f.select(["stretch", "start", "center", "end"], { label: "Vertical alignment" }).default("stretch"),
  reverse: f.toggle({ label: "Reverse order when stacked", help: "e.g. show the image column first on phones." }).default(false),
  width: width(),
  tag: tag(),
  label: regionLabel(),
});
type ColumnsProps = z.output<typeof columnsSchema>;

export const columnsBlock = defineBlock({
  type: "columns",
  version: 1,
  title: "Columns",
  description: "Two to four columns on a ratio grid that stacks on narrow screens.",
  category: "layout",
  icon: "columns-2",
  keywords: ["columns", "split", "two columns", "sütun"],
  schema: columnsSchema,
  fields: { ratio: { group: "Layout" }, breakpoint: { group: "Layout" }, gap: { group: "Layout" }, align: { group: "Layout" }, reverse: { group: "Layout" }, width: { group: "Style" }, tag: { group: "Advanced" }, label: { group: "Advanced" } },
  slots: { items: { label: "Columns", allow: ["column"], min: 1, max: 4 } },
  supports: { align: ["wide", "full"] },
  preview: {
    props: { ratio: "7:5" },
    slots: {
      items: [
        {
          id: "pv_col001",
          type: "column",
          slots: {
            items: [
              { id: "pv_hd0001", type: "heading", props: { level: 2 }, content: [{ text: "Repairs, fittings and small jobs around the house" }] },
              { id: "pv_pa0001", type: "paragraph", content: [{ text: "One visit, a written price before we start and a twelve-month warranty on the work." }] },
              { id: "pv_btn001", type: "button", props: { cta: { link: { href: "/contact", label: "Request a quote" }, style: "primary" } } },
            ],
          },
        },
        { id: "pv_col002", type: "column", slots: { items: [{ id: "pv_img001", type: "image", props: { image: { ...IMG.team, alt: "Three people planning a job around a table" }, ratio: "4:5" } }] } },
      ],
    },
  },
  lint: (p: ColumnsProps, node) => {
    const kids = slotChildren(node);
    const parts = String(p.ratio).split(":").length;
    const issues: LintIssueInput[] = [...lintColumnsCount(kids.length)];
    if (!kids.length) issues.push({ code: "empty-container", message: "Add at least one column.", path: "slots.items" });
    else if (kids.length !== parts && kids.length <= 4)
      issues.push({ severity: "info", code: "column-count-mismatch", message: `The ${p.ratio} split has ${parts} columns but ${kids.length} ${kids.length === 1 ? "is" : "are"} filled.`, path: "props.ratio" });
    return issues;
  },
  component: asBlock((p: Props<ColumnsProps>) =>
    h(LayoutColumns, {
      ...base(p),
      ratio: p.ratio,
      breakpoint: p.breakpoint,
      gap: p.gap,
      align: p.align,
      reverse: p.reverse,
      width: p.width,
      tag: p.tag,
      label: p.label as string | undefined,
      nested: isNested(p),
      children: p.slots?.items,
    }),
  ),
});

/* ------------------------------------------------------------------ column */

const columnSchema = z.object({
  span: responsive("Span", 12, { help: "Tracks this column covers inside a container grid. The columns preset sets widths itself." }).optional(),
  gap: gap("md"),
  align: f.select(["stretch", "start", "center", "end"], { label: "Align items" }).default("stretch"),
  justify: f.select(["start", "center", "end", "between"], { label: "Vertical distribution" }).default("start"),
  sticky: f.toggle({ label: "Sticky on wide screens", help: "Stays in view beside a longer neighbour (from 56rem)." }).default(false),
  label: regionLabel(),
});
type ColumnProps = z.output<typeof columnSchema>;

export const columnBlock = defineBlock({
  type: "column",
  version: 1,
  title: "Column",
  description: "One column of a columns block or a container grid.",
  category: "layout",
  icon: "rectangle-vertical",
  keywords: ["column", "cell", "sütun"],
  schema: columnSchema,
  fields: { span: { group: "Layout" }, gap: { group: "Layout" }, align: { group: "Layout" }, justify: { group: "Layout" }, sticky: { group: "Layout" }, label: { group: "Advanced" } },
  slots: { items: { label: "Blocks" } },
  supports: { anchor: true },
  preview: { props: {} },
  lint: (_p: ColumnProps, node) => (slotChildren(node).length ? [] : [{ severity: "info", code: "empty-column", message: "This column is empty.", path: "slots.items" }]),
  component: asBlock((p: Props<ColumnProps>) =>
    h(LayoutColumn, {
      ...base(p),
      span: p.span as ResponsiveCount | undefined,
      gap: p.gap,
      align: p.align,
      justify: p.justify,
      sticky: p.sticky,
      label: p.label as string | undefined,
      children: p.slots?.items,
    }),
  ),
});

/* ------------------------------------------------------------------ button */

const buttonSchema = z.object({
  cta: f.cta({ label: "Button", help: "One primary button per section; make the others secondary or links." }),
  size: f.select(["md", "lg", "xl"], { label: "Size" }).default("lg"),
  align: f.select(["start", "center", "end", "stretch"], { label: "Alignment", help: "stretch: full width of the column." }).default("start"),
  icon: f.icon({ label: "Icon after the label" }).optional(),
});
type ButtonProps = z.output<typeof buttonSchema>;

export const buttonBlock = defineBlock({
  type: "button",
  version: 1,
  title: "Button",
  description: "A single call to action.",
  category: "conversion",
  icon: "mouse-pointer-click",
  keywords: ["cta", "link", "action", "buton"],
  schema: buttonSchema,
  fields: { cta: { group: "Content" }, size: { group: "Style" }, align: { group: "Style" }, icon: { group: "Style" } },
  preview: { props: { cta: { link: { href: "/contact", label: "Request a quote" }, style: "primary" }, icon: "arrow-right" } },
  component: asBlock((p: Props<ButtonProps>) =>
    h(ButtonWidget, {
      ...widget(p),
      href: p.cta.link.href as string,
      label: p.cta.link.label as string,
      newTab: p.cta.link.newTab,
      appearance: p.cta.style,
      size: p.size,
      align: p.align,
      icon: p.icon,
    }),
  ),
});

/* ------------------------------------------------------------------ image */

const ASPECTS = ["auto", "1:1", "4:5", "3:4", "4:3", "3:2", "16:9", "21:9"] as const;
const imageSchema = z.object({
  image: f.image({ label: "Image", help: "Describe what the photo shows (alt), or mark it decorative." }),
  ratio: f.select(ASPECTS, { label: "Crop", help: "auto keeps the photo's own shape; crops follow the focal point." }).default("auto"),
  caption: f.text({ max: 200, label: "Caption" }).optional(),
  href: href("Link", "Optional: the whole image links here.").optional(),
  newTab: f.toggle({ label: "Open link in a new tab" }).optional(),
  rounded: f.toggle({ label: "Rounded corners" }).default(true),
});
type ImageProps = z.output<typeof imageSchema>;

export const imageBlock = defineBlock({
  type: "image",
  version: 1,
  title: "Image",
  description: "One photo with an optional crop, caption and link.",
  category: "media",
  icon: "image",
  keywords: ["photo", "picture", "görsel", "fotoğraf"],
  schema: imageSchema,
  fields: { image: { group: "Content" }, caption: { group: "Content" }, href: { group: "Content" }, newTab: { group: "Content" }, ratio: { group: "Style" }, rounded: { group: "Style" } },
  preview: { props: { image: { ...IMG.office, alt: "A bright open office with long shared desks" }, ratio: "3:2", caption: "The front office, open to walk-ins on weekdays." } },
  lint: (p: ImageProps) =>
    p.href && p.image.decorative ? [{ severity: "error", code: "missing-alt", message: "A linked image is the link's only content: describe it (alt) instead of marking it decorative.", path: "props.image.alt" }] : [],
  component: asBlock((p: Props<ImageProps>) =>
    h(ImageWidget, {
      ...widget(p),
      image: p.image as ImageData,
      ratio: p.ratio,
      caption: p.caption as string | undefined,
      href: p.href as string | undefined,
      newTab: p.newTab,
      rounded: p.rounded,
    }),
  ),
});

/* ------------------------------------------------------------------ spacer */

const spacerSchema = z.object({
  size: f.select(["xs", "sm", "md", "lg", "xl"], { label: "Height", help: "Prefer the container's gap; use a spacer for one-off breathing room." }).default("md"),
});

export const spacerBlock = defineBlock({
  type: "spacer",
  version: 1,
  title: "Spacer",
  description: "Vertical space, optionally with a hairline.",
  category: "layout",
  icon: "separator-horizontal",
  keywords: ["space", "gap", "divider", "rule", "boşluk"],
  variants: ["space", "rule"],
  defaultVariant: "space",
  variantMeta: { space: { label: "Space" }, rule: { label: "Hairline", description: "Space with a thin rule in the middle." } },
  schema: spacerSchema,
  supports: { anchor: false, theme: false },
  preview: { props: { size: "md" } },
  component: asBlock((p: Props<z.output<typeof spacerSchema>>) => h(SpacerWidget, { size: p.size, rule: p.variant === "rule", frame: isTop(p) })),
});

/* ------------------------------------------------------------------ video */

const VIDEO_HOSTS = {
  youtube: /^https:\/\/(www\.|m\.)?(youtube\.com|youtube-nocookie\.com|youtu\.be)\//i,
  vimeo: /^https:\/\/(player\.)?vimeo\.com\//i,
  file: /^(https:\/\/[^\s]+|\/[^\s]*)\.(mp4|webm)(\?[^\s]*)?$/i,
} as const;
const videoSourceSchema = z
  .object({ provider: z.enum(["youtube", "vimeo", "file"]), url: z.string().min(1).max(500) })
  .refine((v) => VIDEO_HOSTS[v.provider].test(v.url), { message: "Use a YouTube or Vimeo link, or an https .mp4 / .webm file.", path: ["url"] })
  .meta({ title: "Video", description: "YouTube, Vimeo or an .mp4/.webm file.", vamos: { field: "embed", allow: ["youtube", "vimeo", "file"], label: "Video", help: "YouTube, Vimeo or an .mp4/.webm file." } });

const videoSchema = z.object({
  video: videoSourceSchema,
  title: f.text({ max: 120, label: "What the video shows", help: "Names the player for screen readers and the play button." }),
  poster: f.image({ label: "Poster image", help: "Shown until the visitor presses play; nothing loads from the video host before that." }).optional(),
  ratio: f.select(["16:9", "4:3", "1:1", "9:16", "21:9"], { label: "Shape" }).default("16:9"),
  caption: f.text({ max: 200, label: "Caption" }).optional(),
});
type VideoProps = z.output<typeof videoSchema>;

export const videoBlock = defineBlock({
  type: "video",
  version: 1,
  title: "Video",
  description: "A YouTube, Vimeo or self-hosted video that loads only when played.",
  category: "media",
  icon: "video",
  keywords: ["youtube", "vimeo", "film", "player", "video"],
  schema: videoSchema,
  fields: { video: { group: "Content" }, title: { group: "Content" }, poster: { group: "Content" }, caption: { group: "Content" }, ratio: { group: "Style" } },
  preview: {
    props: {
      video: { provider: "youtube", url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
      title: "Big Buck Bunny, a short open film by the Blender Foundation",
      caption: "Ten minutes, no dialogue. Loads from YouTube only after you press play.",
    },
  },
  component: asBlock((p: Props<VideoProps>) =>
    h(VideoWidget, {
      ...widget(p),
      video: p.video as VideoSource,
      title: p.title as string,
      poster: p.poster as ImageData | undefined,
      ratio: p.ratio,
      caption: p.caption as string | undefined,
    }),
  ),
});

/* ------------------------------------------------------------------ icon list */

const iconListSchema = z.object({
  items: f.list(
    f.group({
      text: f.text({ max: 160, label: "Text" }),
      icon: f.icon({ label: "Icon", help: "Leave empty to use the list's icon." }).optional(),
      href: href("Link").optional(),
      newTab: f.toggle({ label: "Open in a new tab" }).optional(),
    }),
    { min: 1, max: 20, itemLabel: "text", label: "Items" },
  ),
  icon: f.icon({ label: "List icon" }).default("check"),
  divided: f.toggle({ label: "Hairlines between items", variants: ["stack"] }).default(false),
});
type IconListProps = z.output<typeof iconListSchema>;

export const iconListBlock = defineBlock({
  type: "icon-list",
  version: 1,
  title: "Icon list",
  description: "Short facts, each with a small icon.",
  category: "content",
  icon: "list-checks",
  keywords: ["list", "checklist", "features", "liste"],
  variants: ["stack", "inline"],
  defaultVariant: "stack",
  variantMeta: { stack: { label: "One per line" }, inline: { label: "In a row", description: "Wraps onto new lines when narrow." } },
  schema: iconListSchema,
  fields: { items: { group: "Content" }, icon: { group: "Style" }, divided: { group: "Style" } },
  preview: {
    props: {
      items: [
        { text: "Replies within one working day" },
        { text: "Free parking behind the building", icon: "car" },
        { text: "Invoices sent by e-mail", icon: "receipt" },
        { text: "Card, bank transfer or cash on delivery", icon: "wallet" },
      ],
    },
  },
  component: asBlock((p: Props<IconListProps>) =>
    h(IconListWidget, {
      ...widget(p),
      items: p.items.map((it) => ({ text: it.text as string, icon: it.icon, href: it.href as string | undefined, newTab: it.newTab })),
      icon: p.icon,
      variant: (p.variant as "stack" | "inline" | undefined) ?? "stack",
      divided: p.divided,
    }),
  ),
});

/* ------------------------------------------------------------------ icon box */

const iconBoxSchema = z.object({
  index: f.text({ max: 6, localized: false, label: "Index", help: "A mono number (01) reads calmer than an icon; use one or the other." }).optional(),
  icon: f.icon({ label: "Icon" }).optional(),
  title: f.heading({ max: 80, label: "Title" }),
  text: f.text({ max: 400, multiline: true, label: "Text" }).optional(),
  link: f.link({ label: "Link" }).optional(),
  titleTag: titleTag(),
});
type IconBoxProps = z.output<typeof iconBoxSchema>;

export const iconBoxBlock = defineBlock({
  type: "icon-box",
  version: 1,
  title: "Icon box",
  description: "A titled point with an icon or index number, text and an optional link.",
  category: "content",
  icon: "square-dot",
  keywords: ["feature", "service", "step", "info box", "özellik"],
  variants: ["stacked", "side"],
  defaultVariant: "stacked",
  variantMeta: { stacked: { label: "Marker above" }, side: { label: "Marker beside" } },
  schema: iconBoxSchema,
  fields: { index: { group: "Content" }, icon: { group: "Content" }, title: { group: "Content" }, text: { group: "Content" }, link: { group: "Content" }, titleTag: { group: "Advanced" } },
  preview: { props: { index: "01", title: "Tell us what you *need*", text: "Send a photo or two lines about the job. We reply with a price range the same working day.", link: { href: "/contact", label: "Start a request" } } },
  lint: (p: IconBoxProps) => (p.index && p.icon ? [{ severity: "info", code: "two-markers", message: "Use an index number or an icon, not both; the index is shown.", path: "props.icon" }] : []),
  component: asBlock((p: Props<IconBoxProps>) =>
    h(IconBoxWidget, {
      ...widget(p),
      index: p.index as string | undefined,
      icon: p.icon,
      title: p.title as string,
      text: p.text as string | undefined,
      link: p.link ? { href: p.link.href as string, label: p.link.label as string, newTab: p.link.newTab } : undefined,
      titleTag: p.titleTag,
      variant: (p.variant as "stacked" | "side" | undefined) ?? "stacked",
    }),
  ),
});

/* ------------------------------------------------------------------ tabs */

const tabsSchema = z.object({
  items: f.list(f.group({ label: f.text({ max: 40, label: "Tab label" }), body: f.rich({ ...RICH, label: "Panel" }) }), { min: 2, max: 8, itemLabel: "label", label: "Tabs" }),
  label: f.text({ max: 80, label: "Accessible name", help: "What the tabs are about, for screen readers (“Delivery and returns”)." }).optional(),
});
type TabsProps = z.output<typeof tabsSchema>;

export const tabsBlock = defineBlock({
  type: "tabs",
  version: 1,
  title: "Tabs",
  description: "Related content in tabs. Every panel is in the page HTML; keyboard: arrows, Home, End.",
  category: "content",
  icon: "panel-top",
  keywords: ["tabs", "switch", "sekme"],
  variants: ["horizontal", "vertical"],
  defaultVariant: "horizontal",
  variantMeta: { horizontal: { label: "Tabs above" }, vertical: { label: "Tabs beside", description: "Beside the panel from 42rem." } },
  schema: tabsSchema,
  fields: { items: { group: "Content" }, label: { group: "Advanced" } },
  preview: {
    props: {
      label: "Delivery, returns and payment",
      items: [
        { label: "Delivery", body: richFromText("Orders placed before 2 pm on a weekday leave the same day. Delivery takes one to three working days.\n\nYou get a tracking link by e-mail as soon as the parcel is collected.") },
        { label: "Returns", body: richFromText("Changed your mind? Send it back unused within 14 days of delivery and we refund the full price, shipping included.") },
        { label: "Payment", body: richFromText("Card, bank transfer or cash on delivery. Instalments are available on orders over 1,000 TL with most Turkish bank cards.") },
      ],
    },
  },
  component: asBlock((p: Props<TabsProps>) =>
    h(TabsWidget, {
      ...widget(p),
      items: p.items.map((it) => ({ label: it.label as string, body: it.body as RichDoc })),
      label: p.label as string | undefined,
      variant: (p.variant as "horizontal" | "vertical" | undefined) ?? "horizontal",
    }),
  ),
});

/* ------------------------------------------------------------------ accordion */

const accordionSchema = z.object({
  items: f.list(f.group({ title: f.text({ max: 120, label: "Title" }), body: f.rich({ ...RICH, label: "Content" }) }), { min: 1, max: 24, itemLabel: "title", label: "Items" }),
  exclusive: f.toggle({ label: "One open at a time" }).default(true),
  openFirst: f.toggle({ label: "First item open" }).default(false),
  titleTag: titleTag(),
  faqSchema: f.toggle({ label: "Mark up as FAQ for search engines", help: "Adds FAQPage structured data. Only for real questions and answers." }).default(false),
});
type AccordionProps = z.output<typeof accordionSchema>;

export const accordionBlock = defineBlock({
  type: "accordion",
  version: 1,
  title: "Accordion",
  description: "Collapsible sections; works without JavaScript (native details/summary).",
  category: "content",
  icon: "chevrons-up-down",
  keywords: ["toggle", "collapse", "faq", "details", "akordeon"],
  variants: ["lines", "boxed"],
  defaultVariant: "lines",
  variantMeta: { lines: { label: "Hairlines" }, boxed: { label: "Boxed", description: "Each item on a quiet surface." } },
  schema: accordionSchema,
  fields: { items: { group: "Content" }, exclusive: { group: "Behaviour" }, openFirst: { group: "Behaviour" }, titleTag: { group: "Advanced" }, faqSchema: { group: "Advanced" } },
  preview: {
    props: {
      items: [
        { title: "How soon can you start?", body: richFromText("Most jobs are booked within a week. Urgent repairs: call before noon and we try to come the same day.") },
        { title: "Do you give a written price?", body: richFromText("Yes. You get the price in writing before any work starts, and it only changes if you ask for more.") },
        { title: "What does the warranty cover?", body: richFromText("Twelve months on the work and on the parts we supply. Keep the invoice; it is your warranty card.") },
      ],
    },
  },
  jsonLd: (p) =>
    p.faqSchema && p.items.length
      ? {
          "@type": "FAQPage",
          mainEntity: p.items.map((it) => ({ "@type": "Question", name: it.title, acceptedAnswer: { "@type": "Answer", text: richToText(it.body as RichDoc) } })),
        }
      : null,
  component: asBlock((p: Props<AccordionProps>) =>
    h(AccordionWidget, {
      ...widget(p),
      items: p.items.map((it) => ({ title: it.title as string, body: it.body as RichDoc })),
      exclusive: p.exclusive,
      openFirst: p.openFirst,
      titleTag: p.titleTag,
      variant: (p.variant as "lines" | "boxed" | undefined) ?? "lines",
    }),
  ),
});

/* ------------------------------------------------------------------ counter */

const counterSchema = z.object({
  value: f.number({ label: "Number", help: "Use the real figure (4.8, 1240), not a rounded “500+”." }),
  prefix: f.text({ max: 4, localized: false, label: "Before the number", placeholder: "₺" }).optional(),
  suffix: f.text({ max: 8, label: "After the number", placeholder: "%" }).optional(),
  label: f.text({ max: 80, label: "Label" }),
  source: f.text({ max: 120, label: "Source", help: "Where the figure comes from and when (D6: proof is concrete)." }).optional(),
  animate: f.toggle({ label: "Count up when scrolled into view", help: "Off by default; nothing else on the page should move." }).default(false),
  align: f.select(["start", "center", "end"], { label: "Alignment" }).default("start"),
});
type CounterProps = z.output<typeof counterSchema>;

export const counterBlock = defineBlock({
  type: "counter",
  version: 1,
  title: "Counter",
  description: "One figure with a label and its source.",
  category: "proof",
  icon: "hash",
  keywords: ["number", "stat", "figure", "sayaç", "istatistik"],
  schema: counterSchema,
  fields: { value: { group: "Content" }, prefix: { group: "Content" }, suffix: { group: "Content" }, label: { group: "Content" }, source: { group: "Content" }, animate: { group: "Behaviour" }, align: { group: "Style" } },
  preview: { props: { value: 4.8, suffix: "/5", label: "Average of 312 reviews", source: "Google Business Profile, Nov 2026" } },
  lint: (p: CounterProps) => {
    if (p.source) return [];
    const round = Math.abs(p.value) >= 100 && p.value % 100 === 0;
    return [
      round
        ? { code: "unsourced-figure", message: "A round number without a source reads as marketing; add where it comes from or use the exact figure.", path: "props.source" }
        : { severity: "info", code: "unsourced-figure", message: "Add a source (where and when the figure was measured).", path: "props.source" },
    ];
  },
  component: asBlock((p: Props<CounterProps>) =>
    h(CounterWidget, {
      ...widget(p),
      value: p.value,
      prefix: p.prefix as string | undefined,
      suffix: p.suffix as string | undefined,
      label: p.label as string,
      source: p.source as string | undefined,
      animate: p.animate,
      align: p.align,
    }),
  ),
});

/* ------------------------------------------------------------------ progress */

const progressSchema = z.object({
  items: f.list(f.group({ label: f.text({ max: 80, label: "Label" }), value: f.number({ min: 0, max: 100, label: "Percent" }) }), { min: 1, max: 12, itemLabel: "label", label: "Bars" }),
  showValue: f.toggle({ label: "Show the percentage" }).default(true),
  tone: f.select(["neutral", "accent"], { label: "Colour", help: "Keep the accent for one thing per section." }).default("neutral"),
});
type ProgressProps = z.output<typeof progressSchema>;

export const progressBlock = defineBlock({
  type: "progress",
  version: 1,
  title: "Progress bars",
  description: "Labelled percentages as bars.",
  category: "proof",
  icon: "chart-bar",
  keywords: ["progress", "bar", "percent", "skill", "ilerleme"],
  variants: ["bar", "line"],
  defaultVariant: "bar",
  variantMeta: { bar: { label: "Bar" }, line: { label: "Thin line" } },
  schema: progressSchema,
  fields: { items: { group: "Content" }, showValue: { group: "Style" }, tone: { group: "Style" } },
  preview: {
    props: {
      items: [
        { label: "Orders shipped the same day", value: 92 },
        { label: "Repairs finished within 48 hours", value: 78 },
        { label: "Customers who came back within a year", value: 64 },
      ],
    },
  },
  component: asBlock((p: Props<ProgressProps>) =>
    h(ProgressWidget, {
      ...widget(p),
      items: p.items.map((it) => ({ label: it.label as string, value: it.value })),
      showValue: p.showValue,
      tone: p.tone,
      variant: (p.variant as "bar" | "line" | undefined) ?? "bar",
    }),
  ),
});

/* ------------------------------------------------------------------ testimonial */

const testimonialSchema = z.object({
  quote: f.text({ max: 600, multiline: true, label: "Quote", help: "Their words, lightly trimmed. Specific beats glowing." }),
  name: f.text({ max: 60, localized: false, label: "Name" }),
  role: f.text({ max: 80, label: "Role or context", placeholder: "Customer since 2023" }).optional(),
  avatar: f.image({ aspect: "1:1", label: "Photo" }).optional(),
  rating: f.number({ min: 1, max: 5, label: "Rating (1–5)", help: "Shown only with a source." }).optional(),
  source: f.text({ max: 60, label: "Where the review was left", placeholder: "Google reviews" }).optional(),
});
type TestimonialProps = z.output<typeof testimonialSchema>;

export const testimonialBlock = defineBlock({
  type: "testimonial",
  version: 1,
  title: "Testimonial",
  description: "One customer quote with name and an optional sourced rating.",
  category: "proof",
  icon: "quote",
  keywords: ["review", "quote", "customer", "yorum", "referans"],
  variants: ["quote", "card"],
  defaultVariant: "quote",
  variantMeta: { quote: { label: "Large quote" }, card: { label: "Card", description: "On a quiet surface; use sparingly (D6-1)." } },
  schema: testimonialSchema,
  fields: { quote: { group: "Content" }, name: { group: "Content" }, role: { group: "Content" }, avatar: { group: "Content" }, rating: { group: "Content" }, source: { group: "Content" } },
  preview: {
    props: {
      quote: "They called back the same afternoon, explained both options with a price for each, and the work was done by Friday.",
      name: "Selin Arıkan",
      role: "Customer since 2023",
      rating: 5,
      source: "Google reviews",
    },
  },
  lint: (p: TestimonialProps) =>
    p.rating !== undefined && !p.source ? [{ code: "rating-without-source", message: "Star ratings are shown only with a source; add where the review was left.", path: "props.source" }] : [],
  component: asBlock((p: Props<TestimonialProps>) =>
    h(TestimonialWidget, {
      ...widget(p),
      quote: p.quote as string,
      name: p.name as string,
      role: p.role as string | undefined,
      avatar: p.avatar as ImageData | undefined,
      rating: p.rating,
      source: p.source as string | undefined,
      variant: (p.variant as "quote" | "card" | undefined) ?? "quote",
    }),
  ),
});

/* ------------------------------------------------------------------ social icons */

const socialIconsSchema = z.object({
  links: f.social({ label: "Profiles", max: 12 }),
  size: f.select(["sm", "md", "lg"], { label: "Icon size" }).default("md"),
  align: f.select(["start", "center", "end"], { label: "Alignment" }).default("start"),
  label: f.text({ max: 60, label: "Accessible name", placeholder: "Social media" }).optional(),
});
type SocialIconsProps = z.output<typeof socialIconsSchema>;

export const socialIconsBlock = defineBlock({
  type: "social-icons",
  version: 1,
  title: "Social icons",
  description: "Links to social profiles with monochrome brand marks.",
  category: "site",
  icon: "share-2",
  keywords: ["social", "instagram", "linkedin", "follow", "sosyal medya"],
  variants: ["icons", "labels"],
  defaultVariant: "icons",
  variantMeta: { icons: { label: "Icons only" }, labels: { label: "Icons with names" } },
  schema: socialIconsSchema,
  fields: { links: { group: "Content" }, size: { group: "Style" }, align: { group: "Style" }, label: { group: "Advanced" } },
  preview: {
    props: {
      links: [
        { network: "instagram", href: "https://www.instagram.com/example" },
        { network: "linkedin", href: "https://www.linkedin.com/company/example" },
        { network: "youtube", href: "https://www.youtube.com/@example" },
      ],
    },
  },
  lint: (p: SocialIconsProps) => (p.links.length ? [] : [{ code: "empty-social", message: "Add at least one profile or remove the block.", path: "props.links" }]),
  component: asBlock((p: Props<SocialIconsProps>) =>
    h(SocialIconsWidget, {
      ...widget(p),
      links: p.links as { network: BrandName; href: string }[],
      variant: (p.variant as "icons" | "labels" | undefined) ?? "icons",
      size: p.size,
      align: p.align,
      label: p.label as string | undefined,
    }),
  ),
});

/* ------------------------------------------------------------------ map */

const mapSchema = z.object({
  query: f.text({ max: 160, label: "Address or place", help: "What the map searches for (street, number, district, city)." }),
  provider: f.select(["google", "osm"], { label: "Map provider", help: "OpenStreetMap needs coordinates." }).default("google"),
  geo: f
    .group({ lat: f.number({ min: -90, max: 90, label: "Latitude" }), lng: f.number({ min: -180, max: 180, label: "Longitude" }) }, { label: "Coordinates", help: "Optional for Google, required for OpenStreetMap." })
    .optional(),
  zoom: f.number({ min: 3, max: 20, int: true, label: "Zoom" }).default(15),
  title: f.text({ max: 120, label: "Map title", help: "Read by screen readers (“Map: our shop near the ferry pier”)." }),
  ratio: f.select(["16:9", "4:3", "1:1", "21:9"], { label: "Shape" }).default("16:9"),
  preview: f.image({ label: "Preview image", help: "Shown until the visitor loads the map; the provider sees nothing before that." }).optional(),
  showLink: f.toggle({ label: "Show an “open in maps” link" }).default(true),
});
type MapProps = z.output<typeof mapSchema>;

export const mapEmbedBlock = defineBlock({
  type: "map-embed",
  version: 1,
  title: "Map",
  description: "A Google Maps or OpenStreetMap map that loads on click.",
  category: "embed",
  icon: "map",
  keywords: ["map", "location", "directions", "harita", "konum"],
  schema: mapSchema,
  fields: { query: { group: "Content" }, provider: { group: "Content" }, geo: { group: "Content" }, title: { group: "Content" }, zoom: { group: "Style" }, ratio: { group: "Style" }, preview: { group: "Style" }, showLink: { group: "Style" } },
  preview: { props: { query: "Galata Tower, Istanbul", title: "Map: the shop two minutes from Galata Tower", zoom: 16 } },
  lint: (p: MapProps) => (p.provider === "osm" && !p.geo ? [{ code: "map-needs-coordinates", message: "OpenStreetMap needs coordinates; only the link is shown until you add them.", path: "props.geo" }] : []),
  component: asBlock((p: Props<MapProps>) =>
    h(MapEmbedWidget, {
      ...widget(p),
      query: p.query as string,
      provider: p.provider,
      geo: p.geo,
      zoom: p.zoom,
      title: p.title as string,
      ratio: p.ratio,
      preview: p.preview as ImageData | undefined,
      showLink: p.showLink,
    }),
  ),
});

/* ------------------------------------------------------------------ HTML embed (opt-in) */

const htmlEmbedSchema = z.object({
  html: z
    .string()
    .max(20000)
    .meta({
      title: "HTML",
      description: "Sanitized on every render: scripts, styles, event handlers, forms and unsafe links are removed.",
      vamos: { field: "text", localized: false, multiline: true, widget: "code", label: "HTML", help: "Sanitized on every render: scripts, styles, event handlers, forms and unsafe links are removed." },
    }),
});
type HtmlEmbedProps = z.output<typeof htmlEmbedSchema>;

export interface HtmlEmbedOptions extends SanitizeHtmlOptions {}

/**
 * The `html-embed` definition. Opt-in only: put it in a registry when the site owner accepts that
 * editors can publish (sanitized) raw markup. Without it, stored `html-embed` nodes render as
 * unknown blocks (notice in edit mode, nothing on the site).
 *
 * ```ts
 * const registry = createLayoutRegistry({ htmlEmbed: { allowIframeHosts: ["calendly.com"] } });
 * ```
 */
export function createHtmlEmbedBlock(opts: HtmlEmbedOptions = {}) {
  return defineBlock({
    type: "html-embed",
    version: 1,
    title: "HTML embed",
    description: "Sanitized custom HTML. Off unless the site enables it.",
    category: "embed",
    icon: "code",
    keywords: ["html", "code", "embed", "custom", "kod"],
    schema: htmlEmbedSchema,
    fields: { html: { group: "Content", widget: "code" } },
    preview: { props: { html: '<p>Opening hours may change on public holidays. <a href="/contact">Ask us</a> before you visit.</p>' } },
    lint: (p: HtmlEmbedProps) => {
      const issues: LintIssueInput[] = [];
      if (/<script\b/i.test(p.html)) issues.push({ code: "html-script-removed", message: "Scripts are removed from HTML embeds. Add tracking or widgets through the site's script settings.", path: "props.html" });
      if (/\son[a-z]+\s*=/i.test(p.html) || /\sstyle\s*=/i.test(p.html)) issues.push({ severity: "info", code: "html-attributes-removed", message: "Inline styles and event handlers are removed.", path: "props.html" });
      if (/<iframe\b/i.test(p.html) && !opts.allowIframeHosts?.length) issues.push({ code: "html-iframe-removed", message: "Iframes are removed; use the video or map block, or allow the host in the site settings.", path: "props.html" });
      return issues;
    },
    component: asBlock((p: Props<HtmlEmbedProps>) => h(HtmlEmbedWidget, { ...widget(p), html: p.html, enabled: true, allowIframeHosts: opts.allowIframeHosts })),
  });
}

/* ------------------------------------------------------------------ registry */

/** Every layout & widget definition except the opt-in `html-embed`. */
export const layoutBlocks: readonly AnyBlockDefinition[] = [
  containerBlock,
  columnsBlock,
  columnBlock,
  buttonBlock,
  imageBlock,
  spacerBlock,
  videoBlock,
  iconListBlock,
  iconBoxBlock,
  tabsBlock,
  accordionBlock,
  counterBlock,
  progressBlock,
  testimonialBlock,
  socialIconsBlock,
  mapEmbedBlock,
];

export interface LayoutBlocksOptions {
  /**
   * Adds the `html-embed` block. Off by default: raw HTML is sanitized, but it still lets editors
   * publish markup the kit did not design. `true` or the sanitizer options (iframe hosts).
   */
  htmlEmbed?: boolean | HtmlEmbedOptions;
}

/** The layout definitions, plus `html-embed` when explicitly enabled. */
export function createLayoutBlocks(opts: LayoutBlocksOptions = {}): readonly AnyBlockDefinition[] {
  if (!opts.htmlEmbed) return layoutBlocks;
  return [...layoutBlocks, createHtmlEmbedBlock(opts.htmlEmbed === true ? {} : opts.htmlEmbed)];
}

/** A registry of just these blocks (no `html-embed`). Combine: `createRegistry([...siteBlocks1, ...layoutBlocks])`. */
export const layoutRegistry: BlockRegistry = createRegistry(layoutBlocks);

/** A registry of the layout blocks with options (`{ htmlEmbed: true }`). */
export function createLayoutRegistry(opts: LayoutBlocksOptions = {}): BlockRegistry {
  return createRegistry(createLayoutBlocks(opts));
}

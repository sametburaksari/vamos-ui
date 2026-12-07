// Widget blocks (layer 1): small building pieces for containers and columns — button, image,
// spacer, video, icon list, icon box, tabs, accordion, counter, progress, testimonial, social
// icons, map and HTML embed. Server components; the video/map facades and the tabs are small
// client islands. Inside a layout they render bare; with `frame` (top of a page) they get a
// Section + Container. Icons are plain lucide strokes, never boxed (D6-3).

import * as React from "react";
import { MapPin, Play } from "lucide-react";
import { cn } from "../../lib/cn";
import { BlockImage, type ImageAspect } from "../block-image";
import { BlockLink } from "../block-link";
import { renderEmphasis } from "../block-heading";
import { RichText } from "../rich-text";
import { isExternalUrl } from "../schema/safety";
import { sanitizeHtml, type SanitizeHtmlOptions } from "../schema/sanitize-html";
import { CountUp } from "../../motion/count-up";
import { SiteIcon } from "./_site-icon-1";
import { EmbedFacade } from "./embed-facade";
import { StarRating } from "./star-rating";
import { BrandIcon, BRAND_NAMES, type BrandName } from "./shared/brand-icons";
import { LayoutTabs } from "./layout-tabs";
import { WidgetFrame } from "./layout";
import { layoutText, type LayoutBlockLabels } from "./shared/labels-layout";
import type { BlockAdapters, BlockBaseProps, ImageData } from "../types";
import type { CtaStyle } from "../schema/types";
import type { RichDoc } from "../schema/rich-doc";

export interface WidgetProps extends Pick<BlockBaseProps, "id" | "theme" | "anchor" | "editMode" | "locale" | "className"> {
  /** Top of a page region: wrap in Section + Container. The renderer sets it for top-level nodes. */
  frame?: boolean;
  labels?: LayoutBlockLabels | Record<string, unknown>;
  components?: BlockAdapters;
}

export type WidgetAlign = "start" | "center" | "end" | "stretch";
export type TitleTag = "h2" | "h3" | "h4" | "p";
const fieldAttr = (editMode: boolean | undefined, path: string) => (editMode ? { "data-field": `props.${path}` } : undefined);
const alignText: Record<WidgetAlign, string> = { start: "items-start text-start", center: "items-center text-center", end: "items-end text-end", stretch: "items-stretch" };
const frameOf = (p: WidgetProps, type: string) => ({ frame: p.frame, theme: p.theme, anchor: p.anchor, id: p.id, type, editMode: p.editMode, components: p.components });

/* ------------------------------------------------------------------ button */

export interface ButtonWidgetProps extends WidgetProps {
  href: string;
  label: React.ReactNode;
  newTab?: boolean;
  /** primary (one per section), secondary or link. Default `"primary"`. */
  appearance?: CtaStyle;
  size?: "md" | "lg" | "xl";
  align?: WidgetAlign;
  /** Lucide icon after the label (`arrow-right`). */
  icon?: string;
}

/** One call to action. Server component. */
export function ButtonWidget(p: ButtonWidgetProps) {
  const { href, label, newTab, appearance = "primary", size = "lg", align = "start", icon } = p;
  return (
    <WidgetFrame {...frameOf(p, "button")}>
      <div className={cn("vb-widget-align flex", p.className)} data-align={align}>
        <BlockLink href={href} newTab={newTab} appearance={appearance} size={size} components={p.components} labels={p.labels as never} locale={p.locale} editMode={p.editMode} field="props.cta">
          {label}
          {icon ? <SiteIcon icon={icon} className="size-4 text-current" /> : null}
        </BlockLink>
      </div>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ image */

export interface ImageWidgetProps extends WidgetProps {
  image?: ImageData;
  /** Crop ratio. Default `"auto"` (the image's own). */
  ratio?: "auto" | Exclude<ImageAspect, number>;
  caption?: React.ReactNode;
  href?: string;
  newTab?: boolean;
  rounded?: boolean;
  /** Above the fold. */
  priority?: boolean;
  /** Responsive `sizes`. Default: half the viewport on wide screens. */
  sizes?: string;
}

/** A single image with optional crop, caption and link. Server component. */
export function ImageWidget(p: ImageWidgetProps) {
  const { image, ratio = "auto", caption, href, newTab, rounded = true, priority, sizes = "(min-width: 72rem) 50vw, 100vw" } = p;
  const img = (
    <BlockImage
      {...(image ?? {})}
      aspect={ratio === "auto" ? undefined : ratio}
      className={cn(rounded && "rounded-ui")}
      sizes={sizes}
      priority={priority}
      components={p.components}
      labels={p.labels as never}
      locale={p.locale}
      editMode={p.editMode}
      field="props.image"
    />
  );
  const body = href ? (
    <BlockLink href={href} newTab={newTab} components={p.components} labels={p.labels as never} locale={p.locale} className="block rounded-ui focus-ring">
      {img}
    </BlockLink>
  ) : (
    img
  );
  return (
    <WidgetFrame {...frameOf(p, "image")}>
      {caption ? (
        <figure className={cn("vb-figure flex flex-col gap-3", p.className)}>
          {body}
          <figcaption className="text-small text-fg-muted" {...fieldAttr(p.editMode, "caption")}>
            {caption}
          </figcaption>
        </figure>
      ) : p.className ? (
        <div className={p.className}>{body}</div>
      ) : (
        body
      )}
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ spacer */

export interface SpacerWidgetProps extends Pick<WidgetProps, "frame" | "className"> {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  /** A hairline through the middle. */
  rule?: boolean;
}

/** Vertical space, optionally with a hairline. Hidden from assistive tech. Server component. */
export function SpacerWidget({ size = "md", rule, frame, className }: SpacerWidgetProps) {
  const el = <div aria-hidden="true" className={cn("vb-spacer", className)} data-size={size} data-rule={rule ? "" : undefined} />;
  return frame ? <div className="vb-container">{el}</div> : el;
}

/* ------------------------------------------------------------------ video */

export interface VideoSource {
  provider: "youtube" | "vimeo" | "file";
  url: string;
}

/** Privacy-friendly player URL: youtube-nocookie, Vimeo with Do Not Track; files as given. */
export function videoPlayerUrl(v: VideoSource): string {
  if (v.provider === "youtube") {
    const id = /(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([\w-]{6,})/.exec(v.url)?.[1];
    return id ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0` : v.url;
  }
  if (v.provider === "vimeo") {
    const id = /vimeo\.com\/(?:video\/)?(\d+)/.exec(v.url)?.[1];
    return id ? `https://player.vimeo.com/video/${id}?autoplay=1&dnt=1` : v.url;
  }
  return v.url;
}

const ratioCss = (r: string) => r.replace(":", " / ");

export interface VideoWidgetProps extends WidgetProps {
  video: VideoSource;
  /** What the video shows ("A tour of the workshop"). The iframe title and play button name. */
  title: string;
  poster?: ImageData;
  ratio?: "16:9" | "4:3" | "1:1" | "9:16" | "21:9";
  caption?: React.ReactNode;
}

/** A YouTube / Vimeo / file video behind a click-to-load facade (no third-party request before the click). */
export function VideoWidget(p: VideoWidgetProps) {
  const { video, title, poster, ratio = "16:9", caption } = p;
  const t = layoutText(p.labels, p.locale);
  return (
    <WidgetFrame {...frameOf(p, "video")}>
      <figure className={cn("flex flex-col gap-3", p.className)}>
        <div className="vb-video relative overflow-hidden rounded-ui bg-surface-2" style={{ aspectRatio: ratioCss(ratio) }} {...fieldAttr(p.editMode, "video")}>
          <EmbedFacade kind={video.provider === "file" ? "video" : "iframe"} src={videoPlayerUrl(video)} title={title} buttonLabel={t("playVideo", { title })} className="absolute inset-0">
            {poster?.src ? <BlockImage {...poster} decorative aspect={ratio === "9:16" ? 9 / 16 : ratio} className="absolute inset-0 size-full" sizes="(min-width: 72rem) 60vw, 100vw" components={p.components} /> : null}
            <span className="absolute start-4 bottom-4 inline-flex max-w-[calc(100%-2rem)] items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-small font-medium text-fg transition-colors group-hover/facade:bg-hover">
              <Play aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
              <span className="truncate">{title}</span>
            </span>
          </EmbedFacade>
        </div>
        {caption ? <figcaption className="text-small text-fg-muted">{caption}</figcaption> : null}
      </figure>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ map */

export interface MapEmbedWidgetProps extends WidgetProps {
  /** Address or place name ("Kordon Boyu 14, İzmir"). */
  query: string;
  /** Google Maps (keyless embed) or OpenStreetMap (needs `geo`). Default `"google"`. */
  provider?: "google" | "osm";
  geo?: { lat: number; lng: number };
  zoom?: number;
  /** The iframe title ("Map: our workshop in Bornova"). */
  title: string;
  ratio?: "16:9" | "4:3" | "1:1" | "21:9";
  /** Static image shown before the map loads. */
  preview?: ImageData;
  /** Link to open the place in the provider's site. Default true. */
  showLink?: boolean;
}

/** Embed and "open" URLs for a map widget. Built from data, never taken from editors as raw iframe URLs. */
export function mapWidgetUrls(p: Pick<MapEmbedWidgetProps, "query" | "provider" | "geo" | "zoom">): { embed?: string; open: string; providerName: string } {
  const zoom = Math.min(20, Math.max(3, Math.round(p.zoom ?? 15)));
  if (p.provider === "osm") {
    const g = p.geo;
    if (!g) return { open: `https://www.openstreetmap.org/search?query=${encodeURIComponent(p.query)}`, providerName: "OpenStreetMap" };
    const d = 0.004 * 2 ** (16 - zoom);
    return {
      embed: `https://www.openstreetmap.org/export/embed.html?bbox=${g.lng - d}%2C${g.lat - d}%2C${g.lng + d}%2C${g.lat + d}&layer=mapnik&marker=${g.lat}%2C${g.lng}`,
      open: `https://www.openstreetmap.org/?mlat=${g.lat}&mlon=${g.lng}#map=${zoom}/${g.lat}/${g.lng}`,
      providerName: "OpenStreetMap",
    };
  }
  const q = p.geo ? `${p.geo.lat},${p.geo.lng}` : p.query;
  return {
    embed: `https://www.google.com/maps?q=${encodeURIComponent(q)}&z=${zoom}&output=embed`,
    open: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.geo ? q : p.query)}`,
    providerName: "Google Maps",
  };
}

/** A map behind a click-to-load facade (the provider sees nothing before the click, D4). */
export function MapEmbedWidget(p: MapEmbedWidgetProps) {
  const { query, title, ratio = "16:9", preview, showLink = true } = p;
  const t = layoutText(p.labels, p.locale);
  const urls = mapWidgetUrls(p);
  return (
    <WidgetFrame {...frameOf(p, "map-embed")}>
      <div className={cn("flex flex-col gap-3", p.className)}>
        {urls.embed ? (
          <div className="vb-map relative overflow-hidden rounded-ui bg-surface-2" style={{ aspectRatio: ratioCss(ratio) }} {...fieldAttr(p.editMode, "query")}>
            <EmbedFacade kind="iframe" src={urls.embed} title={title} buttonLabel={t("loadMap", { title })} allow="fullscreen" className="absolute inset-0">
              {preview?.src ? <BlockImage {...preview} decorative aspect={ratio} className="absolute inset-0 size-full grayscale" sizes="(min-width: 72rem) 60vw, 100vw" components={p.components} /> : null}
              <span className="absolute inset-x-4 bottom-4 flex flex-col items-start gap-1">
                <span className="inline-flex max-w-full items-center gap-2 rounded-full border border-line bg-surface px-4 py-2 text-small font-medium text-fg transition-colors group-hover/facade:bg-hover">
                  <MapPin aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
                  <span className="truncate">{query}</span>
                </span>
                <span className="rounded-ui-sm bg-surface px-2 py-0.5 text-[0.75rem] text-fg-muted">{t("loadMapHint", { provider: urls.providerName })}</span>
              </span>
            </EmbedFacade>
          </div>
        ) : null}
        {showLink ? (
          <p className="text-small">
            <BlockLink href={urls.open} newTab appearance="link" components={p.components} labels={p.labels as never} locale={p.locale}>
              {t("openMap", { provider: urls.providerName })}
            </BlockLink>
          </p>
        ) : null}
      </div>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ icon list */

export interface IconListItem {
  text: React.ReactNode;
  icon?: string;
  href?: string;
  newTab?: boolean;
}

export interface IconListWidgetProps extends WidgetProps {
  items: IconListItem[];
  /** Default icon for items without their own. Default `"check"`. */
  icon?: string;
  /** stack: one per line · inline: wrapping row. Default `"stack"`. */
  variant?: "stack" | "inline";
  /** Hairlines between stacked items. */
  divided?: boolean;
}

/** Short facts with an icon each ("Free parking on site"). Server component. */
export function IconListWidget(p: IconListWidgetProps) {
  const { items, icon = "check", variant = "stack", divided } = p;
  return (
    <WidgetFrame {...frameOf(p, "icon-list")}>
      <ul role="list" className={cn(variant === "inline" ? "flex flex-wrap gap-x-7 gap-y-3" : cn("flex flex-col", divided ? "border-y border-line [&>li+li]:border-t [&>li+li]:border-line [&>li]:py-3" : "gap-3"), p.className)}>
        {items.map((it, i) => (
          <li key={i} className="flex items-start gap-3 text-body text-fg" {...fieldAttr(p.editMode, `items.${i}.text`)}>
            <SiteIcon icon={it.icon ?? icon} className="mt-[0.2em]" />
            <span className="min-w-0 text-pretty">
              {it.href ? (
                <BlockLink href={it.href} newTab={it.newTab} components={p.components} labels={p.labels as never} locale={p.locale} className="underline decoration-line underline-offset-[0.25em] transition-colors hover:decoration-current focus-ring rounded-[2px]">
                  {it.text}
                </BlockLink>
              ) : (
                it.text
              )}
            </span>
          </li>
        ))}
      </ul>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ icon box */

export interface IconBoxWidgetProps extends WidgetProps {
  title: React.ReactNode;
  text?: React.ReactNode;
  icon?: string;
  /** A mono index ("01") instead of an icon — preferred over icons (D6-3). */
  index?: string;
  link?: { href: string; label: React.ReactNode; newTab?: boolean };
  /** Element of the title. Default `"h3"`. */
  titleTag?: TitleTag;
  /** stacked: marker above · side: marker beside the text. Default `"stacked"`. */
  variant?: "stacked" | "side";
}

/** A titled point with an icon or index, text and an optional link. Server component. */
export function IconBoxWidget(p: IconBoxWidgetProps) {
  const { title, text, icon, index, link, titleTag = "h3", variant = "stacked" } = p;
  const Tag = titleTag;
  const marker = index ? (
    <span className="font-mono text-eyebrow tracking-[0.08em] text-fg-muted tabular-nums" {...fieldAttr(p.editMode, "index")}>
      {index}
    </span>
  ) : icon ? (
    <SiteIcon icon={icon} className={variant === "side" ? "mt-[0.3em]" : undefined} />
  ) : null;
  return (
    <WidgetFrame {...frameOf(p, "icon-box")}>
      <div className={cn("flex gap-4", variant === "side" ? "flex-row items-start" : "flex-col", p.className)}>
        {marker}
        <div className="flex min-w-0 flex-col gap-2">
          <Tag className="text-h3 font-semibold tracking-[-0.012em] text-fg text-balance" {...fieldAttr(p.editMode, "title")}>
            {renderEmphasis(title)}
          </Tag>
          {text ? (
            <p className="max-w-[60ch] text-body text-fg-muted text-pretty" {...fieldAttr(p.editMode, "text")}>
              {text}
            </p>
          ) : null}
          {link ? (
            <p className="mt-1">
              <BlockLink href={link.href} newTab={link.newTab} appearance="link" components={p.components} labels={p.labels as never} locale={p.locale} editMode={p.editMode} field="props.link">
                {link.label}
              </BlockLink>
            </p>
          ) : null}
        </div>
      </div>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ tabs */

export interface TabsWidgetItem {
  label: string;
  body: RichDoc | string;
}

export interface TabsWidgetProps extends WidgetProps {
  items: TabsWidgetItem[];
  /** horizontal: tabs above the panel · vertical: tabs beside it on wide containers. Default `"horizontal"`. */
  variant?: "horizontal" | "vertical";
  /** Accessible name of the tab list. */
  label?: string;
}

/**
 * Tabbed content. WAI-ARIA tabs (arrow keys, Home / End) through the kit's Tabs island; every
 * panel is server-rendered into the HTML, so all text stays indexable and works before hydration
 * (the first tab shows). Server component around a client island.
 */
export function TabsWidget(p: TabsWidgetProps) {
  const { items, variant = "horizontal", label } = p;
  const auto = React.useId();
  const base = (p.id ?? `tabs-${auto}`).replace(/[^a-zA-Z0-9_-]/g, "");
  return (
    <WidgetFrame {...frameOf(p, "tabs")}>
      <LayoutTabs
        className={p.className}
        label={label}
        orientation={variant === "vertical" ? "vertical" : "horizontal"}
        items={items.map((it, i) => ({
          value: `${base}-${i}`,
          label: it.label,
          field: p.editMode ? `props.items.${i}.label` : undefined,
          panel: <RichText doc={it.body} components={p.components} labels={p.labels as never} locale={p.locale} editMode={p.editMode} field={`props.items.${i}.body`} />,
        }))}
      />
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ accordion */

export interface AccordionWidgetItem {
  title: React.ReactNode;
  body: RichDoc | string;
}

export interface AccordionWidgetProps extends WidgetProps {
  items: AccordionWidgetItem[];
  /** Only one item open at a time (native `<details name>`). Default true. */
  exclusive?: boolean;
  openFirst?: boolean;
  titleTag?: TitleTag;
  /** lines: hairlines between items · boxed: each item on a quiet surface. Default `"lines"`. */
  variant?: "lines" | "boxed";
}

/**
 * Collapsible sections — 0 JS: native `<details>`/`<summary>` (Enter / Space toggle, closed
 * content stays findable by in-page search), same marker and motion as the FAQ block.
 */
export function AccordionWidget(p: AccordionWidgetProps) {
  const { items, exclusive = true, openFirst, titleTag = "h3", variant = "lines" } = p;
  const auto = React.useId();
  const base = (p.id ?? `acc-${auto}`).replace(/[^a-zA-Z0-9_-]/g, "");
  const Tag = titleTag;
  return (
    <WidgetFrame {...frameOf(p, "accordion")}>
      <div className={cn("vb-accordion flex flex-col", variant === "lines" ? "border-b border-line" : "gap-2", p.className)}>
        {items.map((it, i) => (
          <details
            key={i}
            name={exclusive ? `${base}-acc` : undefined}
            open={openFirst && i === 0 ? true : undefined}
            className={cn("vb-faq-item group/faq", variant === "lines" ? "border-t border-line" : "rounded-ui bg-surface-2 px-5")}
          >
            <summary className={cn("vb-faq-q flex cursor-pointer list-none items-start justify-between gap-6 text-start focus-ring rounded-[2px]", variant === "lines" ? "py-5" : "py-4")}>
              <Tag className="text-h3 font-semibold tracking-[-0.012em] text-fg text-balance" {...fieldAttr(p.editMode, `items.${i}.title`)}>
                {it.title}
              </Tag>
              <span aria-hidden className="vb-faq-marker relative mt-[0.45em] size-3.5 shrink-0" />
            </summary>
            <div className="vb-faq-a max-w-[64ch] pb-6 pe-10">
              <RichText doc={it.body} components={p.components} labels={p.labels as never} locale={p.locale} editMode={p.editMode} field={`props.items.${i}.body`} />
            </div>
          </details>
        ))}
      </div>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ counter */

export interface CounterWidgetProps extends WidgetProps {
  value: number;
  /** Before the number ("₺"). */
  prefix?: string;
  /** After the number ("%", "min", "k"). */
  suffix?: string;
  label: React.ReactNode;
  /** Where the figure comes from ("Google Business Profile, Nov 2026") — D6-8. */
  source?: React.ReactNode;
  /** Count up once when scrolled into view (reduced motion shows the value at once). Default false. */
  animate?: boolean;
  align?: Exclude<WidgetAlign, "stretch">;
}

/** One sourced figure. Intl-formatted, tabular. Server component (CountUp island only with `animate`). */
export function CounterWidget(p: CounterWidgetProps) {
  const { value, prefix, suffix, label, source, animate, align = "start" } = p;
  const locale = p.locale ?? "en-US";
  const decimals = Math.min(2, (String(value).split(".")[1] ?? "").length);
  const formatted = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value);
  return (
    <WidgetFrame {...frameOf(p, "counter")}>
      <div className={cn("vb-counter flex flex-col gap-1.5", alignText[align], p.className)}>
        <p className="font-display text-display-l leading-none tracking-[-0.02em] text-fg tabular-nums" {...fieldAttr(p.editMode, "value")}>
          {prefix ? <span>{prefix}</span> : null}
          {animate ? <CountUp value={value} locale={locale} /> : formatted}
          {suffix ? <span className="ms-0.5 text-[0.55em] align-[0.55em]">{suffix}</span> : null}
        </p>
        <p className="text-body text-fg-muted" {...fieldAttr(p.editMode, "label")}>
          {label}
        </p>
        {source ? <p className="font-mono text-eyebrow tracking-[0.04em] text-fg-subtle">{source}</p> : null}
      </div>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ progress */

export interface ProgressWidgetItem {
  label: React.ReactNode;
  /** 0–100. */
  value: number;
}

export interface ProgressWidgetProps extends WidgetProps {
  items: ProgressWidgetItem[];
  showValue?: boolean;
  /** neutral (ink) or accent fill. Default `"neutral"` — keep accent to ~10% of a section (D6-4). */
  tone?: "neutral" | "accent";
  /** bar: 6px track · line: 2px rule. Default `"bar"`. */
  variant?: "bar" | "line";
}

/** Labelled progress bars (`role="progressbar"` with a percent value text). Server component. */
export function ProgressWidget(p: ProgressWidgetProps) {
  const { items, showValue = true, tone = "neutral", variant = "bar" } = p;
  const auto = React.useId();
  const base = (p.id ?? `prog-${auto}`).replace(/[^a-zA-Z0-9_-]/g, "");
  const pct = new Intl.NumberFormat(p.locale ?? "en-US", { style: "percent", maximumFractionDigits: 0 });
  return (
    <WidgetFrame {...frameOf(p, "progress")}>
      <ul role="list" className={cn("vb-progress flex flex-col gap-5", p.className)} data-variant={variant} data-tone={tone}>
        {items.map((it, i) => {
          const v = Math.min(100, Math.max(0, it.value));
          const text = pct.format(v / 100);
          return (
            <li key={i} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-4 text-small">
                <span id={`${base}-${i}`} className="font-medium text-fg" {...fieldAttr(p.editMode, `items.${i}.label`)}>
                  {it.label}
                </span>
                {showValue ? (
                  <span aria-hidden className="tabular-nums text-fg-muted">
                    {text}
                  </span>
                ) : null}
              </div>
              <div role="progressbar" aria-labelledby={`${base}-${i}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-valuetext={text} className="vb-progress-track">
                <div className="vb-progress-fill" style={{ "--vb-value": `${v}%` } as React.CSSProperties} />
              </div>
            </li>
          );
        })}
      </ul>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ testimonial */

export interface TestimonialWidgetProps extends WidgetProps {
  quote: React.ReactNode;
  name: string;
  role?: React.ReactNode;
  avatar?: ImageData;
  /** 1–5. Shown only together with `source` (D6-8). */
  rating?: number;
  /** Where the review was left ("Google reviews"). */
  source?: string;
  /** quote: large serif quote on the page · card: on a quiet surface. Default `"quote"`. */
  variant?: "quote" | "card";
}

/** One customer quote with name, role and an optional sourced rating. Server component. */
export function TestimonialWidget(p: TestimonialWidgetProps) {
  const { quote, name, role, avatar, rating, source, variant = "quote" } = p;
  const t = layoutText(p.labels, p.locale);
  return (
    <WidgetFrame {...frameOf(p, "testimonial")}>
      <figure className={cn("flex flex-col gap-5", variant === "card" && "rounded-ui bg-surface-2 p-6", p.className)}>
        {rating !== undefined && source ? <StarRating value={rating} size="sm" label={t("ratingSource", { value: rating, source })} locale={p.locale} /> : null}
        <blockquote className={cn("m-0 text-pretty text-fg", variant === "quote" ? "font-display text-h3 leading-snug" : "text-lead")} {...fieldAttr(p.editMode, "quote")}>
          <p>{quote}</p>
        </blockquote>
        <figcaption className="flex items-center gap-3">
          {avatar?.src ? <BlockImage {...avatar} aspect="1:1" className="size-11 shrink-0 rounded-full" sizes="44px" components={p.components} /> : null}
          <span className="flex min-w-0 flex-col">
            <span className="font-medium text-fg" {...fieldAttr(p.editMode, "name")}>
              {name}
            </span>
            {role ? <span className="text-small text-fg-muted">{role}</span> : null}
          </span>
        </figcaption>
      </figure>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ social icons */

export interface SocialIconsWidgetProps extends WidgetProps {
  links: { network: BrandName; href: string }[];
  /** icons: marks only (names for screen readers) · labels: mark + name. Default `"icons"`. */
  variant?: "icons" | "labels";
  size?: "sm" | "md" | "lg";
  align?: Exclude<WidgetAlign, "stretch">;
  /** Accessible name of the list. Default "Social media". */
  label?: string;
}

const ICON_SIZE = { sm: "size-4", md: "size-5", lg: "size-6" } as const;

/** Links to social profiles with monochrome brand marks. Server component. */
export function SocialIconsWidget(p: SocialIconsWidgetProps) {
  const { links, variant = "icons", size = "md", align = "start", label } = p;
  const t = layoutText(p.labels, p.locale);
  if (!links.length) return null;
  return (
    <WidgetFrame {...frameOf(p, "social-icons")}>
      <ul role="list" aria-label={label ?? t("socialLinks")} className={cn("vb-widget-align flex flex-wrap items-center gap-x-4 gap-y-2", p.className)} data-align={align} {...fieldAttr(p.editMode, "links")}>
        {links.map((l, i) => (
          <li key={i}>
            <BlockLink
              href={l.href}
              newTab={isExternalUrl(l.href)}
              components={p.components}
              labels={p.labels as never}
              locale={p.locale}
              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-ui-sm text-fg-muted transition-colors hover:text-fg focus-ring"
            >
              <BrandIcon name={l.network} className={ICON_SIZE[size]} aria-hidden />
              {variant === "labels" ? <span className="text-small font-medium">{BRAND_NAMES[l.network]}</span> : <span className="sr-only">{BRAND_NAMES[l.network]}</span>}
            </BlockLink>
          </li>
        ))}
      </ul>
    </WidgetFrame>
  );
}

/* ------------------------------------------------------------------ HTML embed */

export interface HtmlEmbedWidgetProps extends WidgetProps, SanitizeHtmlOptions {
  html?: string;
  /**
   * Must be true for anything to render. The registry sets it only when the site owner opts in
   * (`createLayoutBlocks({ htmlEmbed: true })`); otherwise edit mode shows a notice and the site
   * shows nothing.
   */
  enabled?: boolean;
}

/**
 * Sanitized HTML (see `sanitizeHtml`: no scripts, styles, event handlers, forms or unsafe URLs;
 * iframes only from allowed hosts, sandboxed). Off unless `enabled`. Server component.
 */
export function HtmlEmbedWidget(p: HtmlEmbedWidgetProps) {
  const t = layoutText(p.labels, p.locale);
  const notice = (text: string) =>
    p.editMode ? (
      <div role="note" data-tone="warning" className="vb-notice rounded-ui px-4 py-3.5 text-small text-fg">
        {text}
      </div>
    ) : null;
  if (!p.enabled) return notice(t("htmlEmbedDisabled"));
  const clean = sanitizeHtml(p.html ?? "", { allowIframeHosts: p.allowIframeHosts });
  if (!clean.trim()) return notice(t("htmlEmbedEmpty"));
  return (
    <WidgetFrame {...frameOf(p, "html-embed")}>
      <div className={cn("vb-html-embed", p.className)} {...fieldAttr(p.editMode, "html")} dangerouslySetInnerHTML={{ __html: clean }} />
    </WidgetFrame>
  );
}

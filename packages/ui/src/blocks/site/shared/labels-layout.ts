// Built-in strings for the layout & widget blocks (container, columns, video, map, social icons,
// tabs, accordion, counters, HTML embed). Server-safe: plain objects, no context. Blocks take
// `labels`; English is the default, Turkish ships alongside.

import { formatMessage } from "../../../lib/message-format";

/** English defaults. */
export const layoutLabels = {
  playVideo: "Play video: {title}",
  loadMap: "Load map: {title}",
  loadMapHint: "The map loads from {provider} after you click.",
  openMap: "Open in {provider}",
  socialLinks: "Social media",
  socialLink: "{network}",
  ratingSource: "Rated {value} of 5 on {source}",
  emptyContainer: "Empty container — add blocks from the inserter.",
  emptyColumn: "Empty column",
  htmlEmbedDisabled: "HTML embeds are turned off for this site. The content is kept but not shown.",
  htmlEmbedEmpty: "Paste HTML to embed.",
};

export type LayoutLabels = typeof layoutLabels;
export type LayoutBlockLabels = Partial<LayoutLabels>;
export type LayoutKey = keyof LayoutLabels;

/** Turkish. */
export const layoutLabelsTr: LayoutLabels = {
  playVideo: "Videoyu oynat: {title}",
  loadMap: "Haritayı yükle: {title}",
  loadMapHint: "Harita, tıkladığınızda {provider} üzerinden yüklenir.",
  openMap: "{provider} ile aç",
  socialLinks: "Sosyal medya",
  socialLink: "{network}",
  ratingSource: "{source} üzerinde 5 üzerinden {value}",
  emptyContainer: "Boş kapsayıcı — ekleyiciden blok ekleyin.",
  emptyColumn: "Boş sütun",
  htmlEmbedDisabled: "Bu sitede HTML gömme kapalı. İçerik korunuyor ama gösterilmiyor.",
  htmlEmbedEmpty: "Gömülecek HTML’i yapıştırın.",
};

/** Label lookup: `labels` prop (any merged dictionary) → English. */
export function layoutText(labels: LayoutBlockLabels | Record<string, unknown> | undefined, locale = "en-US"): (key: LayoutKey, vars?: Record<string, unknown>) => string {
  const merged: Record<string, string> = { ...layoutLabels };
  if (labels) for (const [k, v] of Object.entries(labels)) if (typeof v === "string") merged[k] = v;
  return (key, vars) => formatMessage(merged[key] ?? String(key), vars, locale);
}

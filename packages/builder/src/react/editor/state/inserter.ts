// Widgets panel data: every insertable block from the registry (layout and widget blocks
// included) plus the core text blocks, grouped by category, searchable, filtered by context.

import type { BlockCategory, BlockRegistry, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { GLOBAL_SECTION_TYPE } from "../../../doc/ops";

export interface InsertItem {
  type: string;
  title: string;
  description?: string;
  category: BlockCategory | "text";
  keywords: readonly string[];
  /** Lucide icon name from the definition (informational). */
  icon?: string;
  region: string;
}

/** Category order in the panel (layout first, like every page builder). */
export const CATEGORY_ORDER: readonly (BlockCategory | "text")[] = ["layout", "text", "content", "media", "intro", "proof", "conversion", "form", "local", "blog", "embed", "site"];

/** Core text blocks the renderer draws without a registry entry. */
export const CORE_TEXT_ITEMS: readonly Pick<InsertItem, "type" | "keywords">[] = [
  { type: "heading", keywords: ["title", "h2", "h3", "başlık"] },
  { type: "paragraph", keywords: ["text", "body", "metin", "paragraf"] },
  { type: "list", keywords: ["bullets", "liste"] },
  { type: "quote", keywords: ["blockquote", "alıntı"] },
  { type: "divider", keywords: ["hr", "rule", "ayırıcı"] },
];

/** Lowercase, accents and Turkish dotted/dotless i folded. */
export const fold = (s: string) =>
  s
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/ı/g, "i");

export function insertItems(registry: BlockRegistry, doc: VamosDoc | null, coreTitle: (type: string) => string): InsertItem[] {
  const items: InsertItem[] = [];
  for (const def of registry.definitions) {
    if (def.type === GLOBAL_SECTION_TYPE) continue;
    // Header/footer/overlay blocks only when the page carries its own region (else: site settings).
    if (def.region !== "body" && !doc?.layout?.[def.region as "header"]) continue;
    items.push({ type: def.type, title: def.title, description: def.description, category: def.category, keywords: def.keywords ?? [], icon: def.icon, region: def.region });
  }
  for (const c of CORE_TEXT_ITEMS) {
    if (registry.has(c.type)) continue;
    items.push({ type: c.type, title: coreTitle(c.type), category: "text", keywords: c.keywords, region: "body" });
  }
  return items;
}

export interface InsertGroup {
  category: InsertItem["category"];
  items: InsertItem[];
}

/** Search (title, type, keywords, description) + context filter, grouped in panel order. */
export function groupItems(items: readonly InsertItem[], o: { query?: string; allow?: (type: string) => boolean } = {}): InsertGroup[] {
  const q = fold(o.query?.trim() ?? "");
  const terms = q.split(/\s+/).filter(Boolean);
  const hit = (i: InsertItem) => {
    if (!terms.length) return true;
    const hay = fold([i.title, i.type, i.description ?? "", ...i.keywords].join(" "));
    return terms.every((t) => hay.includes(t));
  };
  const score = (i: InsertItem) => (terms.length && fold(i.title).startsWith(terms[0]!) ? 0 : 1);
  const visible = items.filter((i) => hit(i) && (!o.allow || o.allow(i.type)));
  const groups: InsertGroup[] = [];
  const order = [...CATEGORY_ORDER, ...new Set(visible.map((i) => i.category).filter((c) => !CATEGORY_ORDER.includes(c)))];
  for (const category of order) {
    const list = visible.filter((i) => i.category === category).sort((a, b) => score(a) - score(b));
    if (list.length) groups.push({ category, items: list });
  }
  return groups;
}

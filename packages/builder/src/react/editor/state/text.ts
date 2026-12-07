// Editing core text blocks (heading, paragraph, list, quote) in the inspector with the kit's
// rich-text editor (marks and links kept), plain-text code blocks, and anchor input cleanup.

import type { BlockNode, RichInline, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { newBlockId } from "../../../doc/ids";

/** Core text types edited with the rich-text editor (code stays plain text). */
export const RICH_TEXT_TYPES = ["paragraph", "heading", "list", "list-item", "quote"] as const;
export const isRichTextType = (type: string): boolean => (RICH_TEXT_TYPES as readonly string[]).includes(type);

/** The node as a one-block doc for the kit's rich-text `BlockEditor` (ids kept, so list items keep theirs). */
export function textNodeToDoc(node: BlockNode): VamosDoc {
  const { id, type, props, content, slots } = node;
  return { version: 1, blocks: [{ id, type, ...(props ? { props } : {}), ...(content ? { content } : {}), ...(slots ? { slots } : {}) }] };
}

/** Inline runs of every text-bearing block (depth first), blocks separated by a line break. */
export function flattenInline(blocks: readonly BlockNode[]): RichInline[] {
  const out: RichInline[] = [];
  let first = true;
  const visit = (b: BlockNode) => {
    if (b.content !== undefined || b.type === "paragraph" || b.type === "heading" || b.type === "list-item") {
      if (!first) out.push({ type: "br" });
      first = false;
      out.push(...(b.content ?? []));
    }
    for (const kids of Object.values(b.slots ?? {})) kids.forEach(visit);
  };
  blocks.forEach(visit);
  return out;
}

/** What the inspector writes back to a text node: content, slots and props replace the node's own. */
export interface TextEdit {
  content?: RichInline[];
  slots?: Record<string, BlockNode[]>;
  props?: Record<string, unknown>;
}

/**
 * Folds the blocks the rich-text editor returned back into one node of the same type. The node's
 * structure is kept when the editor returns it unchanged in kind (a list stays a list with its item
 * ids, a quote keeps its paragraphs); anything else (Enter in a heading, a paragraph turned into a
 * list) is folded in as line breaks or extra list items, so the block never changes type here.
 */
export function mergeEditedText(node: BlockNode, blocks: readonly BlockNode[], newId: () => string = newBlockId): TextEdit {
  const props = node.props;
  const keep = (e: TextEdit): TextEdit => (props ? { props, ...e } : e);
  const only = blocks.length === 1 ? blocks[0]! : null;
  switch (node.type) {
    case "list": {
      const items: BlockNode[] = [];
      for (const b of blocks) {
        if (b.type === "list") items.push(...(b.slots?.items ?? []));
        else items.push({ id: newId(), type: "list-item", content: flattenInline([b]) });
      }
      const list = blocks.find((b) => b.type === "list");
      const next: Record<string, unknown> = { ...props };
      if (list) {
        next.ordered = !!list.props?.ordered;
        if (typeof list.props?.start === "number") next.start = list.props.start;
        else delete next.start;
      }
      return { props: next, slots: { items } };
    }
    case "list-item": {
      const item = only?.type === "list" && only.slots?.items?.length === 1 ? only.slots.items[0]! : only?.type === "list-item" ? only : null;
      if (item) return keep({ content: item.content ?? [], ...(item.slots ? { slots: item.slots } : {}) });
      return keep({ content: flattenInline(blocks) });
    }
    case "quote": {
      if (only?.type === "quote") return keep({ ...(only.content ? { content: only.content } : {}), ...(only.slots ? { slots: only.slots } : {}) });
      if (only?.type === "paragraph") return keep({ content: only.content ?? [] });
      const items = blocks.flatMap((b): BlockNode[] => (b.type === "quote" ? [...(b.content?.length ? [{ id: newId(), type: "paragraph", content: b.content }] : []), ...(b.slots?.items ?? [])] : [b]));
      return keep({ slots: { items } });
    }
    default:
      // paragraph, heading (the level comes from the inspector, not the editor).
      return keep({ content: flattenInline(blocks) });
  }
}

/** Applies a {@link TextEdit} to a node (fields left out are removed). */
export function applyTextEdit(node: BlockNode, edit: TextEdit): BlockNode {
  const { content: _c, slots: _s, props: _p, ...rest } = node;
  return { ...rest, ...(edit.props && Object.keys(edit.props).length ? { props: edit.props } : {}), ...(edit.content ? { content: edit.content } : {}), ...(edit.slots ? { slots: edit.slots } : {}) };
}

/** Plain text (newlines = hard breaks) → inline runs (code blocks). */
export function textToInline(text: string): RichInline[] {
  const out: RichInline[] = [];
  text.replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
    if (i) out.push({ type: "br" });
    if (line) out.push({ text: line });
  });
  return out;
}

/** Lenient anchor cleanup while typing: lowercase ASCII, digits and hyphens (a trailing hyphen is kept). */
export function cleanAnchor(input: string): string {
  return input
    .toLocaleLowerCase("tr")
    .replace(/ı/g, "i")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-/, "");
}

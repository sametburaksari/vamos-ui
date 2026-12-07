// Plain-text editing of core text blocks (heading, paragraph, quote…) and anchor input cleanup.

import type { RichInline } from "@vamos-ui/react/blocks/schema";

/** Plain text (newlines = hard breaks) → inline runs. Formatting of the old runs is not kept. */
export function textToInline(text: string): RichInline[] {
  const out: RichInline[] = [];
  text.replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => {
    if (i) out.push({ type: "br" });
    if (line) out.push({ text: line });
  });
  return out;
}

/** Whether runs carry formatting (bold, links…) that a plain-text edit would drop. */
export const hasMarks = (content: readonly RichInline[] | undefined): boolean => (content ?? []).some((r) => "text" in r && !!r.marks?.length);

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

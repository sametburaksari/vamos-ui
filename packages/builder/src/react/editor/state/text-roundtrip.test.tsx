// Edit → save → render: marks and links on core text blocks survive the inspector's rich-text
// editor round trip (kit converters, the same ones BlockEditor uses) and reach the rendered HTML.
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { BlockNode, VamosDoc } from "@vamos-ui/react/blocks/schema";
import { createRegistry } from "@vamos-ui/react/blocks/schema";
import { fromProseMirror, toProseMirror } from "@vamos-ui/react/editor";
import { renderDoc } from "@vamos-ui/react/render";
import { applyTextEdit, mergeEditedText, textNodeToDoc } from "./text";

const registry = createRegistry([]);

/** What the rich-text editor hands back for an unchanged node, plus an appended plain run. */
function editorRoundTrip(node: BlockNode): BlockNode[] {
  const base = textNodeToDoc(node);
  const pm = toProseMirror(base);
  return fromProseMirror(pm, { base }).blocks;
}

function render(blocks: BlockNode[]): string {
  const doc: VamosDoc = { version: 1, blocks };
  return renderToStaticMarkup(<>{renderDoc(doc, { registry })}</>);
}

describe("core text round trip", () => {
  const runs = [{ text: "Bread is " }, { text: "fresh", marks: [{ type: "bold" as const }] }, { text: " and " }, { text: "warm", marks: [{ type: "italic" as const }] }, { text: ", see the " }, { text: "menu", marks: [{ type: "link" as const, href: "/menu", newTab: true }] }];

  for (const node of [
    { id: "b_p0001", type: "paragraph", content: runs },
    { id: "b_h0001", type: "heading", props: { level: 2 }, content: runs },
    { id: "b_q0001", type: "quote", props: { cite: "A. Baker" }, content: runs },
    { id: "b_l0001", type: "list", props: { ordered: true }, slots: { items: [{ id: "b_i0001", type: "list-item", content: runs }] } },
  ] satisfies BlockNode[]) {
    it(`${node.type}: marks and links survive edit → save → render`, () => {
      const saved = applyTextEdit(node, mergeEditedText(node, editorRoundTrip(node)));
      expect(saved).toEqual(node);
      // Saved as JSON (what the API stores), then rendered.
      const html = render([JSON.parse(JSON.stringify(saved)) as BlockNode]);
      expect(html).toMatch(/<strong>fresh<\/strong>/);
      expect(html).toMatch(/<em>warm<\/em>/);
      expect(html).toMatch(/<a [^>]*href="\/menu"[^>]*target="_blank"[^>]*>menu\b/);
    });
  }
});

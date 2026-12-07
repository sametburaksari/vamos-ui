import { describe, expect, it } from "vitest";
import type { BlockNode } from "@vamos-ui/react/blocks/schema";
import { applyTextEdit, cleanAnchor, flattenInline, mergeEditedText, textNodeToDoc, textToInline } from "./text";

describe("text helpers", () => {
  it("textToInline splits lines into runs and breaks", () => {
    expect(textToInline("")).toEqual([]);
    expect(textToInline("One")).toEqual([{ text: "One" }]);
    expect(textToInline("One\r\nTwo")).toEqual([{ text: "One" }, { type: "br" }, { text: "Two" }]);
    expect(textToInline("A\n\nB")).toEqual([{ text: "A" }, { type: "br" }, { type: "br" }, { text: "B" }]);
  });
  it("textNodeToDoc keeps the text fields only", () => {
    const node: BlockNode = { id: "b_p0001", type: "paragraph", content: [{ text: "Hi" }], anchor: "x", hidden: true };
    expect(textNodeToDoc(node)).toEqual({ version: 1, blocks: [{ id: "b_p0001", type: "paragraph", content: [{ text: "Hi" }] }] });
  });
  it("cleanAnchor", () => {
    expect(cleanAnchor("Our Menü")).toBe("our-menu");
    expect(cleanAnchor("  İletişim  ")).toBe("iletisim-");
    expect(cleanAnchor("price-")).toBe("price-");
    expect(cleanAnchor("ÇAY & Kahve")).toBe("cay-kahve");
  });
});

const bold = { text: "fresh", marks: [{ type: "bold" as const }] };
const link = { text: "menu", marks: [{ type: "link" as const, href: "/menu" }] };
let n = 0;
const id = () => `b_new${String(++n).padStart(3, "0")}`;

describe("mergeEditedText", () => {
  it("paragraph and heading keep marks; extra blocks fold in as line breaks; heading level stays", () => {
    const p: BlockNode = { id: "b_p0001", type: "paragraph", content: [{ text: "Old" }] };
    expect(mergeEditedText(p, [{ id: "b_p0001", type: "paragraph", content: [{ text: "Our " }, bold, { text: " bread, see the " }, link] }])).toEqual({ content: [{ text: "Our " }, bold, { text: " bread, see the " }, link] });
    expect(mergeEditedText(p, [
      { id: "b_p0001", type: "paragraph", content: [bold] },
      { id: "b_x0001", type: "paragraph", content: [link] },
    ])).toEqual({ content: [bold, { type: "br" }, link] });
    const h: BlockNode = { id: "b_h0001", type: "heading", props: { level: 1 }, content: [{ text: "T" }] };
    expect(mergeEditedText(h, [{ id: "b_h0001", type: "heading", props: { level: 2 }, content: [bold] }])).toEqual({ props: { level: 1 }, content: [bold] });
  });

  it("list keeps item ids, nesting and ordered/start; other blocks become items", () => {
    const list: BlockNode = { id: "b_l0001", type: "list", props: { ordered: false }, slots: { items: [{ id: "b_i0001", type: "list-item", content: [{ text: "a" }] }] } };
    const edited: BlockNode[] = [
      { id: "b_l0001", type: "list", props: { ordered: true, start: 3 }, slots: { items: [{ id: "b_i0001", type: "list-item", content: [bold] }, { id: "b_i0002", type: "list-item", content: [link], slots: { items: [{ id: "b_l0002", type: "list", slots: { items: [{ id: "b_i0003", type: "list-item", content: [{ text: "deep" }] }] } }] } }] } },
      { id: "b_p0009", type: "paragraph", content: [{ text: "tail" }] },
    ];
    const e = mergeEditedText(list, edited, id);
    expect(e.props).toEqual({ ordered: true, start: 3 });
    expect(e.slots!.items!.map((i) => i.id)).toEqual(["b_i0001", "b_i0002", "b_new001"]);
    expect(e.slots!.items![1]!.slots).toBeDefined();
    expect(e.slots!.items![2]).toEqual({ id: "b_new001", type: "list-item", content: [{ text: "tail" }] });
    expect(mergeEditedText(list, [{ id: "b_l0001", type: "list", slots: { items: [] } }]).props).toEqual({ ordered: false });
  });

  it("quote keeps its paragraphs and cite; a single paragraph becomes the quote's text", () => {
    const q: BlockNode = { id: "b_q0001", type: "quote", props: { cite: "A. Baker" }, content: [{ text: "Hi" }] };
    expect(mergeEditedText(q, [{ id: "b_q0001", type: "quote", props: { cite: "A. Baker" }, content: [bold] }])).toEqual({ props: { cite: "A. Baker" }, content: [bold] });
    expect(mergeEditedText(q, [{ id: "b_p0001", type: "paragraph", content: [link] }])).toEqual({ props: { cite: "A. Baker" }, content: [link] });
    const two = mergeEditedText(q, [{ id: "b_q0001", type: "quote", slots: { items: [{ id: "b_p0001", type: "paragraph", content: [bold] }, { id: "b_p0002", type: "paragraph", content: [link] }] } }]);
    expect(two.slots!.items!.map((b) => b.content)).toEqual([[bold], [link]]);
  });

  it("list item keeps nested slots when edited alone", () => {
    const li: BlockNode = { id: "b_i0001", type: "list-item", content: [{ text: "a" }] };
    const nested = { items: [{ id: "b_l0002", type: "list", slots: { items: [] } }] };
    expect(mergeEditedText(li, [{ id: "b_w0001", type: "list", slots: { items: [{ id: "b_i0001", type: "list-item", content: [bold], slots: nested }] } }])).toEqual({ content: [bold], slots: nested });
  });

  it("applyTextEdit replaces content/slots/props and keeps the rest", () => {
    const node: BlockNode = { id: "b_p0001", type: "paragraph", anchor: "intro", content: [{ text: "x" }], props: { a: 1 } };
    expect(applyTextEdit(node, { content: [bold] })).toEqual({ id: "b_p0001", type: "paragraph", anchor: "intro", content: [bold] });
    expect(flattenInline([{ id: "b_d0001", type: "divider" }])).toEqual([]);
  });
});

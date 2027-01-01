// Renderer behaviour for slots of registry blocks: nested layouts, per-node validation and
// salvage, SlotSpec allow-lists, and edit-mode attributes on nested nodes.

import { render, screen, within } from "@testing-library/react";
import { axe } from "vitest-axe";
import { renderDoc } from "./block-renderer";
import { prepareDoc, type PreparedNode } from "./prepare";
import { createRegistry } from "../blocks/schema/define-block";
import { lintPage } from "../blocks/schema/lint";
import { layoutBlocks } from "../blocks/site/registry-layout";
import { siteBlocks1 } from "../blocks/site/registry-1";
import { blockLabelsTr } from "../blocks/labels";
import type { BlockNode, VamosDoc } from "../blocks/schema/types";

const registry = createRegistry([...siteBlocks1, ...layoutBlocks]);
const cta = (label: string, href = "/contact") => ({ cta: { link: { href, label }, style: "primary" as const } });

/** container (grid) → columns → column → widgets: three layout levels under the page. */
const nestedDoc = (): VamosDoc => ({
  version: 1,
  blocks: [
    {
      id: "c_outer01",
      type: "container",
      variant: "grid",
      props: { columns: { base: 1, md: 2 }, gap: "lg" },
      slots: {
        items: [
          {
            id: "c_cols001",
            type: "columns",
            props: { ratio: "7:5" },
            slots: {
              items: [
                {
                  id: "c_col0001",
                  type: "column",
                  slots: {
                    items: [
                      { id: "w_head001", type: "heading", props: { level: 2 }, content: [{ text: "Small jobs, done properly" }] },
                      { id: "w_para001", type: "paragraph", content: [{ text: "A written price before we start." }] },
                      { id: "w_btn0001", type: "button", props: cta("Request a quote") },
                    ],
                  },
                },
                {
                  id: "c_col0002",
                  type: "column",
                  theme: { surface: "surface-2" },
                  slots: { items: [{ id: "w_cnt0001", type: "counter", props: { value: 4.8, suffix: "/5", label: "Average of 312 reviews", source: "Google Business Profile, Nov 2026" } }] },
                },
              ],
            },
          },
          { id: "w_list001", type: "icon-list", props: { items: [{ text: "Replies within one working day" }, { text: "Invoices by e-mail", icon: "receipt" }] } },
        ],
      },
    },
  ],
});

const find = (list: PreparedNode[], id: string): PreparedNode | undefined => {
  for (const n of list) {
    if (n.node.id === id) return n;
    for (const kids of Object.values(n.slots)) {
      const hit = find(kids, id);
      if (hit) return hit;
    }
  }
  return undefined;
};

describe("nested layouts", () => {
  it("prepares slots recursively with depth and parent info", () => {
    const prepared = prepareDoc(nestedDoc(), { registry });
    expect(prepared.issues).toEqual([]);
    const outer = prepared.body[0]!;
    expect(outer.depth).toBe(0);
    const cols = find(prepared.body, "c_cols001")!;
    expect(cols.depth).toBe(1);
    expect(cols.parent).toEqual({ id: "c_outer01", type: "container", slot: "items" });
    const btn = find(prepared.body, "w_btn0001")!;
    expect(btn.depth).toBe(3);
    expect(btn.status).toBe("ok");
    expect(btn.parent).toEqual({ id: "c_col0001", type: "column", slot: "items" });
    expect(find(prepared.body, "w_head001")!.status).toBe("core");
  });

  it("renders three nested levels: containers are query containers, nested ones have no section padding", async () => {
    const { container } = render(<main>{renderDoc(nestedDoc(), { registry, dev: true })}</main>);
    expect(container.querySelectorAll("[data-block-notice]")).toHaveLength(0);
    const roots = container.querySelectorAll(".vb-layout");
    expect(roots.length).toBe(4); // container, columns, 2 × column
    // top level: Section + Container; nested: data-nested boxes
    expect(roots[0]!.hasAttribute("data-nested")).toBe(false);
    expect(roots[0]!.querySelector(":scope > .vb-container > .vb-layout-items[data-layout='grid']")).not.toBeNull();
    expect(roots[1]!).toHaveAttribute("data-nested");
    expect(roots[1]!.querySelector(".vb-layout-items")).toHaveAttribute("data-layout", "columns");
    // themed column is a padded box with its surface
    const themed = container.querySelectorAll(".vb-column")[1]!;
    expect(themed).toHaveAttribute("data-surface", "surface-2");
    expect(themed).toHaveAttribute("data-boxed");
    // core text inside a slot: plain prose div, not a prose-width Container
    const prose = container.querySelector(".vb-column .vb-prose")!;
    expect(prose.classList.contains("vb-container")).toBe(false);
    expect(within(prose as HTMLElement).getByRole("heading", { level: 2 })).toHaveTextContent("Small jobs, done properly");
    // widgets render bare inside layouts (no extra section)
    expect(screen.getByRole("link", { name: "Request a quote" }).closest("section")).toBe(container.querySelector("section"));
    expect(screen.getByText("Average of 312 reviews")).toBeInTheDocument();
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    // grid vars are explicit (no inheritance into nested grids)
    const grid = container.querySelector<HTMLElement>(".vb-layout-items[data-layout='grid']")!;
    expect(grid.style.getPropertyValue("--cols")).toBe("1");
    expect(grid.style.getPropertyValue("--cols-md")).toBe("2");
    expect(grid.style.getPropertyValue("--cols-lg")).toBe("initial");
    expect(await axe(container)).toHaveNoViolations();
  });

  it("validates each nested node on its own and salvages invalid fields", () => {
    const doc = nestedDoc();
    const col = (doc.blocks[0]!.slots!.items![0]!.slots!.items![0] as BlockNode).slots!.items!;
    col[2] = { id: "w_btn0001", type: "button", props: { ...cta("Request a quote"), size: "huge" } };
    col.push({ id: "w_bad0001", type: "icon-box", props: { title: 42 } });
    const issues: string[] = [];
    const prepared = prepareDoc(doc, { registry, onIssue: (i) => issues.push(`${i.code}:${i.blockId}:${i.path ?? ""}`) });
    expect(find(prepared.body, "w_btn0001")!.status).toBe("invalid");
    expect(find(prepared.body, "w_btn0001")!.props.size).toBe("lg"); // default, not the bad value
    expect(find(prepared.body, "w_btn0001")!.replaced).toEqual(["size"]);
    expect(find(prepared.body, "w_bad0001")!.status).toBe("invalid"); // title salvaged from the preview
    expect(issues).toEqual(expect.arrayContaining(["invalid-props:w_btn0001:props.size", "invalid-props:w_bad0001:props.title"]));
    // the parent containers are unaffected
    expect(find(prepared.body, "c_col0001")!.status).toBe("ok");

    const { container } = render(<div>{renderDoc(doc, { registry, dev: true, labels: blockLabelsTr })}</div>);
    expect(screen.getByRole("link", { name: "Request a quote" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Tell us what you need" })).toBeInTheDocument();
    expect(container.querySelectorAll('[data-block-notice="warning"]')).toHaveLength(2);
  });

  it("enforces slot allow-lists, max and undeclared slots: misplaced nodes are kept but not rendered", () => {
    const doc: VamosDoc = {
      version: 1,
      blocks: [
        {
          id: "c_cols001",
          type: "columns",
          props: { ratio: "1:1" },
          slots: {
            items: [
              { id: "c_col0001", type: "column", slots: { items: [{ id: "w_txt0001", type: "paragraph", content: [{ text: "Left" }] }] } },
              { id: "w_btn0001", type: "button", props: cta("Not a column") },
              { id: "c_col0002", type: "column" },
              { id: "c_col0003", type: "column" },
              { id: "c_col0004", type: "column" },
              { id: "c_col0005", type: "column" },
            ],
            aside: [{ id: "w_btn0002", type: "button", props: cta("Nowhere") }],
          },
        },
        { id: "c_box0001", type: "container", slots: { items: [{ id: "h_nav0001", type: "navbar", props: { brand: { name: "Atelier Kuzey" }, items: [] } }] } },
      ],
    };
    const prepared = prepareDoc(doc, { registry });
    const cols = prepared.body[0]!;
    expect(cols.slots.items!.map((n) => `${n.node.id}:${n.status}`)).toEqual([
      "c_col0001:ok",
      "w_btn0001:misplaced",
      "c_col0002:ok",
      "c_col0003:ok",
      "c_col0004:ok",
      "c_col0005:misplaced", // max 4
    ]);
    expect(cols.slots.aside!.map((n) => n.status)).toEqual(["misplaced"]);
    expect(find(prepared.body, "h_nav0001")!.status).toBe("misplaced"); // header-region block, no allow-list
    const codes = prepared.issues.map((i) => i.code);
    expect(codes.filter((c) => c === "slot-not-allowed")).toHaveLength(4);
    expect(codes).toContain("unknown-slot");

    const { container: prod } = render(<div>{renderDoc(doc, { registry, dev: false })}</div>);
    expect(prod.textContent).not.toContain("Not a column");
    expect(prod.textContent).not.toContain("Nowhere");
    expect(prod.textContent).toContain("Left");

    render(<div data-testid="edit">{renderDoc(doc, { registry, editMode: true, labels: blockLabelsTr })}</div>);
    const edit = screen.getByTestId("edit");
    // notices where the layout renders the slot; undeclared slots are never placed, only reported
    expect(within(edit).getAllByText("“button” buraya yerleştirilemez")).toHaveLength(1);
    expect(within(edit).getByText("“navbar” buraya yerleştirilemez")).toBeInTheDocument();
    expect(edit.querySelector('[data-block-notice][data-block-id="w_btn0001"]')).not.toBeNull();

    const lint = lintPage(doc, registry).issues.map((i) => `${i.code}:${i.blockId}`);
    expect(lint).toEqual(expect.arrayContaining(["slot-not-allowed:w_btn0001", "slot-not-allowed:c_col0005", "unknown-slot:c_cols001", "slot-not-allowed:h_nav0001", "too-many-columns:c_cols001"]));
  });

  it("edit mode: every nested node is selectable by data-block-id / data-block-type, hidden ones are marked", () => {
    const doc = nestedDoc();
    const col = (doc.blocks[0]!.slots!.items![0]!.slots!.items![0] as BlockNode).slots!.items!;
    col.push({ id: "w_hide001", type: "button", hidden: true, props: cta("Draft action") });
    const { container } = render(<div>{renderDoc(doc, { registry, editMode: true })}</div>);
    const ids = ["c_outer01", "c_cols001", "c_col0001", "c_col0002", "w_head001", "w_para001", "w_btn0001", "w_cnt0001", "w_list001", "w_hide001"];
    for (const id of ids) expect(container.querySelector(`[data-block-id="${id}"]`), id).not.toBeNull();
    expect(container.querySelector('[data-block-id="w_btn0001"]')).toHaveAttribute("data-block-type", "button");
    expect(container.querySelector('[data-block-id="w_cnt0001"]')).toHaveAttribute("data-block-type", "counter");
    // a click on a nested widget resolves to that widget, then to its column, columns, container
    const link = screen.getByRole("link", { name: "Request a quote" });
    const chain: string[] = [];
    for (let el: Element | null = link.closest("[data-block-id]"); el; el = el.parentElement?.closest("[data-block-id]") ?? null) {
      const id = el.getAttribute("data-block-id")!;
      if (chain.at(-1) !== id) chain.push(id);
    }
    expect(chain).toEqual(["w_btn0001", "c_col0001", "c_cols001", "c_outer01"]);
    expect(container.querySelector('[data-block-id="w_hide001"]')).toHaveAttribute("data-hidden");
    // empty slots show a placeholder only in edit mode
    const empty: VamosDoc = { version: 1, blocks: [{ id: "c_empty01", type: "container", slots: { items: [] } }] };
    const { container: e } = render(<div>{renderDoc(empty, { registry, editMode: true })}</div>);
    expect(e.querySelector("[data-empty]")).toHaveTextContent("Empty container");
    const { container: v } = render(<div>{renderDoc(empty, { registry, dev: false })}</div>);
    expect(v.querySelector(".vb-layout")).toBeNull();
  });

  it("view mode: hidden and scheduled nested nodes are dropped; no edit attributes", () => {
    const doc = nestedDoc();
    const col = (doc.blocks[0]!.slots!.items![0]!.slots!.items![0] as BlockNode).slots!.items!;
    col.push({ id: "w_hide001", type: "button", hidden: true, props: cta("Draft action") });
    col.push({ id: "w_sch0001", type: "button", schedule: { from: "2099-01-01T00:00:00+03:00" }, props: cta("Next year") });
    const { container } = render(<div>{renderDoc(doc, { registry, dev: false })}</div>);
    expect(container.textContent).not.toContain("Draft action");
    expect(container.textContent).not.toContain("Next year");
    expect(container.querySelector("[data-block-id]")).toBeNull();
  });

  it("passes depth and parent to components through `block`", () => {
    const seen: unknown[] = [];
    const spy = registry.extend(
      [
        {
          ...registry.get("spacer")!,
          component: (p: { block?: unknown }) => {
            seen.push(p.block);
            return null;
          },
        },
      ],
      { override: true },
    );
    const doc: VamosDoc = { version: 1, blocks: [{ id: "s_top0001", type: "spacer" }, { id: "c_box0001", type: "container", slots: { items: [{ id: "s_in00001", type: "spacer" }] } }] };
    render(<div>{renderDoc(doc, { registry: spy })}</div>);
    expect(seen).toEqual([
      expect.objectContaining({ id: "s_top0001", depth: 0, parent: undefined }),
      expect.objectContaining({ id: "s_in00001", depth: 1, parent: { id: "c_box0001", type: "container", slot: "items" } }),
    ]);
  });
});

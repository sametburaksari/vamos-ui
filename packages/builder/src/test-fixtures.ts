// Shared test fixtures (schema-only blocks, fictional copy). Imported by *.test.ts files only.

import { createRegistry, defineBlock, f, z } from "@vamos-ui/react/blocks/schema";
import type { VamosDoc } from "@vamos-ui/react/blocks/schema";

export const heroBlock = defineBlock({
  type: "hero",
  version: 1,
  title: "Hero",
  category: "intro",
  variants: ["centered", "split"],
  defaultVariant: "centered",
  schema: z.object({ title: f.heading(), lead: f.text().optional() }),
  supports: { pageTitle: true },
  preview: { props: { title: "Fresh bread every *morning*", lead: "A small bakery on the corner." } },
});

export const textBlock = defineBlock({
  type: "text-section",
  version: 1,
  title: "Text",
  category: "content",
  schema: z.object({ body: f.text({ multiline: true }) }),
  preview: { props: { body: "We open at seven." } },
});

export const columnsBlock = defineBlock({
  type: "columns",
  version: 1,
  title: "Columns",
  category: "layout",
  schema: z.object({ gap: z.enum(["sm", "md", "lg"]).default("md") }),
  slots: { items: { label: "Columns", allow: ["column"], min: 1, max: 3 } },
});

export const columnBlock = defineBlock({
  type: "column",
  version: 1,
  title: "Column",
  category: "layout",
  schema: z.object({ span: z.number().int().min(1).max(12).optional() }),
  slots: { items: { label: "Content" } },
});

export const containerBlock = defineBlock({
  type: "container",
  version: 1,
  title: "Container",
  category: "layout",
  schema: z.object({ layout: z.enum(["stack", "row"]).default("stack") }),
  slots: { items: { label: "Items" } },
});

export const navbarBlock = defineBlock({
  type: "navbar",
  version: 1,
  title: "Navbar",
  category: "site",
  region: "header",
  schema: z.object({ brand: f.text() }),
  supports: { theme: false },
  preview: { props: { brand: "Corner Bakery" } },
});

export const testRegistry = createRegistry([heroBlock, textBlock, columnsBlock, columnBlock, containerBlock, navbarBlock]);

export function sampleDoc(): VamosDoc {
  return {
    version: 1,
    lang: "en",
    blocks: [
      { id: "b_hero01", type: "hero", v: 1, variant: "centered", props: { title: "Fresh bread every *morning*" } },
      { id: "b_text01", type: "text-section", v: 1, props: { body: "We open at seven." } },
      {
        id: "b_cols01",
        type: "columns",
        v: 1,
        props: { gap: "md" },
        slots: {
          items: [
            { id: "b_col001", type: "column", v: 1, props: {}, slots: { items: [{ id: "b_text02", type: "text-section", v: 1, props: { body: "Left" } }] } },
            { id: "b_col002", type: "column", v: 1, props: {}, slots: { items: [] } },
          ],
        },
      },
    ],
    layout: { header: [{ id: "b_nav001", type: "navbar", v: 1, props: { brand: "Corner Bakery" } }] },
  };
}

// Public API of @vamos-ui/react/blocks/registry — every site block definition (schema + component)
// for a page builder or a server renderer. Imports zod: use it on the server and in the admin,
// not in light client bundles (the components alone are in @vamos-ui/react/blocks).
//
//   import { siteRegistry } from "@vamos-ui/react/blocks/registry";
//   <BlockRenderer doc={doc} registry={siteRegistry} />
//
// Custom mix: `createRegistry([...siteBlocks1, ...createLayoutBlocks({ htmlEmbed: true })])`.
import { createRegistry, type AnyBlockDefinition, type BlockRegistry } from "./schema";
import { siteBlocks1 } from "./site/registry-1";
import { siteBlocks2 } from "./site/registry-2";
import { newsBlocks } from "./site/registry-news";
import { layoutBlocks } from "./site/registry-layout";

export { siteBlocks1 } from "./site/registry-1";
export { siteBlocks2, contactFormSchema } from "./site/registry-2";
export { newsBlocks } from "./site/registry-news";
export { layoutBlocks, layoutRegistry, createLayoutBlocks, createLayoutRegistry, createHtmlEmbedBlock, type LayoutBlocksOptions, type HtmlEmbedOptions } from "./site/registry-layout";

/** Site (registry 1 + 2), news/commerce and layout/widget blocks; `html-embed` is not included. */
export const allSiteBlocks: readonly AnyBlockDefinition[] = [...siteBlocks1, ...siteBlocks2, ...newsBlocks, ...layoutBlocks];

/** A registry of `allSiteBlocks`. */
export const siteRegistry: BlockRegistry = createRegistry(allSiteBlocks);

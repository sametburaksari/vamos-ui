import { describe, expect, it } from "vitest";
import { allSiteBlocks, siteRegistry } from "./registry";

describe("@vamos-ui/react/blocks/registry", () => {
  it("registers every site, news and layout block once", () => {
    const types = allSiteBlocks.map((d) => d.type);
    expect(new Set(types).size).toBe(types.length);
    for (const t of ["hero", "faq", "container", "column", "button", "image", "footer"]) expect(siteRegistry.get(t), t).toBeTruthy();
    expect(siteRegistry.get("html-embed")).toBeFalsy();
  });
});

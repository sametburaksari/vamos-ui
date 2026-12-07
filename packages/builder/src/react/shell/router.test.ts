import { describe, expect, it } from "vitest";
import type { AdminUiExtension } from "./extension";
import { adminHref, matchPattern, normalizeBase, pickText, relativePath, resolveRoute } from "./router";

const Noop = () => null;
const shop: AdminUiExtension = {
  id: "shop",
  screens: [
    { path: "", title: "Shop", component: Noop },
    { path: "orders/:id", title: "Order", component: Noop },
    { path: "orders/new", title: "New order", component: Noop },
  ],
};

describe("router", () => {
  it("normalizes base paths and strips them", () => {
    expect(normalizeBase("/admin/")).toBe("/admin");
    expect(normalizeBase("")).toBe("");
    expect(relativePath("/admin", "/admin")).toBe("");
    expect(relativePath("/admin/pages/", "/admin")).toBe("pages");
    expect(relativePath("/admin/pages?x=1", "/admin")).toBe("pages");
    expect(relativePath("/administrator", "/admin")).toBeNull();
    expect(relativePath("/about", "/admin")).toBeNull();
    expect(relativePath("/pages", "")).toBe("pages");
  });

  it("matches patterns with decoded params", () => {
    expect(matchPattern("orders/:id", "orders/ord%201")).toEqual({ id: "ord 1" });
    expect(matchPattern("orders/:id", "orders")).toBeNull();
    expect(matchPattern("", "")).toEqual({});
    expect(matchPattern("a/:x/b/:y", "a/1/b/2")).toEqual({ x: "1", y: "2" });
  });

  it("resolves core, editor, extension and unknown routes", () => {
    expect(resolveRoute("")).toMatchObject({ kind: "core", name: "dashboard" });
    expect(resolveRoute("pages/pg_1/edit")).toMatchObject({ kind: "core", name: "editor", params: { id: "pg_1" } });
    expect(resolveRoute("activity")).toMatchObject({ kind: "core", name: "activity" });
    expect(resolveRoute("shop", [shop])).toMatchObject({ kind: "extension", screen: { title: "Shop" } });
    expect(resolveRoute("shop/orders/ord_9", [shop])).toMatchObject({ kind: "extension", params: { id: "ord_9" } });
    // Static segments beat params regardless of declaration order.
    expect(resolveRoute("shop/orders/new", [shop])).toMatchObject({ kind: "extension", screen: { title: "New order" } });
    expect(resolveRoute("shop/unknown", [shop])).toEqual({ kind: "not-found", path: "shop/unknown" });
    expect(resolveRoute("nope")).toEqual({ kind: "not-found", path: "nope" });
  });

  it("builds hrefs and picks localized text", () => {
    expect(adminHref("/admin", "")).toBe("/admin");
    expect(adminHref("/admin/", "/pages/")).toBe("/admin/pages");
    expect(adminHref("/admin", "pages?new=1")).toBe("/admin/pages?new=1");
    expect(adminHref("", "")).toBe("/");
    expect(pickText({ en: "Orders", tr: "Siparişler" }, "tr-TR")).toBe("Siparişler");
    expect(pickText({ en: "Orders" }, "de")).toBe("Orders");
    expect(pickText("Plain", "tr")).toBe("Plain");
  });
});

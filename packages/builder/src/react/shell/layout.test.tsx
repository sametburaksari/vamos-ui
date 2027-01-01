import { describe, expect, it } from "vitest";
import type { NavItem, NavNode } from "@vamos-ui/react";
import type { SessionInfo } from "../../api/client";
import { buildNav, groupHeading } from "./layout";
import { IconPuzzle, navIcons } from "./icons";

const commerceIcons = ["store", "receipt", "package", "boxes", "undo-2", "ticket-percent", "truck", "sliders", "globe", "file-text"];

function session(nav: SessionInfo["nav"]): SessionInfo {
  return { nav } as unknown as SessionInfo;
}

describe("buildNav", () => {
  it("uses the localized group label and a distinct icon per commerce item", () => {
    const nav = commerceIcons.map((icon, i) => ({
      id: `commerce.item${i}`,
      label: { en: `Item ${i}`, tr: `Öğe ${i}` },
      href: `/admin/commerce/item${i}`,
      order: 70 + i / 10,
      group: "commerce",
      icon,
      ...(i === 0 ? { groupLabel: { en: "Store", tr: "Mağaza" } } : {}),
    }));
    for (const [locale, heading] of [["en", "Store"], ["tr", "Mağaza"]] as const) {
      const out = buildNav({ session: session(nav), extensions: [], basePath: "/admin", locale, can: () => true });
      const group = out[0] as Extract<NavNode, { type: "group" }>;
      expect(group.type).toBe("group");
      expect(group.label).toBe(heading);
      const icons = group.items.map((n: NavItem) => n.icon);
      expect(icons.every((x) => x && x !== IconPuzzle)).toBe(true);
      expect(new Set(icons).size).toBe(icons.length);
    }
  });

  it("title-cases a group id without a label", () => {
    expect(groupHeading("my-shop", [{ id: "a", label: "A", href: "/a", group: "my-shop" }], "en")).toBe("My shop");
    expect(navIcons["undo-2"]).toBeDefined();
  });
});

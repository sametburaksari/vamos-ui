import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderDoc } from "../../../render";
import { siteRegistry } from "../../registry";
import { siteLabelsFor } from "./labels-locale";

describe("siteLabelsFor", () => {
  it("gives each family its own meaning of a shared key", () => {
    const tr = siteLabelsFor("tr-TR")!;
    expect(tr("product-grid")?.priceFrom).toBe("{price}’den başlayan");
    expect(tr("pricing")?.priceFrom).toBe("başlayan");
    expect(tr("contact-form")?.errorRequired).toContain("{field}");
    expect(tr("map-embed")?.loadMap).toContain("{title}");
    expect(tr("location")?.loadMap).not.toContain("{title}");
  });

  it("knows six languages and leaves the rest in English", () => {
    for (const l of ["tr", "de", "fr", "es", "ar"]) expect(siteLabelsFor(l)?.("footer")?.cookieSettings, l).toBeTruthy();
    expect(siteLabelsFor("en")).toBeUndefined();
    expect(siteLabelsFor("constructor")).toBeUndefined();
    expect(siteLabelsFor("tr")!("constructor")?.priceFrom).toBe("başlayan");
  });

  it("reaches the blocks through renderDoc", () => {
    const doc = { version: 1 as const, blocks: [], layout: { footer: [{ id: "b_foot01", type: "footer", props: { brand: { name: "Atölye" } } }] } };
    render(<div>{renderDoc(doc, { registry: siteRegistry, locale: "tr", labels: siteLabelsFor("tr") })}</div>);
    expect(screen.getByRole("button", { name: /çerez/i })).toBeInTheDocument();
  });
});

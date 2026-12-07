import { describe, expect, it } from "vitest";
import { cleanAnchor, hasMarks, textToInline } from "./text";

describe("text helpers", () => {
  it("textToInline splits lines into runs and breaks", () => {
    expect(textToInline("")).toEqual([]);
    expect(textToInline("One")).toEqual([{ text: "One" }]);
    expect(textToInline("One\r\nTwo")).toEqual([{ text: "One" }, { type: "br" }, { text: "Two" }]);
    expect(textToInline("A\n\nB")).toEqual([{ text: "A" }, { type: "br" }, { type: "br" }, { text: "B" }]);
  });
  it("hasMarks", () => {
    expect(hasMarks([{ text: "a" }, { type: "br" }])).toBe(false);
    expect(hasMarks([{ text: "a", marks: [{ type: "bold" }] }])).toBe(true);
    expect(hasMarks(undefined)).toBe(false);
  });
  it("cleanAnchor", () => {
    expect(cleanAnchor("Our Menü")).toBe("our-menu");
    expect(cleanAnchor("  İletişim  ")).toBe("iletisim-");
    expect(cleanAnchor("price-")).toBe("price-");
    expect(cleanAnchor("ÇAY & Kahve")).toBe("cay-kahve");
  });
});

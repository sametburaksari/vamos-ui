import { describe, expect, it } from "vitest";
import { commandForKey, isMacPlatform, isTypingTarget } from "./shortcuts";

const mac = { mac: true, typing: false, hasSelection: true };
const win = { mac: false, typing: false, hasSelection: true };

describe("commandForKey", () => {
  it("maps undo/redo per platform", () => {
    expect(commandForKey({ key: "z", metaKey: true }, mac)).toBe("undo");
    expect(commandForKey({ key: "Z", metaKey: true, shiftKey: true }, mac)).toBe("redo");
    expect(commandForKey({ key: "z", ctrlKey: true }, mac)).toBeNull();
    expect(commandForKey({ key: "z", ctrlKey: true }, win)).toBe("undo");
    expect(commandForKey({ key: "y", ctrlKey: true }, win)).toBe("redo");
    expect(commandForKey({ key: "y", metaKey: true }, mac)).toBeNull();
  });

  it("block commands need a selection", () => {
    expect(commandForKey({ key: "d", metaKey: true }, mac)).toBe("duplicate");
    expect(commandForKey({ key: "d", metaKey: true }, { ...mac, hasSelection: false })).toBeNull();
    expect(commandForKey({ key: "Delete" }, mac)).toBe("delete");
    expect(commandForKey({ key: "Backspace" }, mac)).toBe("delete");
    expect(commandForKey({ key: "Backspace" }, { ...mac, hasSelection: false })).toBeNull();
    expect(commandForKey({ key: "c", metaKey: true }, mac)).toBe("copy");
    expect(commandForKey({ key: "x", metaKey: true }, mac)).toBe("cut");
    expect(commandForKey({ key: "v", metaKey: true }, { ...mac, hasSelection: false })).toBe("paste");
  });

  it("arrows move the selection, alt/mod+arrows move the block, Esc climbs", () => {
    expect(commandForKey({ key: "ArrowDown" }, mac)).toBe("selectNext");
    expect(commandForKey({ key: "ArrowUp" }, mac)).toBe("selectPrev");
    expect(commandForKey({ key: "ArrowUp", altKey: true }, mac)).toBe("moveUp");
    expect(commandForKey({ key: "ArrowDown", metaKey: true }, mac)).toBe("moveDown");
    expect(commandForKey({ key: "Escape" }, mac)).toBe("selectParent");
    expect(commandForKey({ key: "Escape" }, { ...mac, hasSelection: false })).toBe("deselect");
  });

  it("while typing only save passes through", () => {
    const typing = { ...mac, typing: true };
    expect(commandForKey({ key: "s", metaKey: true }, typing)).toBe("save");
    expect(commandForKey({ key: "z", metaKey: true }, typing)).toBeNull();
    expect(commandForKey({ key: "Backspace" }, typing)).toBeNull();
    expect(commandForKey({ key: "ArrowDown" }, typing)).toBeNull();
  });

  it("zoom keys", () => {
    expect(commandForKey({ key: "=", metaKey: true }, mac)).toBe("zoomIn");
    expect(commandForKey({ key: "-", metaKey: true }, mac)).toBe("zoomOut");
    expect(commandForKey({ key: "0", metaKey: true }, mac)).toBe("zoomReset");
  });
});

describe("helpers", () => {
  it("isTypingTarget", () => {
    expect(isTypingTarget({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isTypingTarget({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTypingTarget({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTypingTarget({ tagName: "DIV", isContentEditable: true })).toBe(true);
    expect(isTypingTarget({ tagName: "BUTTON" })).toBe(false);
    expect(isTypingTarget(null)).toBe(false);
  });
  it("isMacPlatform", () => {
    expect(isMacPlatform({ platform: "MacIntel" })).toBe(true);
    expect(isMacPlatform({ platform: "Win32" })).toBe(false);
    expect(isMacPlatform({ userAgent: "Mozilla/5.0 (iPad; CPU OS 17_0)" })).toBe(true);
  });
});

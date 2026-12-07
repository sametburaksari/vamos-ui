import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { defineBlock, f, z, type VamosDoc } from "@vamos-ui/react/blocks/schema";
import { AdminApiError, type AdminClient, type SessionInfo } from "../../api/client";
import type { StoredPage } from "../../repo/pages";
import { sampleDoc, testRegistry } from "../../test-fixtures";
import type * as React from "react";

// The fixtures are schema-only; give every block a tiny component so the canvas renders real
// wrappers (`data-block-id`, `data-hidden`) instead of "cannot render" notices.
function Stub(p: { block: { type: string }; slots?: Record<string, React.ReactNode>; title?: string; body?: string; brand?: string }) {
  return (
    <section data-stub={p.block.type}>
      {p.title ?? p.body ?? p.brand ?? p.block.type}
      {p.slots ? Object.values(p.slots) : null}
    </section>
  );
}
const teamBlock = defineBlock({
  type: "team",
  version: 1,
  title: "Team",
  category: "content",
  schema: z.object({ cover: f.image().optional(), people: f.list(f.group({ name: f.text(), photo: f.image().optional() })) }),
  component: Stub as never,
});
const uiRegistry = testRegistry.extend(
  [...testRegistry.definitions.map((d) => ({ ...d, component: Stub as never })), teamBlock],
  { override: true },
);
import { PageEditor } from "./page-editor";

// ---------------------------------------------------------------------------------------------
// Fake admin client: an in-memory page with optimistic versions.

function makePage(doc: VamosDoc = sampleDoc(), patch: Partial<StoredPage> = {}): StoredPage {
  return {
    id: "pg_1",
    slugs: { en: "about" },
    title: "About us",
    parentId: null,
    status: "draft",
    draft: doc,
    published: null,
    scheduled: null,
    publishAt: null,
    publishedAt: null,
    dirty: true,
    template: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    version: 3,
    ...patch,
  };
}

function fakeClient(page = makePage()) {
  let current = page;
  const bump = (patch: Partial<StoredPage>) => (current = { ...current, ...patch, version: current.version + 1, updatedAt: "2026-01-02T10:00:00.000Z" });
  const pages = {
    get: vi.fn(async () => current),
    saveDraft: vi.fn(async (_id: string, doc: VamosDoc, o: { baseVersion?: number }) => {
      if (o.baseVersion !== undefined && o.baseVersion !== current.version) throw new AdminApiError(409, "conflict", "Someone else changed this page.");
      return bump({ draft: doc, dirty: true });
    }),
    publish: vi.fn(async (_id: string, baseVersion?: number) => {
      if (baseVersion !== undefined && baseVersion !== current.version) throw new AdminApiError(409, "conflict", "Version mismatch.");
      return bump({ status: "published", published: current.draft, dirty: false, publishedAt: "2026-01-02T10:00:00.000Z" });
    }),
    schedule: vi.fn(async (_id: string, at: string) => bump({ status: "scheduled", publishAt: at })),
    cancelSchedule: vi.fn(async () => bump({ status: "draft", publishAt: null })),
    unpublish: vi.fn(async () => bump({ status: "draft", published: null })),
    updateMeta: vi.fn(async (_id: string, patch: Partial<StoredPage>) => bump(patch)),
    revisions: vi.fn(async () => [{ id: "rev_1", pageId: "pg_1", kind: "publish" as const, createdAt: "2026-01-01T09:00:00.000Z" }]),
    restore: vi.fn(async () => bump({ draft: { version: 1, blocks: [] } })),
    previewToken: vi.fn(async () => ({ token: "tok", expiresAt: "2026-01-02T11:00:00.000Z" })),
  };
  const client = {
    site: { get: vi.fn(async () => ({ name: "Corner Bakery", locales: ["en", "tr"], defaultLocale: "en", theme: {}, brand: {}, regions: {}, seo: { noindex: false }, version: 1 })) },
    pages,
    library: {
      list: vi.fn(async () => [{ id: "lib_1", kind: "section", name: "Opening hours", blocks: [{ id: "b_lib001", type: "text-section", v: 1, props: { body: "Mon–Sat" } }], global: true }]),
      get: vi.fn(async () => ({ id: "lib_1", kind: "section", name: "Opening hours", blocks: [{ id: "b_lib001", type: "text-section", v: 1, props: { body: "Mon–Sat" } }], global: true })),
      create: vi.fn(async (input: unknown) => ({ id: "lib_2", ...(input as object) })),
      instantiate: vi.fn(async (_id: string, mode: string) => ({
        nodes: mode === "linked" ? [{ id: "b_link01", type: "global-section", v: 1, props: { ref: "lib_1" } }] : [{ id: "b_copy01", type: "text-section", v: 1, props: { body: "Mon–Sat" } }],
      })),
    },
    media: { list: vi.fn(async () => ({ items: [], total: 0 })), upload: vi.fn(), get: vi.fn(), update: vi.fn(), remove: vi.fn() },
  };
  return { client: client as unknown as AdminClient, raw: client, current: () => current };
}

const session = (permissions: string[] = ["*"]): SessionInfo =>
  ({ setupRequired: false, user: null, permissions, assignableRoles: [], nav: [], csrfHeader: "x-csrf", features: { media: true, preview: true, mail: false } }) as unknown as SessionInfo;

async function setup(o: { page?: StoredPage; permissions?: string[] } = {}) {
  const f = fakeClient(o.page);
  const onExit = vi.fn();
  const utils = render(<PageEditor pageId="pg_1" client={f.client} session={session(o.permissions)} registry={uiRegistry} locale="en" onExit={onExit} />);
  await screen.findByRole("banner");
  const root = utils.container.querySelector<HTMLElement>(".vbe")!;
  return { ...f, onExit, root, utils };
}

/** The canvas iframe document (React portals into it). */
async function canvasDoc() {
  const frame = await waitFor(() => {
    const el = document.querySelector<HTMLIFrameElement>("iframe.vbe-frame");
    expect(el?.contentDocument?.querySelector(".vbe-root [data-block-id]")).toBeTruthy();
    return el!;
  });
  return frame.contentDocument!;
}

/** jsdom has no layout: give every element in the canvas a box so the overlay renders. */
function stubLayout(d: Document) {
  const view = d.defaultView as unknown as { Element: typeof Element };
  view.Element.prototype.getBoundingClientRect = function () {
    return { x: 0, y: 40, left: 0, top: 40, right: 800, bottom: 140, width: 800, height: 100, toJSON() {} } as DOMRect;
  };
}

const navigatorTab = () => screen.getByRole("tab", { name: /navigator/i });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ---------------------------------------------------------------------------------------------

describe("PageEditor: loading", () => {
  it("shows an error with retry when the page cannot load", async () => {
    const f = fakeClient();
    f.raw.pages.get.mockRejectedValueOnce(new Error("Network down"));
    render(<PageEditor pageId="pg_1" client={f.client} session={session()} registry={uiRegistry} locale="en" onExit={() => {}} />);
    expect(await screen.findByText("Network down")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(await screen.findByRole("banner")).toBeInTheDocument();
    expect(f.raw.pages.get).toHaveBeenCalledTimes(2);
  });

  it("renders the title, status and the page in the canvas", async () => {
    await setup();
    expect(screen.getByText("About us")).toBeInTheDocument();
    const d = await canvasDoc();
    expect(d.querySelector('[data-block-id="b_hero01"]')).toBeTruthy();
    expect(d.querySelector('[data-block-id="b_nav001"]')).toBeTruthy();
  });

  it("puts the 'Add section' zone after the body and before the site footer", async () => {
    const f = fakeClient();
    f.raw.site.get.mockResolvedValue({ name: "Corner Bakery", locales: ["en"], defaultLocale: "en", theme: {}, brand: {}, regions: { footer: [{ id: "b_foot01", type: "navbar", v: 1, props: { brand: "Footer" } }] }, seo: { noindex: false }, version: 1 } as never);
    render(<PageEditor pageId="pg_1" client={f.client} session={session()} registry={uiRegistry} locale="en" onExit={() => {}} />);
    const d = await canvasDoc();
    const footer = await waitFor(() => {
      const el = d.querySelector('.vbe-site-region[data-region="footer"]');
      expect(el).toBeTruthy();
      return el!;
    });
    const zone = d.querySelector(".vbe-add-zone")!;
    const lastBody = d.querySelector('[data-block-id="b_cols01"]')!;
    expect(lastBody.compareDocumentPosition(zone) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(zone.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("still opens when the site settings fail (single locale from the page)", async () => {
    const f = fakeClient();
    f.raw.site.get.mockRejectedValueOnce(new Error("nope"));
    render(<PageEditor pageId="pg_1" client={f.client} session={session()} registry={uiRegistry} locale="tr" onExit={() => {}} />);
    await screen.findByRole("banner");
    expect(screen.queryByRole("combobox", { name: /içerik dili/i })).toBeNull();
    expect(screen.getByRole("button", { name: /yayınla/i })).toBeInTheDocument();
  });
});

describe("PageEditor: inserter", () => {
  it("lists widgets by category and filters by search", async () => {
    await setup();
    expect(screen.getByRole("region", { name: "Layout" })).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: /search widgets/i }), { target: { value: "hero" } });
    expect(screen.getByRole("button", { name: /add hero/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add columns/i })).toBeNull();
  });

  it("inserts a clicked widget into the page and selects it", async () => {
    const { current } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /add text$/i }));
    // Inspector shows the new block.
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    expect(await within(inspector).findByRole("heading", { name: "Text" })).toBeInTheDocument();
    const d = await canvasDoc();
    expect(d.querySelectorAll('[data-block-type="text-section"]').length).toBe(3);
    expect(current().draft.blocks.length).toBe(3); // not saved yet
  });

  it("overlay toolbar: 'add inside' targets the slot and only offers allowed widgets", async () => {
    await setup();
    const d = await canvasDoc();
    stubLayout(d);
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_cols01"]')!);
    });
    const add = await waitFor(() => within(d.body).getByRole("button", { name: "Add inside" }));
    fireEvent.click(add);
    expect(await screen.findByText("Adding to Columns")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add Column" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add Hero" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add Column" }));
    await waitFor(() => expect(d.querySelectorAll('[data-block-type="column"]').length).toBe(3));
  });

  it("overlay toolbar: duplicate, move and delete act on the selection", async () => {
    await setup();
    const d = await canvasDoc();
    stubLayout(d);
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_hero01"]')!);
    });
    const toolbar = await waitFor(() => within(d.body).getByRole("toolbar"));
    expect(within(toolbar).getByRole("button", { name: /move up/i })).toBeDisabled();
    fireEvent.click(within(toolbar).getByRole("button", { name: /move down/i }));
    await waitFor(() => expect(d.querySelector(".vbe-root [data-block-id]:not([data-block-type=navbar])")?.getAttribute("data-block-id")).toBe("b_text01"));
    fireEvent.click(within(d.body).getByRole("button", { name: "Duplicate" }));
    await waitFor(() => expect(d.querySelectorAll('[data-block-type="hero"]').length).toBe(2));
    fireEvent.click(within(d.body).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(d.querySelectorAll('[data-block-type="hero"]').length).toBe(1));
  });
});

describe("PageEditor: canvas selection + inspector", () => {
  it("empty inspector shows a single title", async () => {
    await setup();
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    expect(within(inspector).getAllByRole("heading")).toHaveLength(1);
    expect(within(inspector).getByRole("heading", { name: "Nothing selected" })).toBeInTheDocument();
    expect(within(inspector).queryByText("Nothing here yet")).toBeNull();
  });

  it("click in the canvas selects; the inspector edits props through the store", async () => {
    await setup();
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_text01"]')!);
    });
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    expect(within(inspector).getByRole("heading", { name: "Text" })).toBeInTheDocument();
    const field = within(inspector).getByDisplayValue("We open at seven.");
    fireEvent.change(field, { target: { value: "We open at eight." } });
    expect(within(inspector).getByDisplayValue("We open at eight.")).toBeInTheDocument();
    // Breadcrumb follows the selection.
    expect(within(screen.getByRole("navigation", { name: /selected block path/i })).getByRole("button", { name: "Text" })).toHaveAttribute("aria-current", "true");
  });

  it("core text blocks are edited with the rich-text editor; bold and links survive the save", async () => {
    const doc = sampleDoc();
    doc.blocks.push({ id: "b_para01", type: "paragraph", content: [{ text: "Bread is " }, { text: "fresh", marks: [{ type: "bold" }] }, { text: ", see the " }, { text: "menu", marks: [{ type: "link", href: "/menu" }] }] });
    const { raw } = await setup({ page: makePage(doc) });
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_para01"]')!);
    });
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    const box = await within(inspector).findByRole("textbox", { name: "Text" });
    await waitFor(() => expect(within(box).getByText("fresh").tagName).toBe("STRONG"));
    expect(within(box).getByText("menu").closest("a")).toHaveAttribute("href", "/menu");
    expect(inspector.querySelector("textarea")).toBeNull();
    expect(within(inspector).queryByText(/lost when you edit/i)).toBeNull();

    // Type at the end through the editor (jsdom cannot drive contenteditable input).
    const editor = (box as unknown as { editor: { commands: { focus: (p: string) => void; insertContent: (c: unknown) => void } } }).editor;
    act(() => {
      editor.commands.focus("end");
      editor.commands.insertContent({ type: "text", text: " today", marks: [{ type: "italic" }] });
    });
    act(() => {
      fireEvent.blur(box);
    });
    fireEvent.click(document.querySelector(".vbe-save")!);
    await waitFor(() => expect(raw.pages.saveDraft).toHaveBeenCalled());
    const saved = (raw.pages.saveDraft.mock.calls.at(-1)![1] as VamosDoc).blocks.find((b) => b.id === "b_para01")!;
    expect(saved.content).toEqual([{ text: "Bread is " }, { text: "fresh", marks: [{ type: "bold" }] }, { text: ", see the " }, { text: "menu", marks: [{ type: "link", href: "/menu" }] }, { text: " today", marks: [{ type: "italic" }] }]);
  });

  it("images nested in lists get the media picker like top-level ones", async () => {
    const doc = sampleDoc();
    const img = (src: string) => ({ src, width: 400, height: 300, alt: "x" });
    doc.blocks.push({ id: "b_team01", type: "team", v: 1, props: { cover: img("/cover.jpg"), people: [{ name: "Ada", photo: img("/ada.jpg") }] } });
    await setup({ page: makePage(doc) });
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_team01"]')!);
    });
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    await waitFor(() => expect(inspector.querySelectorAll(".vbe-image-field")).toHaveLength(2));
    expect([...inspector.querySelectorAll(".vbe-image-preview img")].map((i) => i.getAttribute("src"))).toEqual(["/cover.jpg", "/ada.jpg"]);
    expect(within(inspector).getAllByRole("button", { name: "Replace" })).toHaveLength(2);
    // No raw src/width/height inputs for the nested image.
    expect(within(inspector).queryByRole("textbox", { name: /^src$/i })).toBeNull();
  });

  it("switches variants and style axes", async () => {
    await setup();
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_hero01"]')!);
    });
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    const split = within(inspector).getByRole("radio", { name: "split" });
    fireEvent.click(split);
    expect(split).toHaveAttribute("aria-checked", "true");
  });

  it("advanced tab: hide toggles data-hidden in the canvas", async () => {
    await setup();
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_text01"]')!);
    });
    fireEvent.mouseDown(screen.getByRole("tab", { name: /advanced/i }), { button: 0 });
    fireEvent.click(screen.getByRole("tab", { name: /advanced/i }));
    const hide = await screen.findByRole("switch", { name: /hide on the site/i });
    fireEvent.click(hide);
    await waitFor(() => expect(d.querySelector('[data-block-id="b_text01"]')).toHaveAttribute("data-hidden"));
  });
});

describe("PageEditor: shortcuts", () => {
  it("Delete removes the selection, Mod+Z restores it, Mod+Shift+Z redoes", async () => {
    const { root } = await setup();
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_text01"]')!);
    });
    fireEvent.keyDown(d.body, { key: "Delete" });
    await waitFor(() => expect(d.querySelector('[data-block-id="b_text01"]')).toBeNull());
    fireEvent.keyDown(root, { key: "z", ctrlKey: true });
    await waitFor(() => expect(d.querySelector('[data-block-id="b_text01"]')).toBeTruthy());
    fireEvent.keyDown(root, { key: "z", ctrlKey: true, shiftKey: true });
    await waitFor(() => expect(d.querySelector('[data-block-id="b_text01"]')).toBeNull());
  });

  it("Mod+D duplicates, arrows move the selection, Escape clears it", async () => {
    await setup();
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_hero01"]')!);
    });
    fireEvent.keyDown(d.body, { key: "d", ctrlKey: true });
    await waitFor(() => expect(d.querySelectorAll('[data-block-type="hero"]').length).toBe(2));
    fireEvent.keyDown(d.body, { key: "Escape" });
    await waitFor(() => expect(screen.getByText(/nothing selected/i)).toBeInTheDocument());
    fireEvent.keyDown(d.body, { key: "ArrowDown" });
    await waitFor(() => expect(screen.queryByText(/nothing selected/i)).toBeNull());
  });

  it("keys typed into inspector fields do not delete blocks", async () => {
    await setup();
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_text01"]')!);
    });
    const field = screen.getByDisplayValue("We open at seven.");
    fireEvent.keyDown(field, { key: "Backspace" });
    expect(d.querySelector('[data-block-id="b_text01"]')).toBeTruthy();
  });
});

describe("PageEditor: save + publish", () => {
  it("manual save sends the draft with the base version", async () => {
    const { raw } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /add text$/i }));
    const saveBtn = screen.getByRole("button", { name: /unsaved|save/i, description: undefined });
    fireEvent.click(document.querySelector(".vbe-save")!);
    await waitFor(() => expect(raw.pages.saveDraft).toHaveBeenCalledTimes(1));
    expect(raw.pages.saveDraft.mock.calls[0]![2]).toEqual({ baseVersion: 3, autosave: false });
    await waitFor(() => expect(document.querySelector(".vbe-save")).toHaveAttribute("data-status", "saved"));
    expect(saveBtn).toBeTruthy();
  });

  it("autosaves after a pause", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { raw } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /add text$/i }));
    expect(raw.pages.saveDraft).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    await waitFor(() => expect(raw.pages.saveDraft).toHaveBeenCalledTimes(1));
    expect(raw.pages.saveDraft.mock.calls[0]![2]).toEqual({ baseVersion: 3, autosave: true });
  });

  it("publish flushes pending edits first, then publishes the new version", async () => {
    const { raw } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /add text$/i }));
    fireEvent.click(screen.getByRole("button", { name: /^publish$/i }));
    await waitFor(() => expect(raw.pages.publish).toHaveBeenCalledTimes(1));
    expect(raw.pages.saveDraft).toHaveBeenCalledTimes(1);
    expect(raw.pages.publish).toHaveBeenCalledWith("pg_1", 4);
    expect(await screen.findByRole("button", { name: /^update$/i })).toBeInTheDocument();
  });

  it("a version conflict opens the conflict dialog; reload takes the server copy", async () => {
    const { raw } = await setup();
    raw.pages.saveDraft.mockRejectedValueOnce(new AdminApiError(409, "conflict", "Changed elsewhere"));
    fireEvent.click(screen.getByRole("button", { name: /add text$/i }));
    fireEvent.click(document.querySelector(".vbe-save")!);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/changed/i)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: /load their version|reload/i }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const d = await canvasDoc();
    expect(d.querySelectorAll('[data-block-type="text-section"]').length).toBe(2);
  });

  it("overwrite keeps local edits and saves over the latest version", async () => {
    const { raw } = await setup();
    raw.pages.saveDraft.mockRejectedValueOnce(new AdminApiError(409, "conflict", "Changed elsewhere"));
    fireEvent.click(screen.getByRole("button", { name: /add text$/i }));
    fireEvent.click(document.querySelector(".vbe-save")!);
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /keep mine|overwrite/i }));
    await waitFor(() => expect(raw.pages.saveDraft).toHaveBeenCalledTimes(2));
    expect(raw.pages.saveDraft.mock.calls[1]![2]).toMatchObject({ baseVersion: 3 });
    expect(raw.pages.saveDraft.mock.calls[1]![1].blocks.length).toBe(4);
  });

  it("leaving with unsaved changes asks first", async () => {
    const { onExit } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /add text$/i }));
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    const dialog = await screen.findByRole("dialog");
    expect(onExit).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: /discard|leave without/i }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("leaves directly when everything is saved", async () => {
    const { onExit } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /back/i }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it("read-only session: no publish, no widgets", async () => {
    await setup({ permissions: ["pages.read"] });
    expect(screen.queryByRole("button", { name: /^publish$/i })).toBeNull();
    expect(screen.getByText(/read only|view only/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add text$/i })).toBeDisabled();
  });
});

describe("PageEditor: library + navigator", () => {
  it("inserts a library section as a copy", async () => {
    const { raw } = await setup();
    fireEvent.click(screen.getByRole("tab", { name: /library/i }));
    fireEvent.mouseDown(screen.getByRole("tab", { name: /library/i }), { button: 0 });
    const item = await screen.findByText("Opening hours");
    const row = item.closest("li")!;
    fireEvent.click(within(row).getByRole("button", { name: /copy/i }));
    await waitFor(() => expect(raw.library.instantiate).toHaveBeenCalledWith("lib_1", "copy"));
    const d = await canvasDoc();
    await waitFor(() => expect(d.querySelector('[data-block-id="b_copy01"]')).toBeTruthy());
  });

  it("navigator lists regions and blocks; selecting a row selects the block", async () => {
    await setup();
    fireEvent.mouseDown(navigatorTab(), { button: 0 });
    fireEvent.click(navigatorTab());
    const tree = await screen.findByRole("tree");
    expect(within(tree).getByText(/^header/i)).toBeInTheDocument();
    fireEvent.click(within(tree).getByText("Hero"));
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    await waitFor(() => expect(within(inspector).getByRole("heading", { name: "Hero" })).toBeInTheDocument());
  });

  it("rename works for any block: the navigator shows the label and the save carries it", async () => {
    const { raw } = await setup();
    fireEvent.mouseDown(navigatorTab(), { button: 0 });
    fireEvent.click(navigatorTab());
    const tree = await screen.findByRole("tree");
    const row = within(tree).getByText("Hero").closest('[role="treeitem"]') as HTMLElement;
    const more = within(row).getByRole("button", { name: /actions/i });
    const user = userEvent.setup();
    await user.click(more);
    await user.click(await screen.findByRole("menuitem", { name: "Rename" }));
    const dialog = await screen.findByRole("dialog", { name: /rename block/i });
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Label" }), { target: { value: "Spring banner" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(within(tree).getByText("Spring banner")).toBeInTheDocument());
    expect(within(tree).queryByText("Hero")).toBeNull();
    fireEvent.click(document.querySelector(".vbe-save")!);
    await waitFor(() => expect(raw.pages.saveDraft).toHaveBeenCalled());
    const hero = (raw.pages.saveDraft.mock.calls.at(-1)![1] as VamosDoc).blocks.find((b) => b.id === "b_hero01")!;
    expect(hero.label).toBe("Spring banner");
    expect(hero.props).toEqual({ title: "Fresh bread every *morning*" });
  });
});

function clipboardEvent(type: "copy" | "cut" | "paste", data: Record<string, string> = {}) {
  const store = { ...data };
  const e = new Event(type, { bubbles: true, cancelable: true }) as ClipboardEvent;
  Object.defineProperty(e, "clipboardData", {
    value: { setData: (k: string, v: string) => void (store[k] = v), getData: (k: string) => store[k] ?? "" },
  });
  return { e, store };
}

describe("PageEditor: clipboard, revisions, schedule", () => {
  it("copy then paste inserts a fresh copy after the selection", async () => {
    await setup();
    const d = await canvasDoc();
    act(() => {
      fireEvent.click(d.querySelector('[data-block-id="b_text01"]')!);
    });
    const copy = clipboardEvent("copy");
    act(() => {
      d.body.dispatchEvent(copy.e);
    });
    expect(copy.e.defaultPrevented).toBe(true);
    expect(copy.store["text/plain"]).toContain('"$vamos"');
    const paste = clipboardEvent("paste", { "text/plain": copy.store["text/plain"]! });
    act(() => {
      d.body.dispatchEvent(paste.e);
    });
    await waitFor(() => expect(d.querySelectorAll('[data-block-type="text-section"]').length).toBe(3));
    const ids = [...d.querySelectorAll('[data-block-type="text-section"]')].map((n) => n.getAttribute("data-block-id"));
    expect(new Set(ids).size).toBe(3);
  });

  it("restoring a revision replaces the doc after confirming", async () => {
    const { raw } = await setup();
    fireEvent.click(screen.getByRole("button", { name: /revisions/i }));
    const restore = await screen.findByRole("button", { name: /restore/i });
    fireEvent.click(restore);
    const confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: /restore/i }));
    await waitFor(() => expect(raw.pages.restore).toHaveBeenCalledWith("pg_1", "rev_1"));
    const d = document.querySelector<HTMLIFrameElement>("iframe.vbe-frame")!.contentDocument!;
    await waitFor(() => expect(d.querySelector('.vbe-root [data-block-type="hero"]')).toBeNull());
  });

  it("issues panel lists problems and selects the block", async () => {
    const page = makePage({ version: 1, blocks: [{ id: "b_bad001", type: "hero", v: 1, props: {} }] });
    await setup({ page });
    fireEvent.click(screen.getByRole("button", { name: /issue/i }));
    const sheet = await screen.findByRole("dialog");
    const show = within(sheet).getAllByRole("button", { name: /show/i })[0]!;
    fireEvent.click(show);
    const inspector = screen.getByRole("complementary", { name: /block settings/i });
    await waitFor(() => expect(within(inspector).getByRole("heading", { name: "Hero" })).toBeInTheDocument());
  });

  it("publish is blocked while the page has errors", async () => {
    const page = makePage({ version: 1, blocks: [{ id: "b_bad001", type: "hero", v: 1, props: {} }] });
    const { raw } = await setup({ page });
    fireEvent.click(screen.getByRole("button", { name: /^publish$/i }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(raw.pages.publish).not.toHaveBeenCalled();
  });
});

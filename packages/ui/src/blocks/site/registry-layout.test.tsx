import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { axe } from "vitest-axe";
import { createRegistry } from "../schema/define-block";
import { lintPage } from "../schema/lint";
import { getFieldMeta } from "../schema/fields";
import { renderDoc } from "../../render/block-renderer";
import { prepareDoc } from "../../render/prepare";
import type { BlockNode, VamosDoc } from "../schema/types";
import { siteBlocks1 } from "./registry-1";
import { siteBlocks2 } from "./registry-2";
import { newsBlocks } from "./registry-news";
import { layoutBlocks, layoutRegistry, createLayoutRegistry, createLayoutBlocks } from "./registry-layout";
import { layoutLabelsTr } from "./shared/labels-layout";
import { mapWidgetUrls, videoPlayerUrl, ButtonWidget, CounterWidget, HtmlEmbedWidget } from "./layout-widgets";
import { LayoutColumn, LayoutColumns, columnTemplate } from "./layout";

const sample = (type: string, variant?: string) => layoutRegistry.get(type)!.sample(variant, "en") as Record<string, unknown>;
const WIDGETS = ["button", "image", "spacer", "video", "icon-list", "icon-box", "tabs", "accordion", "counter", "progress", "testimonial", "social-icons", "map-embed"];
let seq = 0;
const node = (type: string, extra: Partial<BlockNode> = {}): BlockNode => ({ id: `n_${type.replace(/-/g, "")}${++seq}`, type, props: sample(type, extra.variant), ...extra });

describe("registry-layout", () => {
  it("combines with every other site registry without type collisions; html-embed is opt-in", () => {
    const all = createRegistry([...siteBlocks1, ...siteBlocks2, ...newsBlocks, ...layoutBlocks]);
    expect(all.types).toEqual(expect.arrayContaining(["container", "columns", "column", ...WIDGETS]));
    expect(layoutRegistry.has("html-embed")).toBe(false);
    expect(createLayoutRegistry({ htmlEmbed: true }).has("html-embed")).toBe(true);
    expect(createLayoutBlocks()).toBe(layoutBlocks);
  });

  it("every variant's sample validates; every field has an inspector label", () => {
    for (const def of layoutBlocks) {
      for (const v of def.variants ?? [undefined]) {
        const r = def.schema.safeParse(def.sample(v, "en"));
        if (!r.success) throw new Error(`${def.type}/${v}: ${r.error.message}`);
      }
      for (const [key, field] of Object.entries(def.schema.shape as Record<string, never>)) {
        const meta = getFieldMeta(field);
        expect(meta?.label, `${def.type}.${key}`).toBeTruthy();
      }
      expect(def.description, def.type).toBeTruthy();
    }
  });

  it("samples are free of cliché copy and lorem ipsum", () => {
    const doc: VamosDoc = { version: 1, blocks: layoutBlocks.map((d) => ({ id: `n_${d.type.replace(/-/g, "")}x`, type: d.type, props: d.sample(undefined, "en") as Record<string, unknown>, slots: d.preview?.slots })) };
    const codes = lintPage(doc, layoutRegistry).issues.map((i) => i.code);
    expect(codes).not.toContain("cliche-copy");
    expect(codes).not.toContain("invalid-props");
    expect(JSON.stringify(doc).toLowerCase()).not.toContain("lorem");
  });

  it("exports a JSON Schema for LLM tools / external builders", () => {
    const json = layoutRegistry.toJSONSchema({ target: "node" });
    expect(JSON.stringify(json)).toContain('"container"');
  });

  it("renders every preview (with template slots) at the top of a page, framed, without notices; accessible", async () => {
    const doc: VamosDoc = {
      version: 1,
      blocks: layoutBlocks.map((d) => ({ id: `p_${d.type.replace(/-/g, "")}x`, type: d.type, variant: d.preview?.variant, props: d.sample(undefined, "en") as Record<string, unknown>, slots: d.preview?.slots })),
    };
    const { container } = render(<main>{renderDoc(doc, { registry: layoutRegistry, dev: true })}</main>);
    expect(container.querySelectorAll("[data-block-notice]")).toHaveLength(0);
    // top-level widgets get a section frame
    expect(screen.getAllByRole("link", { name: /Request a quote/ }).filter((l) => l.closest("section[data-widget]"))).toHaveLength(1);
    expect(screen.getByRole("tablist", { name: "Delivery, returns and payment" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Play video: Big Buck Bunny, a short open film by the Blender Foundation" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load map: Map: the shop two minutes from Galata Tower" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Social media" })).toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(3);
    expect(screen.getByRole("img", { name: /Rated 5/ })).toBeInTheDocument();
    expect(await axe(container)).toHaveNoViolations();
  });

  it("button / image / icon-box: links, edit-mode fields and linked image alt", () => {
    const doc: VamosDoc = {
      version: 1,
      blocks: [
        {
          id: "c_box0001",
          type: "container",
          variant: "row",
          slots: {
            items: [
              node("button", { props: { cta: { link: { href: "https://example.com/book", label: "Book online", newTab: true }, style: "secondary" }, size: "md", align: "center" } }),
              node("image", { props: { ...sample("image"), href: "/gallery" } }),
              node("icon-box", { variant: "side", props: { icon: "clock", title: "Open late on *Thursdays*", titleTag: "h4" } }),
            ],
          },
        },
      ],
    };
    render(<div>{renderDoc(doc, { registry: layoutRegistry, editMode: true })}</div>);
    const book = screen.getByRole("link", { name: /Book online/ });
    expect(book).toHaveAttribute("target", "_blank");
    expect(book).toHaveAttribute("data-field", "props.cta");
    expect(screen.getByRole("link", { name: "A bright open office with long shared desks" })).toHaveAttribute("href", "/gallery");
    const h4 = screen.getByRole("heading", { level: 4 });
    expect(h4.querySelector("em")).toHaveTextContent("Thursdays");
    expect(h4).toHaveAttribute("data-field", "props.title");
  });

  it("tabs: WAI-ARIA keyboard; every panel is in the HTML", async () => {
    const user = userEvent.setup();
    const doc: VamosDoc = { version: 1, blocks: [node("tabs")] };
    const { container } = render(<div>{renderDoc(doc, { registry: layoutRegistry })}</div>);
    const tabs = screen.getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Delivery", "Returns", "Payment"]);
    // force-mounted panels: text is server-rendered even for inactive tabs
    expect(container.textContent).toContain("Changed your mind?");
    expect(container.querySelectorAll('.vb-tab-panel[data-state="inactive"]')).toHaveLength(2);
    await user.click(tabs[0]!);
    await user.keyboard("{ArrowRight}");
    expect(tabs[1]).toHaveAttribute("aria-selected", "true");
    expect(tabs[1]).toHaveFocus();
    await user.keyboard("{End}");
    expect(tabs[2]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Instalments are available");
  });

  it("accordion: native details with an exclusive name, optional FAQ JSON-LD", () => {
    const doc: VamosDoc = { version: 1, blocks: [node("accordion", { variant: "boxed", props: { ...sample("accordion"), openFirst: true, faqSchema: true } })] };
    const { container } = render(<div>{renderDoc(doc, { registry: layoutRegistry })}</div>);
    const details = container.querySelectorAll("details");
    expect(details).toHaveLength(3);
    expect(new Set([...details].map((d) => d.getAttribute("name"))).size).toBe(1);
    expect(details[0]).toHaveAttribute("open");
    expect(details[1]).not.toHaveAttribute("open");
    expect(details[0]!.querySelector("summary h3")).toHaveTextContent("How soon can you start?");
    const ld = JSON.parse(container.querySelector('script[type="application/ld+json"]')!.innerHTML);
    expect(ld["@graph"][0]["@type"]).toBe("FAQPage");
    expect(ld["@graph"][0].mainEntity).toHaveLength(3);
    // without the flag: no JSON-LD
    const { container: plain } = render(<div>{renderDoc({ version: 1, blocks: [node("accordion")] }, { registry: layoutRegistry })}</div>);
    expect(plain.querySelector('script[type="application/ld+json"]')).toBeNull();
  });

  it("video and map: click-to-load facades with privacy-friendly URLs; Turkish labels", async () => {
    const user = userEvent.setup();
    const doc: VamosDoc = { version: 1, blocks: [node("video"), node("map-embed")] };
    const { container } = render(<div>{renderDoc(doc, { registry: layoutRegistry, labels: layoutLabelsTr as never, locale: "tr" })}</div>);
    expect(container.querySelector("iframe")).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Videoyu oynat:/ }));
    expect(container.querySelector("iframe")).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?autoplay=1&rel=0");
    await user.click(screen.getByRole("button", { name: /^Haritayı yükle:/ }));
    expect(container.querySelectorAll("iframe")[1]).toHaveAttribute("src", expect.stringContaining("https://www.google.com/maps?q=Galata%20Tower"));
    expect(screen.getByRole("link", { name: /Google Maps ile aç/ })).toHaveAttribute("target", "_blank");

    expect(videoPlayerUrl({ provider: "vimeo", url: "https://vimeo.com/76979871" })).toBe("https://player.vimeo.com/video/76979871?autoplay=1&dnt=1");
    expect(mapWidgetUrls({ query: "x", provider: "osm" }).embed).toBeUndefined();
    expect(mapWidgetUrls({ query: "x", provider: "osm", geo: { lat: 41.0256, lng: 28.9741 }, zoom: 16 }).embed).toContain("openstreetmap.org/export/embed.html");
  });

  it("video rejects hosts outside the allow-list", () => {
    const schema = layoutRegistry.get("video")!.schema;
    expect(schema.safeParse({ ...sample("video"), video: { provider: "youtube", url: "https://evil.example/watch?v=1" } }).success).toBe(false);
    expect(schema.safeParse({ ...sample("video"), video: { provider: "file", url: "javascript:alert(1)//.mp4" } }).success).toBe(false);
    expect(schema.safeParse({ ...sample("video"), video: { provider: "file", url: "/media/workshop-tour.mp4" } }).success).toBe(true);
  });

  it("counter, progress, testimonial, social icons, icon list render their data", () => {
    const doc: VamosDoc = {
      version: 1,
      blocks: [
        {
          id: "c_grid001",
          type: "container",
          variant: "grid",
          props: { columns: { base: 1, md: 2, lg: 3 } },
          slots: {
            items: [
              node("counter", { props: { value: 1240, label: "Parcels shipped in October", source: "Shipping log, Oct 2026" } }),
              node("progress", { variant: "line", props: { ...sample("progress"), tone: "accent" } }),
              node("testimonial", { variant: "card", props: { ...sample("testimonial"), source: undefined } }),
              node("social-icons", { variant: "labels" }),
              node("icon-list", { variant: "stack", props: { ...sample("icon-list"), divided: true } }),
            ],
          },
        },
      ],
    };
    render(<div>{renderDoc(doc, { registry: layoutRegistry, locale: "tr" })}</div>);
    expect(screen.getByText("1.240")).toBeInTheDocument(); // Intl, tr
    const bar = screen.getAllByRole("progressbar")[0]!;
    expect(bar).toHaveAttribute("aria-valuenow", "92");
    expect(bar).toHaveAccessibleName("Orders shipped the same day");
    // a rating without a source is not shown (D6-8)
    expect(screen.queryByRole("img", { name: /Rated/ })).toBeNull();
    expect(screen.getByText("Selin Arıkan")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Instagram/ })).toHaveAttribute("href", "https://www.instagram.com/example");
    expect(screen.getByText("Free parking behind the building")).toBeInTheDocument();
  });

  it("html-embed: unknown unless enabled; sanitized when enabled; notice when a disabled widget is edited", () => {
    const doc: VamosDoc = { version: 1, blocks: [{ id: "h_html001", type: "html-embed", props: { html: '<p onclick="x()">Holiday hours <script>alert(1)</script><a href="javascript:alert(1)">here</a></p>' } }] };
    const { container: off } = render(<div>{renderDoc(doc, { registry: layoutRegistry, dev: false })}</div>);
    expect(off.textContent).toBe("");
    const { container: on } = render(<div>{renderDoc(doc, { registry: createLayoutRegistry({ htmlEmbed: true }), dev: false })}</div>);
    const embed = on.querySelector(".vb-html-embed")!;
    expect(embed.innerHTML).toBe("<p>Holiday hours <a>here</a></p>");
    expect(on.querySelector("script")).toBeNull();
    const lint = lintPage(doc, createLayoutRegistry({ htmlEmbed: true })).issues.map((i) => i.code);
    expect(lint).toEqual(expect.arrayContaining(["html-script-removed", "html-attributes-removed"]));

    render(<HtmlEmbedWidget html="<p>x</p>" editMode />);
    expect(screen.getByRole("note")).toHaveTextContent("HTML embeds are turned off");
  });

  it("lint: empty container, more than 4 columns, missing alt, unsourced figures, rating without source", () => {
    const doc: VamosDoc = {
      version: 1,
      blocks: [
        { id: "c_empty01", type: "container" },
        { id: "c_grid001", type: "container", variant: "grid", props: { columns: { base: 2, lg: 6 } }, slots: { items: [{ id: "c_span001", type: "column", props: { span: { base: 3 } }, slots: { items: [node("spacer")] } }] } },
        { id: "c_cols001", type: "columns", props: { ratio: "1:1:1" }, slots: { items: [{ id: "c_col0001", type: "column" }, { id: "c_col0002", type: "column", slots: { items: [node("spacer")] } }] } },
        { id: "w_img0001", type: "image", props: { image: { src: "/shop.jpg", width: 1200, height: 800 } } },
        { id: "w_img0002", type: "image", props: { image: { src: "/shop.jpg", width: 1200, height: 800, decorative: true }, href: "/shop" } },
        { id: "w_cnt0001", type: "counter", props: { value: 500, label: "Happy customers" } },
        { id: "w_tst0001", type: "testimonial", props: { quote: "Quick and tidy.", name: "Deniz Ak", rating: 5 } },
        { id: "w_map0001", type: "map-embed", props: { query: "Harbour Street 4", provider: "osm", title: "Map" } },
      ],
    };
    const issues = lintPage(doc, layoutRegistry).issues.map((i) => `${i.code}:${i.blockId}`);
    expect(issues).toEqual(
      expect.arrayContaining([
        "empty-container:c_empty01",
        "too-many-columns:c_grid001",
        "span-exceeds-columns:c_grid001",
        "column-count-mismatch:c_cols001",
        "empty-column:c_col0001",
        "missing-alt:w_img0001",
        "missing-alt:w_img0002",
        "unsourced-figure:w_cnt0001",
        "rating-without-source:w_tst0001",
        "map-needs-coordinates:w_map0001",
      ]),
    );
    // the missing alt makes the image invalid: the renderer salvages the field from the preview
    expect(prepareDoc(doc, { registry: layoutRegistry }).body.find((n) => n.node.id === "w_img0001")!.status).toBe("invalid");
  });

  it("layer 1 works without the renderer", () => {
    render(
      <LayoutColumns ratio="2:1" reverse label="Opening times">
        <LayoutColumn sticky>
          <ButtonWidget href="/visit" label="Plan a visit" appearance="secondary" />
        </LayoutColumn>
        <LayoutColumn>
          <CounterWidget value={6} suffix="days" label="Open every week, Monday to Saturday" source="Current timetable" />
        </LayoutColumn>
      </LayoutColumns>,
    );
    expect(screen.getByRole("link", { name: "Plan a visit" })).toBeInTheDocument();
    const items = document.querySelector<HTMLElement>("[data-layout='columns']")!;
    expect(items).toHaveAttribute("data-reverse");
    expect(items.style.getPropertyValue("--tpl")).toBe(columnTemplate("2:1"));
    expect(within(document.body).getByText("Open every week, Monday to Saturday")).toBeInTheDocument();
    expect(document.querySelector("[data-sticky]")).not.toBeNull();
  });
});

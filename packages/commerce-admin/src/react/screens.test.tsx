// Store screens in jsdom with a fake admin client (no network): orders list and detail actions,
// the product editor's variants matrix, settings save + conflict.
import * as React from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AdminApiError, type AdminClient, type SessionInfo } from "@vamos-ui/builder";
import type { AdminScreenProps } from "@vamos-ui/builder/react";
import type { OrderSummary, StoredOrder } from "@vamos-ui/react/commerce/server";
import { commerceAdminUi } from "./index";
import { DEFAULT_SETTINGS } from "../api/config";

afterEach(cleanup);

type Handler = (body: unknown, path: string) => unknown;

/** A client whose `request` is routed to handlers by "METHOD /path" (query string ignored unless the key has one). */
function fakeClient(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; body: unknown }[] = [];
  const request = vi.fn(async (method: string, path: string, body?: unknown) => {
    calls.push({ method, path, body });
    const exact = routes[`${method} ${path}`];
    const loose = routes[`${method} ${path.split("?")[0]}`];
    const h = exact ?? loose;
    if (!h) throw new AdminApiError(404, "not_found", `No fake route for ${method} ${path}`);
    return h(body, path);
  });
  const client = { request, media: { list: vi.fn(async () => ({ items: [] })) } } as unknown as AdminClient;
  return { client, calls, request };
}

const session = { setupRequired: false, user: { id: "usr_1", email: "owner@shop.example", name: "Deniz", role: "owner" }, permissions: ["*"], assignableRoles: [], nav: [], csrfHeader: "x-vamos-csrf", features: { media: true, preview: false, mail: true } } as unknown as SessionInfo;

function mount(path: string, client: AdminClient, o: { locale?: string; params?: Record<string, string>; query?: string } = {}) {
  const ext = commerceAdminUi();
  const s = ext.screens.find((x) => x.path === path)!;
  const navigate = vi.fn();
  const props: AdminScreenProps = { params: o.params ?? {}, query: new URLSearchParams(o.query ?? ""), client, session, locale: o.locale ?? "en", navigate, basePath: "/admin" };
  const C = s.component;
  const utils = render(<C {...props} />);
  return { ...utils, navigate };
}

const meta = {
  currency: "TRY",
  statuses: [],
  transitions: {},
  carriers: [
    { id: "yurtici", name: "Yurtiçi Kargo", verified: true, api: false },
    { id: "aras", name: "Aras Kargo", verified: true, api: false },
  ],
  defaultCarrier: "aras",
  refunds: [{ provider: "iyzico", cancel: true }],
  invoices: { configured: false },
  marketplaces: [],
  cron: true,
  notificationKinds: [],
  mail: true,
};

const summary = (id: string, status: OrderSummary["status"], total = 1849_70): OrderSummary => ({ id, createdAt: "2026-12-07T09:00:00Z", status, email: "ada@example.com", name: "Ada Yılmaz", total, currency: "TRY" });

function storedOrder(status: StoredOrder["status"] = "paid"): StoredOrder {
  return {
    v: 1,
    id: "ORD-1",
    createdAt: "2026-12-07T09:00:00Z",
    updatedAt: "2026-12-07T09:00:00Z",
    locale: "tr",
    status,
    quote: { currency: "TRY", lines: [{ productId: "p1", variantId: "v1", sku: "SHIRT-S-SAND", name: "Linen shirt · S / Sand", category: "Shirts", itemType: "PHYSICAL", unit: 899_90, qty: 2, total: 1799_80, discount: 0, vatRate: 20, vat: 299_97 }], subtotal: 1799_80, discount: 0, shipping: 49_90, shippingLabel: "Standard", vatByRate: {}, vat: 308_29, total: 1849_70, physical: true },
    buyer: { name: "Ada", surname: "Yılmaz", email: "ada@example.com", phone: "+905550000000", address: "Örnek Sok. 1", city: "İzmir" },
    payment: { provider: "iyzico", paidAt: "2026-12-07T09:00:00Z", paymentId: "123" },
    refunds: [],
    refunded: 0,
    timeline: [{ at: "2026-12-07T09:00:00Z", type: "created", to: "paid" }],
    notes: [],
  };
}

describe("orders screens", () => {
  it("lists orders, filters by status and links to the detail", async () => {
    const user = userEvent.setup();
    const { client, calls } = fakeClient({
      "GET /commerce/orders": (_b, path) => ({ items: path.includes("status=shipped") ? [summary("ORD-2", "shipped")] : [summary("ORD-1", "paid"), summary("ORD-2", "shipped")] }),
    });
    const { navigate } = mount("orders", client);
    expect(await screen.findByRole("link", { name: "ORD-1" })).toHaveAttribute("href", "/admin/commerce/orders/ORD-1");
    expect(screen.getAllByText("₺1.849,70".replace(".", ",").replace(",70", ".70")).length + screen.getAllByText(/1,849\.70/).length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByLabelText("Status"), "shipped");
    await waitFor(() => expect(screen.queryByRole("link", { name: "ORD-1" })).not.toBeInTheDocument());
    expect(calls.at(-1)?.path).toBe("/commerce/orders?status=shipped");
    expect(navigate).toHaveBeenCalledWith("/admin/commerce/orders?status=shipped", { replace: true });
    await user.click(screen.getByRole("link", { name: "ORD-2" }));
    expect(navigate).toHaveBeenLastCalledWith("/admin/commerce/orders/ORD-2");
  });

  it("order detail: move status, add tracking, refund in minor units (Turkish UI)", async () => {
    const user = userEvent.setup();
    let order = storedOrder("paid");
    let version = 3;
    const detail = () => ({ order, version, transitions: order.status === "paid" ? ["processing", "shipped", "cancelled", "refunded", "partially_refunded"] : ["shipped", "cancelled", "refunded", "partially_refunded"], refundable: order.quote.total - order.refunded, refund: { provider: "iyzico", available: true, cancel: true }, returns: [], returnDeadline: null, invoice: null, customerOrders: [] });
    const { client, calls } = fakeClient({
      "GET /commerce/meta": () => meta,
      "GET /commerce/orders/ORD-1": detail,
      "POST /commerce/orders/ORD-1/status": (b) => {
        order = { ...order, status: (b as { to: StoredOrder["status"] }).to, timeline: [...order.timeline, { at: "2026-12-07T10:00:00Z", type: "status", from: "paid", to: "processing", by: "owner@shop.example" }] };
        version++;
        return { order, version };
      },
      "POST /commerce/orders/ORD-1/tracking": (b) => {
        const body = b as { carrier: string; number: string };
        order = { ...order, status: "shipped", tracking: { carrier: body.carrier, number: body.number, url: `https://kargotakip.araskargo.com.tr/mainpage.aspx?code=${body.number}`, shippedAt: "2026-12-07T11:00:00Z" } };
        return { order, version: ++version };
      },
      "POST /commerce/orders/ORD-1/refund": (b) => {
        const amount = (b as { amount: number }).amount;
        order = { ...order, status: "partially_refunded", refunded: amount, refunds: [{ id: "rfd_1", at: "2026-12-07T12:00:00Z", amount }] };
        return { order, version: ++version };
      },
    });
    mount("orders/:id", client, { locale: "tr", params: { id: "ORD-1" } });
    expect(await screen.findByRole("heading", { level: 1, name: "ORD-1" })).toBeInTheDocument();
    expect(screen.getByText("Linen shirt · S / Sand")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Paket fişi" })).toHaveAttribute("href", "/admin/api/commerce/orders/ORD-1/packing-slip");

    await user.click(screen.getByRole("button", { name: "Hazırlanıyor yap" }));
    await waitFor(() => expect(calls.find((c) => c.path === "/commerce/orders/ORD-1/status")?.body).toEqual({ to: "processing", baseVersion: 3 }));
    expect(await screen.findByText("Durum değişti → Hazırlanıyor")).toBeInTheDocument();

    // Tracking: the default carrier is preselected.
    const carrier = await screen.findByLabelText("Kargo firması");
    await waitFor(() => expect(carrier).toHaveValue("aras"));
    await user.type(screen.getByLabelText(/Takip numarası/), "1234567890");
    await user.click(screen.getByRole("button", { name: "Takibi kaydet" }));
    await waitFor(() => expect(calls.find((c) => c.path === "/commerce/orders/ORD-1/tracking")?.body).toEqual({ carrier: "aras", number: "1234567890" }));
    expect(await screen.findByRole("link", { name: "Takip sayfası" })).toHaveAttribute("href", expect.stringContaining("1234567890"));

    // Refund 100,50 TL → 10050 kuruş.
    await user.type(screen.getByLabelText("Tutar"), "100,50");
    await user.type(screen.getByLabelText(/Sebep/, { selector: "input" }), "Kusurlu");
    await user.click(screen.getByRole("button", { name: /iade et$/ }));
    await waitFor(() => expect(calls.find((c) => c.path === "/commerce/orders/ORD-1/refund")?.body).toEqual({ amount: 100_50, reason: "Kusurlu" }));
    expect(await screen.findByText("Kısmen iade", { selector: "[data-tone]" })).toBeInTheDocument();
  });

  it("shows the API's conflict error instead of swallowing it", async () => {
    const user = userEvent.setup();
    const order = storedOrder("paid");
    const { client } = fakeClient({
      "GET /commerce/meta": () => meta,
      "GET /commerce/orders/ORD-1": () => ({ order, version: 1, transitions: ["processing"], refundable: order.quote.total, refund: { provider: "iyzico", available: true, cancel: true }, returns: [], returnDeadline: null, invoice: null, customerOrders: [] }),
      "POST /commerce/orders/ORD-1/status": () => {
        throw new AdminApiError(409, "conflict", "Someone else changed this in the meantime. Reload and try again.");
      },
    });
    mount("orders/:id", client, { params: { id: "ORD-1" } });
    await user.click(await screen.findByRole("button", { name: "Move to Preparing" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Someone else changed this in the meantime. Reload to see their version.");
  });
});

describe("product editor", () => {
  it("builds the variants matrix from options and saves product + stock", async () => {
    const user = userEvent.setup();
    const { client, calls } = fakeClient({
      "GET /commerce/meta": () => meta,
      "POST /commerce/products": (b) => ({ product: { id: "prd_1", ...(b as object) }, version: 1 }),
      "PUT /commerce/inventory/LINENSHIRT-S-SAND": () => ({}),
      "PUT /commerce/inventory/LINENSHIRT-S-INK": () => ({}),
      "PUT /commerce/inventory/LINENSHIRT-M-SAND": () => ({}),
      "PUT /commerce/inventory/LINENSHIRT-M-INK": () => ({}),
    });
    const { navigate } = mount("products/new", client);
    await user.type(await screen.findByLabelText(/^Name/), "Linen shirt");
    await user.type(screen.getByLabelText(/Price \(VAT included\)/), "899.90");
    await user.click(screen.getByRole("button", { name: "Add option" }));
    await user.type(screen.getByLabelText("Option name 1"), "Size");
    await user.type(screen.getByLabelText("Values 1"), "S, M");
    await user.click(screen.getByRole("button", { name: "Add option" }));
    await user.type(screen.getByLabelText("Option name 2"), "Colour");
    await user.type(screen.getByLabelText("Values 2"), "Sand, Ink");
    await user.click(screen.getByRole("button", { name: "Build variants" }));

    const table = screen.getByRole("region", { name: "Variants" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0]!.textContent)).toEqual(["S / Sand", "S / Ink", "M / Sand", "M / Ink"]);
    expect(screen.getByLabelText("SKU M / Ink")).toHaveValue("LINENSHIRT-M-INK");
    await user.type(screen.getByLabelText("Price M / Ink"), "949.90");
    for (const v of ["S / Sand", "S / Ink", "M / Sand", "M / Ink"]) await user.type(screen.getByLabelText(`On hand ${v}`), "5");
    await user.type(screen.getByLabelText("Low at M / Ink"), "2");

    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith("/admin/commerce/products/prd_1", { replace: true }));
    const body = calls.find((c) => c.method === "POST" && c.path === "/commerce/products")!.body as { name: string; price: number; options: unknown; variants: { sku: string; price: number | null; options: Record<string, string> }[] };
    expect(body.name).toBe("Linen shirt");
    expect(body.price).toBe(899_90);
    expect(body.options).toEqual([
      { name: "Size", values: ["S", "M"] },
      { name: "Colour", values: ["Sand", "Ink"] },
    ]);
    expect(body.variants.map((v) => [v.sku, v.price])).toEqual([
      ["LINENSHIRT-S-SAND", null],
      ["LINENSHIRT-S-INK", null],
      ["LINENSHIRT-M-SAND", null],
      ["LINENSHIRT-M-INK", 949_90],
    ]);
    const stock = calls.filter((c) => c.method === "PUT" && c.path.startsWith("/commerce/inventory/"));
    expect(stock.map((c) => [c.path, c.body])).toEqual([
      ["/commerce/inventory/LINENSHIRT-S-SAND", { onHand: 5 }],
      ["/commerce/inventory/LINENSHIRT-S-INK", { onHand: 5 }],
      ["/commerce/inventory/LINENSHIRT-M-SAND", { onHand: 5 }],
      ["/commerce/inventory/LINENSHIRT-M-INK", { onHand: 5, lowStockAt: 2 }],
    ]);
  });
});

describe("settings", () => {
  it("saves with the loaded version and reports a conflict", async () => {
    const user = userEvent.setup();
    let saves = 0;
    const { client, calls } = fakeClient({
      "GET /commerce/meta": () => meta,
      "GET /commerce/settings": () => ({ settings: DEFAULT_SETTINGS, version: 4 }),
      "PUT /commerce/settings": (b) => {
        if (++saves > 1) throw new AdminApiError(409, "conflict", "Someone else changed this in the meantime. Reload and try again.");
        return { settings: (b as { settings: unknown }).settings, version: 5 };
      },
    });
    mount("settings", client);
    await user.click(await screen.findByRole("switch", { name: "Delivered" }));
    const window = screen.getByLabelText("Return window (days)");
    await user.clear(window);
    await user.type(window, "30");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    const body = calls.find((c) => c.method === "PUT")!.body as { settings: typeof DEFAULT_SETTINGS; baseVersion: number };
    expect(body.baseVersion).toBe(4);
    expect(body.settings.notifications).toEqual({ delivered: false });
    expect(body.settings.returns.windowDays).toBe(30);
    expect(JSON.stringify(body)).not.toMatch(/secret|apiKey/i);
    // Providers panel: set up vs not.
    expect(screen.getByText("iyzico")).toBeInTheDocument();
    expect(screen.getAllByText("Not configured").length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/changed this in the meantime/);
    expect((calls.filter((c) => c.method === "PUT")[1]!.body as { baseVersion: number }).baseVersion).toBe(5);
  });
});

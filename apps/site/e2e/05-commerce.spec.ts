import { expect, test, type Page } from "@playwright/test";
import { api, BUYER, login, shotMatrix } from "./helpers";

test.describe.configure({ mode: "serial" });

const PRODUCT = "Field Notebook";
let orderNumber = "";

async function stockOf(page: Page, sku: string): Promise<number> {
  const r = await api(page.request, "GET", `/commerce/inventory?q=${encodeURIComponent(sku)}`);
  const rows = (r.body?.items ?? r.body ?? []) as { sku: string; onHand: number }[];
  const row = Array.isArray(rows) ? rows.find((x) => x.sku === sku) : undefined;
  if (!row) throw new Error(`no stock row for ${sku}: ${JSON.stringify(r.body).slice(0, 300)}`);
  return row.onHand;
}

test("admin: create a product with variants and stock", async ({ page }) => {
  await login(page);
  await page.goto("/admin/commerce/products/new");
  const main = page.locator("main").first();
  await main.getByRole("textbox", { name: "Name" }).fill(PRODUCT);
  await main.getByRole("textbox", { name: "Price (VAT included)" }).fill("180.00");
  await main.getByRole("button", { name: "Add option" }).click();
  await main.getByRole("textbox", { name: "Option name 1" }).fill("Ruling");
  await main.getByRole("textbox", { name: "Values 1" }).fill("Lined, Dotted");
  await main.getByRole("button", { name: "Build variants" }).click();
  await main.getByRole("textbox", { name: "SKU Lined" }).fill("NOTE-LINED");
  await main.getByRole("textbox", { name: "SKU Dotted" }).fill("NOTE-DOTTED");
  await main.getByRole("spinbutton", { name: "On hand Lined" }).fill("4");
  await main.getByRole("spinbutton", { name: "On hand Dotted" }).fill("1");
  await main.getByRole("textbox", { name: "Web address(optional)" }).fill("field-notebook");
  await main.getByRole("combobox", { name: "Status" }).selectOption({ label: "Active" });
  await main.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: PRODUCT, level: 1 })).toBeVisible();
  await expect(main.getByRole("button", { name: "Delete" })).toBeVisible();
  expect(await stockOf(page, "NOTE-LINED")).toBe(4);
  expect(await stockOf(page, "NOTE-DOTTED")).toBe(1);
  await shotMatrix(page, "admin-products", async () => {
    await page.goto("/admin/commerce/products");
    await expect(page.getByText(PRODUCT).first()).toBeVisible();
  });
});

test("shop → cart → checkout with the fake provider", async ({ page }) => {
  await login(page);
  const before = await stockOf(page, "NOTE-LINED");
  expect(before, "fresh data dir: run the suite from 01").toBeGreaterThanOrEqual(2);
  await page.context().clearCookies();
  await page.goto("/shop");
  await page.getByRole("link", { name: new RegExp(PRODUCT) }).first().click();
  await expect(page).toHaveURL(/\/shop\/field-notebook$/);
  await expect(page.getByRole("heading", { name: PRODUCT, level: 1 })).toBeVisible();
  await page.getByText("Lined", { exact: true }).click();
  await expect(page.getByTestId("stock-state")).toContainText(/in stock|left/i);
  await page.getByLabel("Quantity").selectOption("2");
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: /View cart/ }).click();
  await expect(page.getByTestId("cart-line")).toHaveCount(1);
  await expect(page.getByTestId("cart-total")).toContainText("₺409"); // 2 × 180 + 49 flat shipping
  await page.getByRole("link", { name: "Check out" }).click();

  await page.getByLabel("First name").fill(BUYER.name);
  await page.getByLabel("Last name").fill(BUYER.surname);
  await page.getByLabel("Email").fill(BUYER.email);
  await page.getByLabel("Phone").fill(BUYER.phone);
  await page.getByLabel("Address").fill(BUYER.address);
  await page.getByLabel("District").fill(BUYER.district);
  await page.getByLabel("City").fill(BUYER.city);
  await page.getByRole("checkbox", { name: /distance sales agreement/ }).check();
  await page.getByRole("button", { name: "Continue to payment" }).click();

  await expect(page).toHaveURL(/\/checkout\/fake-pay\?token=/);
  await expect(page.getByTestId("fake-amount")).toHaveText("₺409");
  await page.getByRole("button", { name: /^Pay/ }).click();
  await expect(page).toHaveURL(/\/checkout\?order=/);
  const thanks = (await page.getByTestId("order-number").textContent()) ?? "";
  orderNumber = thanks.match(/FS-[A-Z0-9-]+/)?.[0] ?? "";
  expect(orderNumber, thanks).toMatch(/^FS-\d{6}-/);
  // Two units left the shelf.
  await login(page);
  expect(await stockOf(page, "NOTE-LINED")).toBe(before - 2);
});

test("admin: the order is paid; ship it with tracking, then deliver", async ({ page }) => {
  test.skip(!orderNumber, "needs the order from the checkout test");
  await login(page);
  await page.goto("/admin/commerce/orders");
  await expect(page.getByText(orderNumber).first()).toBeVisible();
  await shotMatrix(page, "admin-orders", async () => {
    await page.goto("/admin/commerce/orders");
    await expect(page.getByText(orderNumber).first()).toBeVisible();
  });
  await page.goto(`/admin/commerce/orders/${orderNumber}`);
  const main = page.locator("main").first();
  await expect(main.getByRole("heading", { name: orderNumber, level: 1 })).toBeVisible();
  await expect(main.getByText("Paid", { exact: true }).first()).toBeVisible();
  // Paid through the fake provider, and labelled so in the timeline.
  await expect(main.getByText("test payment").first()).toBeVisible();

  await main.getByRole("combobox", { name: "Carrier" }).selectOption({ label: "UPS" });
  await main.getByRole("textbox", { name: "Tracking number" }).fill("1Z999TEST0000001");
  await main.getByRole("button", { name: "Save tracking" }).click();
  await expect(main.getByText("Shipped", { exact: true }).first()).toBeVisible();
  await expect(main.getByText("Tracking added")).toBeVisible();
  await shotMatrix(page, "admin-order-detail", async () => {
    await page.goto(`/admin/commerce/orders/${orderNumber}`);
    await expect(main.getByRole("heading", { name: orderNumber, level: 1 })).toBeVisible();
  });

  await main.getByRole("button", { name: "Move to Delivered" }).click();
  await page.getByRole("alertdialog").getByRole("button").last().click({ timeout: 3000 }).catch(() => undefined);
  await expect(main.getByText("Delivered", { exact: true }).first()).toBeVisible();
});

test("public order tracking shows the parcel", async ({ page }) => {
  test.skip(!orderNumber, "needs the order");
  await page.goto("/order");
  await page.getByLabel("Order number").fill(orderNumber);
  await page.getByLabel("Email").fill(BUYER.email);
  await page.getByRole("button", { name: "Find order" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Delivered");
  await expect(page.getByTestId("order-tracking")).toContainText("1Z999TEST0000001");
});

test("return → receive → refund (fake) → stock restored", async ({ page }) => {
  test.skip(!orderNumber, "needs the order");
  await login(page);
  const before = await stockOf(page, "NOTE-LINED");
  await page.context().clearCookies();

  await page.goto("/returns");
  await page.getByLabel("Order number").fill(orderNumber);
  await page.getByLabel("Email").fill(BUYER.email);
  await page.getByRole("button", { name: "Load order" }).click();
  await page.getByLabel(/Quantity to return: Field Notebook/).selectOption("2");
  await page.getByLabel("Reason").selectOption({ label: "Wrong size" });
  await page.getByRole("button", { name: "Request return" }).click();
  await expect(page.getByText(/Return request .+ received/)).toBeVisible();

  await login(page);
  await page.goto("/admin/commerce/returns");
  const main = page.locator("main").first();
  await expect(main.getByRole("listitem").filter({ hasText: orderNumber })).toContainText("Reason: Wrong size");
  await shotMatrix(page, "admin-returns", async () => {
    await page.goto("/admin/commerce/returns");
    await expect(main.getByText(orderNumber).first()).toBeVisible();
  });
  await main.getByRole("button", { name: "Approve" }).first().click();
  await main.getByRole("button", { name: "Mark received" }).first().click();
  await expect.poll(() => stockOf(page, "NOTE-LINED")).toBe(before + 2);
  await main.getByRole("button", { name: "Refund", exact: true }).first().click();
  await page.getByRole("alertdialog").getByRole("button").last().click({ timeout: 3000 }).catch(() => undefined);
  await expect(main.getByRole("listitem").filter({ hasText: orderNumber })).toContainText("Refunded");

  // The order shows the refund; the public tracker too.
  const r = await api(page.request, "GET", `/commerce/orders/${orderNumber}`);
  const order = (r.body?.order ?? r.body) as { refundedTotal?: number; refunded?: number; status: string };
  expect(order.refundedTotal ?? order.refunded).toBeGreaterThan(0);
  await page.goto("/order");
  await page.getByLabel("Order number").fill(orderNumber);
  await page.getByLabel("Email").fill(BUYER.email);
  await page.getByRole("button", { name: "Find order" }).click();
  await expect(page.getByTestId("order-refunded")).toBeVisible();
});

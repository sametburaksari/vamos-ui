import { expect, test, type Page } from "@playwright/test";
import { login, shotMatrix } from "./helpers";

const TITLE = "Spring notes";
const SLUG = "spring-notes";
const HEADING = "Fresh arrivals this week";

const canvas = (page: Page) => page.frameLocator('main[aria-label="Page canvas"] iframe');
const inspector = (page: Page) => page.getByRole("complementary", { name: "Block settings" });

test.describe.configure({ mode: "serial" });

test("pages list: create a page and open it in the editor", async ({ page }) => {
  await login(page);
  await page.goto("/admin/pages");
  await expect(page.getByRole("heading", { name: "Pages", level: 1 })).toBeVisible();
  await shotMatrix(page, "admin-pages", async () => {
    await page.goto("/admin/pages");
    await expect(page.getByRole("link", { name: "About" }).first()).toBeVisible();
  });
  await page.getByRole("button", { name: "New page" }).first().click();
  const dialog = page.getByRole("dialog", { name: "New page" });
  await dialog.getByRole("textbox", { name: "Title" }).fill(TITLE);
  await dialog.getByRole("textbox", { name: "Address" }).fill(SLUG);
  await dialog.getByRole("button", { name: "Create and edit" }).click();
  await expect(page).toHaveURL(/\/admin\/pages\/[^/]+\/edit$/);
  await expect(page.getByRole("banner").getByText(TITLE)).toBeVisible();
});

test("editor: insert, edit, style, undo/redo, drag, save, publish → public page", async ({ page }) => {
  await login(page);
  await page.goto("/admin/pages");
  await page.getByRole("link", { name: TITLE }).first().click();
  await expect(page).toHaveURL(/\/edit$/);
  const frame = canvas(page);
  await expect(frame.getByRole("button", { name: "Add section" })).toBeVisible();

  // The "Add section" zone sits above the site footer (regression: it was rendered below it).
  const addBox = await frame.getByRole("button", { name: "Add section" }).boundingBox();
  const footBox = await frame.getByRole("contentinfo").boundingBox();
  expect(addBox && footBox && addBox.y < footBox.y, "Add section above the footer").toBeTruthy();

  // Click-to-insert: container, then a heading and a button inside it.
  await page.getByRole("button", { name: "Add Container" }).click();
  await expect(page.getByRole("navigation", { name: "Selected block path" }).getByRole("button", { name: "Container" })).toBeVisible();
  await page.getByRole("button", { name: "Add Heading" }).click();
  await inspector(page).getByLabel("Text").fill(HEADING);
  await expect(frame.getByRole("heading", { name: HEADING })).toBeVisible();
  await page.getByRole("button", { name: "Add Button" }).click();
  await inspector(page).getByRole("textbox", { name: "Label" }).fill("Shop the range");
  await inspector(page).getByRole("textbox", { name: "Href" }).fill("/shop");
  await expect(frame.getByRole("link", { name: "Shop the range" })).toBeVisible();

  // Style: give the container a dark colour mode.
  await page.getByRole("navigation", { name: "Selected block path" }).getByRole("button", { name: "Container" }).click();
  await inspector(page).getByRole("tab", { name: "Style" }).click();
  await inspector(page).getByRole("radiogroup", { name: "Colour mode" }).getByRole("radio", { name: "Dark" }).click();
  const darkBox = frame.locator('[data-block-type="container"] .dark, [data-block-type="container"].dark, [data-block-type="container"] [data-mode="dark"], .dark[data-block-id]').first();
  await expect(darkBox).toBeAttached();

  // Undo removes the style change, redo brings it back.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(darkBox).not.toBeAttached();
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(darkBox).toBeAttached();

  // One native drag from the widgets panel onto the canvas (HTML5 DnD across the iframe).
  const before = await frame.locator("[data-block-id]").count();
  await page.getByRole("button", { name: "Add Paragraph" }).dragTo(page.locator('main[aria-label="Page canvas"] iframe'), { targetPosition: { x: 400, y: 200 } });
  await expect.soft(frame.locator("[data-block-id]"), "drag from the panel added a block").toHaveCount(before + 1, { timeout: 5000 });

  // Save (Cmd/Ctrl+S), then publish.
  await page.keyboard.press("ControlOrMeta+s");
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByText("Page published.")).toBeVisible();

  // At 900 px the top bar groups must not overlap and the icon-only panel tabs keep their names.
  await page.setViewportSize({ width: 900, height: 900 });
  const boxes = await page.evaluate(() => [".vbe-topbar-start", ".vbe-topbar-center", ".vbe-topbar-end"].map((s) => {
    const el = document.querySelector(s)!;
    const kids = [...el.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width > 0);
    return { left: Math.min(...kids.map((r) => r.left)), right: Math.max(...kids.map((r) => r.right)) };
  }));
  expect(boxes[0]!.right, "title clear of the centre group").toBeLessThanOrEqual(boxes[1]!.left + 1);
  expect(boxes[1]!.right, "centre group clear of save/publish").toBeLessThanOrEqual(boxes[2]!.left + 1);
  for (const name of ["Widgets", "Navigator", "Library", "Page"]) await expect(page.getByRole("tab", { name })).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });

  await shotMatrix(page, "admin-editor", async () => {
    await page.reload();
    await expect(frame.getByRole("heading", { name: HEADING })).toBeVisible();
  });

  // The public page shows the published blocks.
  await page.goto(`/${SLUG}`);
  await expect(page.getByRole("heading", { name: HEADING })).toBeVisible();
  await expect(page.getByRole("link", { name: "Shop the range" })).toHaveAttribute("href", "/shop");
  await expect(page).toHaveTitle(new RegExp(TITLE));
});

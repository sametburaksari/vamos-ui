import { expect, test } from "@playwright/test";
import { gradientPng } from "../scripts/png";
import { api, login, shotMatrix } from "./helpers";

test("media: upload an image and give it alt text", async ({ page }) => {
  await login(page);
  await page.goto("/admin/media");
  await expect(page.getByRole("grid", { name: "Files" })).toBeVisible();
  const png = gradientPng(64, 48, [200, 120, 60], [40, 80, 160]);
  await page.locator('input[type="file"]').last().setInputFiles({ name: "harbour-crate.png", mimeType: "image/png", buffer: Buffer.from(png) });
  const cell = page.getByRole("gridcell", { name: /harbour-crate\.png/ });
  await expect(cell).toBeVisible();
  await expect(page.getByText("4 files")).toBeVisible();

  await cell.click();
  const alt = page.getByRole("textbox", { name: "Alt text" });
  await alt.fill("A wooden crate on a blue background");
  await alt.press("Tab");
  await page.getByRole("button", { name: "Save", exact: true }).click().catch(() => undefined);

  // The alt text is stored on the asset.
  await expect
    .poll(async () => {
      const r = await api(page.request, "GET", "/media?q=harbour");
      const items = (r.body?.items ?? r.body?.data ?? []) as { filename?: string; name?: string; alt?: string }[];
      return items.find((i) => /harbour/.test(i.filename ?? i.name ?? ""))?.alt;
    })
    .toBe("A wooden crate on a blue background");

  await page.keyboard.press("Escape");
  await shotMatrix(page, "admin-media", async () => {
    await page.goto("/admin/media");
    await expect(page.getByRole("grid", { name: "Files" })).toBeVisible();
  });
});

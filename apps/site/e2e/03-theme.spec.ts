import { expect, test } from "@playwright/test";
import { login, shotMatrix } from "./helpers";

test("settings: a theme change shows on the public site", async ({ page }) => {
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-accent", "ocean");

  await login(page);
  await page.goto("/admin/settings");
  const theme = page.getByRole("region", { name: "Theme" });
  await theme.getByRole("radiogroup", { name: "Accent colour" }).getByRole("radio", { name: "Ember" }).click();
  await theme.getByRole("radiogroup", { name: "Density" }).getByRole("radio", { name: "Compact" }).click();
  await theme.getByRole("radiogroup", { name: "Colour mode" }).getByRole("radio", { name: "Dark" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();

  await page.goto("/");
  await expect(html).toHaveAttribute("data-accent", "ember");
  await expect(html).toHaveAttribute("data-density", "compact");
  await expect(html).toHaveClass(/\bdark\b/);

  // Put the original theme back for the following specs.
  await page.goto("/admin/settings");
  await theme.getByRole("radiogroup", { name: "Accent colour" }).getByRole("radio", { name: "Ocean" }).click();
  await theme.getByRole("radiogroup", { name: "Density" }).getByRole("radio", { name: "Comfortable" }).click();
  await theme.getByRole("radiogroup", { name: "Colour mode" }).getByRole("radio", { name: "Follow the visitor" }).click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();
  await page.goto("/");
  await expect(html).toHaveAttribute("data-accent", "ocean");

  await shotMatrix(page, "admin-settings", async () => {
    await page.goto("/admin/settings");
    await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
  });
});

import { expect, test } from "@playwright/test";
import { OWNER, shot } from "./helpers";

test("first run: setup creates the owner, then sign out and sign in again", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Set up your site" })).toBeVisible({ timeout: 90_000 });
  await shot(page, "admin-setup-1440-light");
  // The seed already created the site settings; the form still asks for a name.
  await page.getByRole("textbox", { name: "Site name" }).fill("Fieldstone Supply");
  await page.getByRole("textbox", { name: "Your name" }).fill(OWNER.name);
  await page.getByRole("textbox", { name: "Email" }).fill(OWNER.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Create owner account" }).click();
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();

  // Sign out through the user menu, then sign in with the form.
  await page.getByRole("button", { name: `Account menu for ${OWNER.name}` }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await shot(page, "admin-login-1440-light");
  await page.getByRole("textbox", { name: "Email" }).fill(OWNER.email);
  await page.getByRole("textbox", { name: "Password", exact: true }).fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").or(page.getByText(/not correct|incorrect|wrong/i)).first()).toBeVisible();
  await page.getByRole("textbox", { name: "Password", exact: true }).fill(OWNER.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
});

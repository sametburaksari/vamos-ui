import { expect, test } from "@playwright/test";
import { api, EDITOR, login, outbox } from "./helpers";

test("an invited editor can edit pages but cannot reach the store", async ({ page, browser }) => {
  await login(page);
  await page.goto("/admin/users");
  await page.getByRole("button", { name: "Invite" }).first().click();
  const dialog = page.getByRole("dialog", { name: "Invite someone" });
  await dialog.getByRole("textbox", { name: "Name" }).fill(EDITOR.name);
  await dialog.getByRole("textbox", { name: "Email" }).fill(EDITOR.email);
  await dialog.getByRole("radio", { name: /^Editor/ }).or(dialog.getByRole("combobox", { name: "Role" })).first().click();
  const roleSelect = dialog.getByRole("combobox", { name: "Role" });
  if (await roleSelect.count()) await roleSelect.selectOption({ label: "Editor" }).catch(() => undefined);
  await dialog.getByRole("button", { name: "Invite" }).click();
  await expect(page.getByText(`Invitation sent to ${EDITOR.email}.`)).toBeVisible();

  // The invitation link from the dev outbox.
  const mail = outbox().reverse().find((m) => m.to === EDITOR.email || String(m.to).includes(EDITOR.email));
  expect(mail, "invitation mail in the outbox").toBeTruthy();
  const link = mail!.text.match(/https?:\/\/\S+\/admin\/invite\?token=[\w-]+/)?.[0];
  expect(link, mail!.text).toBeTruthy();

  const ctx = await browser.newContext();
  const ed = await ctx.newPage();
  await ed.goto(new URL(link!).pathname + new URL(link!).search);
  await expect(ed.getByRole("heading", { name: "Accept the invitation" })).toBeVisible();
  await ed.getByRole("textbox", { name: "Password", exact: true }).fill(EDITOR.password);
  const repeat = ed.getByRole("textbox", { name: /Repeat/ });
  if (await repeat.count()) await repeat.fill(EDITOR.password);
  await ed.getByRole("button", { name: "Join" }).click();
  await expect(ed.getByRole("heading", { name: /Welcome back/ })).toBeVisible();

  // Navigation hides the store; the screen and the API refuse it.
  await expect(ed.getByRole("link", { name: "Pages" })).toBeVisible();
  await expect(ed.getByRole("link", { name: "Orders" })).toHaveCount(0);
  await ed.goto("/admin/commerce/orders");
  await expect(ed.getByRole("heading", { name: "No access" })).toBeVisible();
  const r = await api(ed.request, "GET", "/commerce/orders");
  expect(r.status).toBe(403);
  // …but pages are fine.
  expect((await api(ed.request, "GET", "/pages")).status).toBe(200);
  await ctx.close();
});

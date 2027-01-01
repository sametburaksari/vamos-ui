// End-to-end flows of the admin shell in jsdom: the real admin API (memoryStore, memory blobs)
// behind a cookie-jar fetch, so session, permissions and conflicts behave like production.
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { memoryStore } from "@vamos-ui/react/data";
import { createAdminApi, type AdminExtension } from "../../api/admin-api";
import { createAdminClient, type AdminClient } from "../../api/client";
import { memoryBlobs } from "../../media/blobs";
import type { MailMessage } from "../../auth/auth";
import { testRegistry } from "../../test-fixtures";
import type { AdminScreenProps, AdminUiExtension } from "./extension";
import { AdminApp } from "./app";

vi.mock("../editor", () => ({
  PageEditor: (p: { pageId: string; onExit: () => void }) => (
    <div data-testid="page-editor">
      editing {p.pageId}
      <button type="button" onClick={p.onExit}>
        Leave editor
      </button>
    </div>
  ),
}));

const PASSWORD = "correct horse battery";

function backend(opts: { extensions?: AdminExtension[] } = {}) {
  const store = memoryStore();
  const mail: MailMessage[] = [];
  const api = createAdminApi({
    store,
    blobs: memoryBlobs("/media"),
    registry: testRegistry,
    mailer: { send: async (msg) => void mail.push(msg) },
    auth: { iterations: 1000 },
    ...opts,
  });
  const origin = window.location.origin;
  const browser = () => {
    const jar = new Map<string, string>();
    const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set("origin", origin);
      headers.set("sec-fetch-site", "same-origin");
      if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
      const res = await api(new Request(String(input), { ...init, headers }));
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(";");
        const [k, v] = pair!.split("=");
        if (/Max-Age=0/i.test(c)) jar.delete(k!);
        else jar.set(k!, v!);
      }
      return res;
    }) as typeof fetch;
    return createAdminClient(`${origin}/admin/api`, fetchImpl);
  };
  return { api, store, mail, browser };
}

async function ownerSite(opts: { extensions?: AdminExtension[] } = {}) {
  const b = backend(opts);
  const owner = b.browser();
  await owner.setup({ email: "ada@example.test", name: "Ada Lovelace", password: PASSWORD, siteName: "Northwind Bakery", locale: "en" });
  return { ...b, owner };
}

function at(path: string) {
  window.history.replaceState(null, "", path);
}

function mount(client: AdminClient, props: Partial<React.ComponentProps<typeof AdminApp>> = {}) {
  const user = userEvent.setup();
  const utils = render(<AdminApp client={client} registry={testRegistry} {...props} />);
  return { user, ...utils };
}

beforeEach(() => {
  at("/admin");
  window.localStorage.clear();
});
afterEach(() => cleanup());

describe("session bootstrap", () => {
  it("runs first-run setup, lands on the dashboard, signs out and back in", async () => {
    const b = backend();
    const client = b.browser();
    const { user } = mount(client);

    await screen.findByRole("heading", { name: "Set up your site" });
    await user.type(screen.getByLabelText(/Site name/), "Northwind Bakery");
    await user.type(screen.getByLabelText(/Your name/), "Ada Lovelace");
    await user.type(screen.getByLabelText(/^Email/), "ada@example.test");
    await user.type(screen.getByLabelText(/^Password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Create owner account" }));

    await screen.findByRole("heading", { name: "Welcome back, Ada." });
    expect(window.location.pathname).toBe("/admin");

    // Sign out through the user menu.
    await user.click(screen.getByRole("button", { name: /Ada Lovelace|Account/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    await screen.findByRole("heading", { name: "Sign in" });

    await user.type(screen.getByLabelText(/^Email/), "ada@example.test");
    await user.type(screen.getByLabelText(/^Password/), PASSWORD);
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: "Welcome back, Ada." });
  });

  it("shows the API's error on a wrong password", async () => {
    const { browser } = await ownerSite();
    const { user } = mount(browser());
    await screen.findByRole("heading", { name: "Sign in" });
    await user.type(screen.getByLabelText(/^Email/), "ada@example.test");
    await user.type(screen.getByLabelText(/^Password/), "wrong password 123");
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/sign in/i);
  });
});

// ---------------------------------------------------------------------------------------------

function ShopHome(p: AdminScreenProps) {
  return (
    <div>
      <h2>Shop home</h2>
      <p>locale {p.locale}</p>
      <button type="button" onClick={() => p.navigate(`${p.basePath}/shop/orders/ord_42`)}>
        Open order
      </button>
    </div>
  );
}
function Boom(): React.ReactElement {
  throw new Error("boom");
}
const shopUi: AdminUiExtension = {
  id: "shop",
  screens: [
    { path: "", title: { en: "Shop", tr: "Mağaza" }, component: ShopHome },
    { path: "orders/:id", title: "Order", component: (p) => <h2>Order {p.params.id}</h2> },
    { path: "secret", title: "Secret", permission: "shop.secret", component: () => <h2>Secret screen</h2> },
    { path: "boom", title: "Boom", component: Boom },
  ],
  widgets: [{ id: "today", title: "Today", component: () => <p>3 orders today</p> }],
};
const shopApi: AdminExtension = { id: "shop", permissions: [{ id: "shop.secret", roles: ["admin"] }] };

async function addViewer(site: Awaited<ReturnType<typeof ownerSite>>) {
  await site.owner.users.invite({ email: "vera@example.test", name: "Vera Viewer", role: "viewer" });
  const token = /token=([^\s&]+)/.exec(site.mail.at(-1)!.text)![1]!;
  const viewer = site.browser();
  await viewer.acceptInvite(token, PASSWORD);
  return viewer;
}

describe("routing", () => {
  it("routes extension screens, params, widgets and 404s", async () => {
    const site = await ownerSite({ extensions: [shopApi] });
    const { user } = mount(site.owner, { extensions: [shopUi] });

    await screen.findByRole("heading", { name: "Welcome back, Ada." });
    expect(screen.getByText("3 orders today")).toBeInTheDocument();
    // The extension's index screen gets a nav entry even without an API nav item.
    const shopLink = document.querySelector<HTMLAnchorElement>('a[href="/admin/shop"]');
    expect(shopLink).not.toBeNull();
    await user.click(shopLink!);
    await screen.findByRole("heading", { name: "Shop home" });
    expect(window.location.pathname).toBe("/admin/shop");
    expect(document.title).toBe("Shop");

    await user.click(screen.getByRole("button", { name: "Open order" }));
    await screen.findByRole("heading", { name: "Order ord_42" });

    // Browser back goes to the previous screen.
    window.history.back();
    await screen.findByRole("heading", { name: "Shop home" });

    // Core nav link → client-side navigation.
    await user.click(document.querySelector<HTMLAnchorElement>('a[href="/admin/redirects"]')!);
    await screen.findByRole("heading", { name: "Redirects" });
  });

  it("shows not-found and crash screens without losing the shell", async () => {
    const site = await ownerSite({ extensions: [shopApi] });
    at("/admin/no-such-screen");
    const { user } = mount(site.owner, { extensions: [shopUi] });
    await screen.findByRole("heading", { name: "Page not found" });

    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const onError = vi.fn();
    cleanup();
    at("/admin/shop/boom");
    mount(site.owner, { extensions: [shopUi], onError });
    await screen.findByRole("heading", { name: "This screen stopped working" });
    expect(onError).toHaveBeenCalled();
    spy.mockRestore();
    await user.click(screen.getByRole("button", { name: "Go to the dashboard" }));
    await screen.findByRole("heading", { name: "Welcome back, Ada." });
  });

  it("mounts the page editor full-screen and leaves it back to the list", async () => {
    const site = await ownerSite();
    const page = await site.owner.pages.create({ title: "About", slugs: { en: "about" } });
    at(`/admin/pages/${page.id}/edit`);
    const { user } = mount(site.owner);
    expect(await screen.findByTestId("page-editor")).toHaveTextContent(`editing ${page.id}`);
    expect(document.querySelector('[data-slot="app-shell"]')).toBeNull();
    await user.click(screen.getByRole("button", { name: "Leave editor" }));
    await screen.findByRole("heading", { name: "Pages" });
    expect(window.location.pathname).toBe("/admin/pages");
  });

  it("redirects signed-in users away from the sign-in screens", async () => {
    const site = await ownerSite();
    at("/admin/login");
    mount(site.owner);
    await screen.findByRole("heading", { name: "Welcome back, Ada." });
    expect(window.location.pathname).toBe("/admin");
  });
});

describe("permissions", () => {
  it("hides nav items and blocks screens the role does not include", async () => {
    const site = await ownerSite({ extensions: [shopApi] });
    const viewer = await addViewer(site);
    at("/admin");
    mount(viewer, { extensions: [shopUi] });
    await screen.findByRole("heading", { name: "Welcome back, Vera." });

    const hrefs = [...document.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/admin/pages");
    expect(hrefs).toContain("/admin/media");
    expect(hrefs).not.toContain("/admin/users");
    expect(hrefs).not.toContain("/admin/settings");
    expect(hrefs).not.toContain("/admin/activity");
    // Viewers cannot create pages: no quick action, no "New" menu.
    expect(screen.queryByRole("link", { name: "New page" })).toBeNull();

    cleanup();
    at("/admin/users");
    mount(viewer, { extensions: [shopUi] });
    await screen.findByRole("heading", { name: "No access" });

    cleanup();
    at("/admin/shop/secret");
    mount(viewer, { extensions: [shopUi] });
    await screen.findByRole("heading", { name: "No access" });
    expect(screen.queryByText("Secret screen")).toBeNull();
  });

  it("lets owners open permission-guarded extension screens", async () => {
    const site = await ownerSite({ extensions: [shopApi] });
    at("/admin/shop/secret");
    mount(site.owner, { extensions: [shopUi] });
    await screen.findByRole("heading", { name: "Secret screen" });
  });
});

describe("pages", () => {
  it("creates, opens, duplicates and deletes pages", async () => {
    const site = await ownerSite();
    at("/admin/pages");
    const { user } = mount(site.owner);
    await screen.findByRole("heading", { name: "Pages" });
    await screen.findByText("No pages yet");

    await user.click(screen.getAllByRole("button", { name: "New page" })[0]!);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "About us");
    expect(within(dialog).getByLabelText(/^Address/)).toHaveValue("about-us");
    await user.click(within(dialog).getByRole("button", { name: "Create and edit" }));

    const editor = await screen.findByTestId("page-editor");
    const [created] = await site.owner.pages.list();
    expect(created).toMatchObject({ title: "About us", slugs: { en: "about-us" }, status: "draft" });
    expect(editor).toHaveTextContent(created!.id);
    expect(window.location.pathname).toBe(`/admin/pages/${created!.id}/edit`);

    await user.click(screen.getByRole("button", { name: "Leave editor" }));
    await screen.findByRole("heading", { name: "Pages" });
    expect(await screen.findAllByText("About us")).not.toHaveLength(0);

    // Duplicate from the row menu.
    await user.click(rowMenuButton("About us"));
    await user.click(await screen.findByRole("menuitem", { name: "Duplicate" }));
    await waitFor(async () => expect(await site.owner.pages.list()).toHaveLength(2));
    expect((await site.owner.pages.list()).map((p) => p.slugs.en).sort()).toEqual(["about-us", "about-us-copy"]);
    await screen.findAllByText("About us (copy)");

    // Delete the copy (confirm dialog).
    await user.click(rowMenuButton("About us (copy)"));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    const confirmDialog = await screen.findByRole("alertdialog");
    await user.click(within(confirmDialog).getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect(await site.owner.pages.list()).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("About us (copy)")).toBeNull());
  });

  it("refuses an address another page already uses", async () => {
    const site = await ownerSite();
    await site.owner.pages.create({ title: "Contact", slugs: { en: "contact" } });
    at("/admin/pages?new=1");
    const { user } = mount(site.owner);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Title/), "Contact");
    expect(await within(dialog).findByText("Another page uses this address.")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Create and edit" })).toBeDisabled();
  });
});

/** The "⋯" button of the data-table row whose title is `title`. */
function rowMenuButton(title: string): HTMLElement {
  const rows = screen.getAllByRole("row").filter((r) => within(r).queryAllByText(title, { exact: true }).length);
  const row = rows[0]!;
  const buttons = within(row).getAllByRole("button");
  return buttons[buttons.length - 1]!;
}

describe("settings", () => {
  it("saves changes as a patch", async () => {
    const site = await ownerSite();
    at("/admin/settings");
    const { user } = mount(site.owner);
    const name = await screen.findByLabelText(/^Site name/);
    expect(name).toHaveValue("Northwind Bakery");
    await user.clear(name);
    await user.type(name, "Northwind Kitchen");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await site.owner.site.get()).name).toBe("Northwind Kitchen"));
    // Untouched sections keep their values.
    expect((await site.owner.site.get()).locales).toEqual(["en"]);
  });

  it("reports a conflict when someone else saved first, and reloads", async () => {
    const site = await ownerSite();
    const other = site.browser();
    await other.login("ada@example.test", PASSWORD);
    at("/admin/settings");
    const { user } = mount(site.owner);
    const name = await screen.findByLabelText(/^Site name/);
    await user.clear(name);
    await user.type(name, "Mine");

    await other.site.update({ name: "Theirs" });
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText("Someone else changed the settings");
    expect((await site.owner.site.get()).name).toBe("Theirs");

    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.getByLabelText(/^Site name/)).toHaveValue("Theirs"));
  });

  it("previews theme axes live", async () => {
    const site = await ownerSite();
    at("/admin/settings");
    const { user } = mount(site.owner);
    const preview = await screen.findByTestId("theme-preview");
    expect(preview).toHaveAttribute("data-accent", "graphite");
    await user.click(screen.getByRole("radio", { name: "Ocean" }));
    expect(preview).toHaveAttribute("data-accent", "ocean");
    await user.click(screen.getByRole("radio", { name: "Glass" }));
    expect(preview).toHaveAttribute("data-material", "glass");
  });
});

describe("locale", () => {
  it("uses the browser's language until someone signs in", async () => {
    const client = backend().browser();
    const languages = vi.spyOn(navigator, "languages", "get").mockReturnValue(["de-DE", "tr-TR", "en"]);
    try {
      at("/admin");
      mount(client);
      await screen.findByRole("heading", { name: "Sitenizi kurun" });
    } finally {
      languages.mockRestore();
    }
  });

  it("renders Turkish strings", async () => {
    const site = await ownerSite();
    at("/admin/pages");
    mount(site.owner, { locale: "tr" });
    await screen.findByRole("heading", { name: "Sayfalar" });
    expect(screen.getAllByRole("button", { name: "Yeni sayfa" }).length).toBeGreaterThan(0);
  });
});

describe("core screens", () => {
  it.each([
    ["library", "Sections"],
    ["menus", "Menus"],
    ["media", "Media"],
    ["redirects", "Redirects"],
    ["users", "Users"],
    ["settings", "Settings"],
    ["activity", "Activity"],
    ["account", "Account"],
  ])("renders %s for an owner", async (path, heading) => {
    const site = await ownerSite();
    at(`/admin/${path}`);
    mount(site.owner);
    await screen.findByRole("heading", { level: 1, name: heading });
    await waitFor(() => expect(document.querySelector('[aria-busy="true"]')).toBeNull());
    expect(screen.queryByText("This screen stopped working")).toBeNull();
  });

  it("builds a menu with a page link and saves it", async () => {
    const site = await ownerSite();
    const page = await site.owner.pages.create({ title: "Menu card", slugs: { en: "menu-card" } });
    at("/admin/menus");
    const { user } = mount(site.owner);
    await screen.findByText("No menus yet");
    await user.click(screen.getAllByRole("button", { name: "New menu" })[0]!);
    let dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Name/), "Main");
    await user.type(within(dialog).getByLabelText(/^Location/), "header");
    await user.click(within(dialog).getByRole("button", { name: "Create" }));
    await screen.findByRole("heading", { name: "Main" });

    await user.click(screen.getByRole("button", { name: "Add item" }));
    dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Label/), "Our menu");
    await user.selectOptions(within(dialog).getByLabelText(/^Page/), page.id);
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    await screen.findByText("Unsaved changes");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(async () => expect((await site.owner.menus.list())[0]?.items.en).toEqual([expect.objectContaining({ label: "Our menu", pageId: page.id })]));
  });

  it("invites a user with a role", async () => {
    const site = await ownerSite();
    at("/admin/users?invite=1");
    const { user } = mount(site.owner);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/^Email/), "eda@example.test");
    await user.type(within(dialog).getByLabelText(/^Name/), "Eda Editor");
    await user.click(within(dialog).getByRole("radio", { name: /Viewer/ }));
    await user.click(within(dialog).getByRole("button", { name: "Invite" }));
    await waitFor(async () => expect((await site.owner.users.list()).find((u) => u.email === "eda@example.test")).toMatchObject({ role: "viewer", status: "invited" }));
    expect(site.mail.at(-1)!.to).toBe("eda@example.test");
    await screen.findAllByText("Eda Editor");
  });

  it("changes the password from the account screen", async () => {
    const site = await ownerSite();
    at("/admin/account");
    const { user } = mount(site.owner);
    await user.type(await screen.findByLabelText(/^Current password/), PASSWORD);
    await user.type(screen.getByLabelText(/^New password/), "an even better passphrase");
    await user.type(screen.getByLabelText(/^Repeat password/), "an even better passphrase");
    await user.click(screen.getByRole("button", { name: "Change password" }));
    await waitFor(async () => expect(await site.browser().login("ada@example.test", "an even better passphrase")).toMatchObject({ user: { email: "ada@example.test" } }));
  });
});

describe("expired session", () => {
  it("falls back to sign in when the session ends while browsing", async () => {
    const site = await ownerSite();
    at("/admin");
    const { user } = mount(site.owner);
    await screen.findByRole("heading", { name: "Welcome back, Ada." });
    // Signed out everywhere from another device.
    const other = site.browser();
    await other.login("ada@example.test", PASSWORD);
    await other.logoutAll();
    await user.click(document.querySelector<HTMLAnchorElement>('a[href="/admin/redirects"]')!);
    await screen.findByRole("heading", { name: "Sign in" });
    expect(window.location.pathname).toBe("/admin/redirects");
  });
});

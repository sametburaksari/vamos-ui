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

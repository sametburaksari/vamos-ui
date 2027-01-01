"use client";
// The signed-in frame: the kit's AppShell (sidebar that collapses to a rail at medium widths and
// a sheet on narrow windows, top bar, ⌘K, toasts, confirm) with navigation from the session.

import * as React from "react";
import { AppShell, AppShellProvider, ModeToggle, toast, type AppDefinition, type MenuEntry, type NavItem, type NavNode } from "@vamos-ui/react";
import type { AdminNavItem } from "../../api/admin-api";
import { useAdmin, type AdminContextValue } from "./context";
import { IconAccount, IconDashboard, IconLanguage, IconPages, IconPuzzle, IconSignOut, IconUpload, navIcons } from "./icons";
import { ADMIN_LOCALES } from "./messages";
import { adminHref, pickText, relativePath, trimSlashes } from "./router";

/** Sidebar entries from the session's nav (already permission-filtered by the API) plus extension screens without a nav item. */
export function buildNav(admin: Pick<AdminContextValue, "session" | "extensions" | "basePath" | "locale" | "can">): NavNode[] {
  const { session, extensions, basePath, locale, can } = admin;
  const base = basePath;
  const items: (AdminNavItem & { ext?: boolean })[] = session.nav.map((n) => ({ ...n, ext: n.id.includes(".") }));
  for (const ext of extensions) {
    const prefix = adminHref(base, ext.id);
    if (items.some((n) => n.href === prefix || n.href.startsWith(`${prefix}/`))) continue;
    const index = ext.screens.find((s) => trimSlashes(s.path) === "") ?? ext.screens.find((s) => !s.path.includes(":"));
    if (!index || (index.permission && !can(index.permission))) continue;
    items.push({ id: `${ext.id}.index`, label: index.title, href: adminHref(base, `${ext.id}/${trimSlashes(index.path)}`), order: 70, ext: true });
  }
  items.sort((a, b) => (a.order ?? 100) - (b.order ?? 100));

  const toItem = (n: AdminNavItem & { ext?: boolean }): NavItem => {
    const key = (n.icon ?? n.id.split(".").pop() ?? "").toLowerCase();
    const isHome = relativePath(n.href, base) === "";
    return {
      id: n.id,
      label: pickText(n.label, locale),
      href: n.href,
      icon: navIcons[key] ?? (n.ext ? IconPuzzle : undefined),
      ...(isHome ? { match: (path: string) => relativePath(path, base) === "" } : {}),
    };
  };

  const out: NavNode[] = [];
  const groups = new Map<string, { type: "group"; id: string; label: string; items: NavItem[] }>();
  for (const n of items) {
    if (!n.group) {
      out.push(toItem(n));
      continue;
    }
    let g = groups.get(n.group);
    if (!g) {
      g = { type: "group", id: `group.${n.group}`, label: groupHeading(n.group, items, locale), items: [] };
      groups.set(n.group, g);
      out.push(g);
    }
    g.items.push(toItem(n));
  }
  return out;
}

/** Sidebar heading for a nav group: the first `groupLabel` given for it, else the id title-cased ("commerce" → "Commerce"). */
export function groupHeading(group: string, items: readonly AdminNavItem[], locale: string): string {
  const named = items.find((n) => n.group === group && n.groupLabel !== undefined);
  if (named) return pickText(named.groupLabel, locale);
  const words = group.replace(/[-_.]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function AdminLayout({ siteUrl, children }: { siteUrl?: string; children: React.ReactNode }) {
  const admin = useAdmin();
  const { session, client, m, locale, setLocale, href, can, refreshSession, navigate, errorText } = admin;
  const user = session.user!;
  const [site, setSite] = React.useState<{ name: string; url?: string } | null>(null);

  React.useEffect(() => {
    if (!can("site.read")) return;
    let live = true;
    client.site
      .get()
      .then((s) => live && setSite({ name: s.name, ...(s.url ? { url: s.url } : {}) }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [client, can]);

  const nav = React.useMemo(() => buildNav(admin), [admin.session, admin.extensions, admin.basePath, admin.locale, admin.can]); // eslint-disable-line react-hooks/exhaustive-deps

  const viewSite = siteUrl ?? site?.url ?? "/";
  const app: AppDefinition = {
    id: "admin",
    name: site?.name || m.shell.admin,
    description: m.shell.admin,
    icon: IconDashboard,
    href: href(""),
    nav,
    links: [{ id: "view-site", label: m.shell.viewSite, href: viewSite, external: true }],
    newMenu: [
      ...(can("pages.write") ? [{ id: "new-page", label: m.shell.newPage, icon: <IconPages />, href: href("pages?new=1") }] : []),
      ...(can("media.write") && session.features.media ? [{ id: "upload", label: m.shell.uploadMedia, icon: <IconUpload />, href: href("media?upload=1") }] : []),
    ],
  };
  if (!app.newMenu?.length) delete app.newMenu;

  const signOut = async () => {
    try {
      await client.logout();
    } catch {
      /* the session may already be gone */
    }
    await refreshSession().catch(() => undefined);
    navigate(href("login"), { replace: true });
    toast(m.shell.signedOut);
  };

  const changeLocale = (code: string) => {
    setLocale(code);
    client.updateMe({ locale: code }).catch((e) => toast.danger(errorText(e)));
  };

  const menu: MenuEntry[] = [
    { id: "account", label: m.shell.account, icon: <IconAccount />, href: href("account") },
    {
      type: "submenu",
      id: "language",
      label: m.shell.language,
      icon: <IconLanguage />,
      items: [{ type: "radio", id: "language-options", value: locale.split("-")[0]!, onValueChange: changeLocale, options: ADMIN_LOCALES.map((l) => ({ value: l.code, label: l.label })) }],
    },
    { type: "separator" },
    { id: "sign-out", label: m.shell.signOut, icon: <IconSignOut />, onSelect: () => void signOut() },
  ];

  return (
    <AppShellProvider apps={[app]} activeApp="admin">
      <AppShell
        actions={<ModeToggle storageKey="vamos-admin:mode" modes={["light", "dark", "system"]} />}
        user={{ name: user.name, email: user.email, items: menu }}
      >
        {children}
      </AppShell>
    </AppShellProvider>
  );
}

"use client";
// <AdminApp>: the whole admin as one client component. Owns routing (History API), the session
// bootstrap, the sign-in screens, the shell layout and the full-screen page editor.

import * as React from "react";
import { Button, ConfirmProvider, EmptyState, Spinner, Toaster, TooltipProvider, VamosProvider, type VamosLinkProps } from "@vamos-ui/react";
import { tr as kitTr } from "@vamos-ui/react/locale/tr";
import type { BlockRegistry } from "@vamos-ui/react/blocks/schema";
import { createAdminClient, type AdminClient, type SessionInfo } from "../../api/client";
import { PageEditor } from "../editor";
import { AdminContextProvider, useAdmin, hasPermission, makeErrorText, makeFormatter, type AdminContextValue } from "./context";
import type { AdminScreenProps, AdminUiExtension } from "./extension";
import { CrashScreen, ForbiddenScreen, NotFoundScreen, ScreenBoundary } from "./feedback";
import { AdminLayout } from "./layout";
import { clientMediaAdapter } from "./media-adapter";
import { ADMIN_LOCALES, shellMessagesFor } from "./messages";
import { adminHref, createLocationStore, normalizeBase, pickText, PUBLIC_ROUTES, relativePath, resolveRoute, type CoreRouteName, type ResolvedRoute } from "./router";
import { ForgotScreen, InviteScreen, LoginScreen, ResetScreen, SetupScreen } from "./screens/auth";
import { CORE_SCREENS } from "./screens";

export interface AdminAppProps {
  /** Where the admin UI is mounted. Default `/admin`. */
  basePath?: string;
  /** Where `createAdminApi` is mounted. Default `/admin/api`. */
  apiBase?: string;
  /** The registry the public site renders with (components included); the page editor uses it. */
  registry: BlockRegistry;
  /** Framework bindings for the editor canvas (`{ Image, Link }`). */
  components?: Record<string, React.ComponentType<any>>;
  /** Screens added by other packages (`commerceAdminUi()`). */
  extensions?: AdminUiExtension[];
  /** UI language. Default: the signed-in user's language, else the browser's, else `en`. */
  locale?: string;
  /** A ready client (tests, a separate admin host). Default: `createAdminClient(apiBase)`. */
  client?: AdminClient;
  /** The requested path when rendered on the server (`/admin/pages`), so hydration matches. */
  initialPath?: string;
  /** Public site address for "View site". Default: the site settings' `url`, else `/`. */
  siteUrl?: string;
  /** Unexpected render errors in screens and extensions. */
  onError?: (error: unknown) => void;
}

type SessionState = { status: "loading" } | { status: "error"; error: unknown } | { status: "ready"; session: SessionInfo };

const noSubscription = () => () => {};

/** Before anyone is signed in (setup, login): the visitor's browser language, if the admin speaks it. */
function adminLocaleOfBrowser(): string {
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = tag?.split("-")[0]?.toLowerCase();
    const known = ADMIN_LOCALES.find((l) => l.code === code);
    if (known) return known.code;
  }
  return "en";
}

export function AdminApp({ basePath: baseProp = "/admin", apiBase = "/admin/api", registry, components, extensions = [], locale: localeProp, client: clientProp, initialPath, siteUrl, onError }: AdminAppProps) {
  const basePath = normalizeBase(baseProp);
  const client = React.useMemo(() => clientProp ?? createAdminClient(apiBase), [clientProp, apiBase]);
  const store = React.useMemo(() => createLocationStore(initialPath ?? basePath), [initialPath, basePath]);
  const serverSnap = React.useMemo(() => store.get(), [store]);
  const loc = React.useSyncExternalStore(store.subscribe, store.get, () => serverSnap);
  const navigate = React.useCallback<AdminScreenProps["navigate"]>((href, opts) => store.navigate(href, opts), [store]);

  const [state, setState] = React.useState<SessionState>({ status: "loading" });
  const [localeOverride, setLocaleOverride] = React.useState<string | null>(null);

  const refreshSession = React.useCallback(async () => {
    const s = await client.session();
    setState({ status: "ready", session: s });
    return s;
  }, [client]);
  const boot = React.useCallback(() => {
    setState({ status: "loading" });
    refreshSession().catch((error) => setState({ status: "error", error }));
  }, [refreshSession]);
  React.useEffect(boot, [boot]);

  const session = state.status === "ready" ? state.session : null;
  const browserLocale = React.useSyncExternalStore(noSubscription, adminLocaleOfBrowser, () => "en");
  const locale = localeOverride ?? localeProp ?? session?.user?.locale ?? browserLocale;
  const m = shellMessagesFor(locale);
  const kitMessages = locale.split("-")[0] === "tr" ? kitTr : undefined;

  const can = React.useCallback((p: string) => !!session && hasPermission(session, p), [session]);
  const href = React.useCallback((rel = "") => adminHref(basePath, rel), [basePath]);
  const query = React.useMemo(() => new URLSearchParams(loc.search), [loc.search]);
  const rel = relativePath(loc.pathname, basePath) ?? "";
  const route = React.useMemo(() => resolveRoute(rel, extensions), [rel, extensions]);

  const Link = React.useMemo(() => makeLink(basePath, navigate), [basePath, navigate]);
  const mediaOn = !!session?.features.media && !!session.user && hasPermission(session, "media.read");
  const mediaWritable = !!session && hasPermission(session, "media.write");
  const media = React.useMemo(
    () => (mediaOn ? clientMediaAdapter(client, { apiBase, locale, writable: mediaWritable, pageHref: (id) => adminHref(basePath, `pages/${encodeURIComponent(id)}/edit`), ...(clientProp ? { fetchUploads: true } : {}) }) : undefined),
    [mediaOn, mediaWritable, client, apiBase, locale, basePath, clientProp],
  );

  const ctx: AdminContextValue | null = session
    ? {
        client,
        session,
        refreshSession,
        locale,
        setLocale: setLocaleOverride,
        m,
        f: makeFormatter(locale),
        basePath,
        href,
        navigate,
        query,
        can,
        registry,
        ...(components ? { components } : {}),
        extensions,
        ...(media ? { media } : {}),
        errorText: makeErrorText(locale, m.common.unknownError),
      }
    : null;

  let body: React.ReactNode;
  if (state.status === "loading") body = <Splash label={m.shell.loadingSession} />;
  else if (state.status === "error") body = <BootError title={m.shell.sessionError} retry={m.common.retry} onRetry={boot} />;
  else body = <Routed route={route} rel={rel} onError={onError} siteUrl={siteUrl} />;

  return (
    <VamosProvider Link={Link} navigate={navigate} currentPath={loc.pathname} can={can} locale={locale} messages={kitMessages} media={media}>
      {ctx ? <AdminContextProvider value={ctx}>{body}</AdminContextProvider> : <Globals>{body}</Globals>}
    </VamosProvider>
  );
}

/** Toasts, tooltips and confirm dialogs for screens outside the shell (AppShell mounts its own). */
function Globals({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider>
      <ConfirmProvider>
        {children}
        <Toaster />
      </ConfirmProvider>
    </TooltipProvider>
  );
}

function Splash({ label }: { label: string }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-scene" role="status" aria-live="polite">
      <div className="flex items-center gap-3 text-[13.5px] text-fg-muted">
        <Spinner size="sm" />
        {label}
      </div>
    </div>
  );
}

function BootError({ title, retry, onRetry }: { title: string; retry: string; onRetry: () => void }) {
  return (
    <div className="grid min-h-dvh place-items-center bg-scene p-6">
      <EmptyState kind="error" size="lg" as="h2" title={title} actions={<Button onClick={onRetry}>{retry}</Button>} />
    </div>
  );
}

/** Core routes and who may open them (mirrors the API's nav permissions). */
const ROUTE_PERMISSION: Partial<Record<CoreRouteName, string>> = {
  pages: "pages.read",
  editor: "pages.read",
  library: "pages.read",
  menus: "menus.write",
  media: "media.read",
  redirects: "redirects.write",
  users: "users.read",
  settings: "site.read",
  activity: "audit.read",
};

function Routed({ route, rel, onError, siteUrl }: { route: ResolvedRoute; rel: string; onError?: (e: unknown) => void; siteUrl?: string }) {
  const admin = useAdmin();
  const { session, refreshSession, navigate, href, can, m, locale } = admin;
  const signedIn = async () => {
    await refreshSession();
  };

  // First run: only the setup screen exists.
  if (session.setupRequired) {
    return (
      <Globals>
        <SetupScreen
          onDone={async () => {
            await refreshSession();
            navigate(href(""), { replace: true });
          }}
        />
      </Globals>
    );
  }

  const publicName = route.kind === "core" && (PUBLIC_ROUTES as readonly string[]).includes(route.name) ? route.name : null;

  if (!session.user) {
    let screen: React.ReactNode;
    if (publicName === "forgot") screen = <ForgotScreen />;
    else if (publicName === "reset") screen = <ResetScreen />;
    else if (publicName === "invite")
      screen = (
        <InviteScreen
          onDone={async () => {
            await refreshSession();
            navigate(href(""), { replace: true });
          }}
        />
      );
    else
      screen = (
        <LoginScreen
          onDone={async () => {
            await signedIn();
            // Stay on the requested screen; leave the auth screens for the dashboard.
            if (publicName) navigate(href(""), { replace: true });
          }}
        />
      );
    return <Globals>{screen}</Globals>;
  }

  if (publicName) return <Redirect to={href("")} />;

  const title = routeTitle(route, m, locale);
  if (route.kind === "core" && route.name === "editor") {
    const allowed = can(ROUTE_PERMISSION.editor!);
    return (
      <Globals>
        <DocumentTitle title={title} />
        <div data-slot="admin-editor" className="h-dvh w-full overflow-hidden bg-scene">
          {allowed ? (
            <ScreenBoundary resetKey={rel} onError={onError} fallback={(reset) => <CrashScreen onRetry={reset} />}>
              <PageEditor
                pageId={route.params.id!}
                client={admin.client}
                session={session}
                registry={admin.registry}
                locale={locale}
                onExit={() => navigate(href("pages"))}
                {...(admin.components ? { components: admin.components } : {})}
              />
            </ScreenBoundary>
          ) : (
            <ForbiddenScreen />
          )}
        </div>
      </Globals>
    );
  }

  let content: React.ReactNode;
  if (route.kind === "not-found") content = <NotFoundScreen />;
  else if (route.kind === "extension") {
    const { screen, params } = route;
    if (screen.permission && !can(screen.permission)) content = <ForbiddenScreen />;
    else {
      const Comp = screen.component;
      content = <Comp params={params} query={admin.query} client={admin.client} session={session} locale={locale} navigate={navigate} basePath={admin.basePath} />;
    }
  } else {
    const need = ROUTE_PERMISSION[route.name];
    const Comp = CORE_SCREENS[route.name];
    content = need && !can(need) ? <ForbiddenScreen /> : Comp ? <Comp /> : <NotFoundScreen />;
  }

  return (
    <AdminLayout siteUrl={siteUrl}>
      <DocumentTitle title={title} />
      <ScreenBoundary resetKey={rel} onError={onError} fallback={(reset) => <CrashScreen onRetry={reset} />}>
        {content}
      </ScreenBoundary>
    </AdminLayout>
  );
}

function routeTitle(route: ResolvedRoute, m: ReturnType<typeof shellMessagesFor>, locale: string): string {
  if (route.kind === "not-found") return m.shell.notFoundTitle;
  if (route.kind === "extension") return pickText(route.screen.title, locale);
  switch (route.name) {
    case "dashboard":
      return m.shell.admin;
    case "editor":
      return m.pages.title;
    case "pages":
    case "library":
    case "menus":
    case "media":
    case "redirects":
    case "users":
    case "settings":
    case "activity":
    case "account":
      return m[route.name].title;
    default:
      return m.shell.admin;
  }
}

function DocumentTitle({ title }: { title: string }) {
  React.useEffect(() => {
    if (typeof document !== "undefined") document.title = title;
  }, [title]);
  return null;
}

function Redirect({ to }: { to: string }) {
  const { navigate } = useAdmin();
  React.useEffect(() => navigate(to, { replace: true }), [navigate, to]);
  return null;
}

/** Router link for the kit: same-admin hrefs navigate client-side, everything else is a plain link. */
function makeLink(basePath: string, navigate: AdminScreenProps["navigate"]) {
  const AdminLink = React.forwardRef<HTMLAnchorElement, VamosLinkProps>(function AdminLink({ href, replace, prefetch: _p, onClick, target, ...props }, ref) {
    return (
      <a
        ref={ref}
        href={href}
        target={target}
        {...props}
        onClick={(e) => {
          onClick?.(e);
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (target && target !== "_self")) return;
          const internal = href.startsWith("/") && !href.startsWith("//") && relativePath(href, basePath) !== null;
          if (!internal) return;
          e.preventDefault();
          navigate(href, replace ? { replace } : undefined);
        }}
      />
    );
  });
  return AdminLink;
}

"use client";
// <PageEditor>: loads the page and site, wires the editor store, the save controller and the
// admin client, and lays out top bar · left panel · canvas · inspector.

import * as React from "react";
import type { BlockNode } from "@vamos-ui/react/blocks/schema";
import { MediaPickerProvider } from "@vamos-ui/react/media";
import { Button, EmptyState, EmptyStateDescription, EmptyStateTitle, Spinner, toast, TooltipProvider } from "@vamos-ui/react";
import type { PageEditorProps } from "./index";
import type { LibraryItem, SiteSettings } from "../../model/schemas";
import type { StoredPage } from "../../repo/pages";
import { AdminApiError } from "../../api/client";
import { cloneWithFreshIds, findNode } from "../../doc/ops";
import { EditorProvider, type DragState, type EditorActions, type EditorContextValue } from "./context";
import { editorText } from "./i18n";
import { createEditorStore, type EditorStore } from "./state/store";
import { createSaveController, type SaveController } from "./state/save";
import { collectIssues, issuesFromApi, type EditorIssue } from "./state/issues";
import { mediaAdapter } from "./state/media";
import { newNodeFor } from "./state/blocks";
import { parseBlocks, readClipboard, writeClipboard } from "./state/clipboard";
import { previewHref } from "./state/page-meta";
import { TopBar } from "./top-bar";
import { LeftPanel } from "./left-panel";
import { Canvas } from "./canvas";
import { Inspector } from "./inspector";
import { useEditorKeys } from "./keys";
import { ConflictDialog, IssuesSheet, LeaveDialog, RenameDialog, RevisionsSheet, SaveSectionDialog, ScheduleDialog } from "./dialogs";
import { useEditorState, useEditor } from "./context";

type Site = SiteSettings & { version: number };

/** Permission check against the session (`*` grants everything). */
export function hasPermission(session: PageEditorProps["session"], p: string): boolean {
  const list = session.permissions as readonly string[];
  return list.includes("*") || list.includes(p);
}

const errMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
const errCode = (e: unknown) => (e instanceof AdminApiError ? e.code : e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : "");

export function PageEditor(props: PageEditorProps) {
  const t = React.useMemo(() => editorText(props.locale), [props.locale]);
  const [loaded, setLoaded] = React.useState<{ page: StoredPage; site: Site | null } | null>(null);
  const [failed, setFailed] = React.useState<string | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    setFailed(null);
    setLoaded(null);
    Promise.all([props.client.pages.get(props.pageId), props.client.site.get().catch(() => null)]).then(
      ([page, site]) => live && setLoaded({ page, site }),
      (e) => live && setFailed(errMessage(e)),
    );
    return () => {
      live = false;
    };
  }, [props.client, props.pageId, attempt]);

  if (failed)
    return (
      <div className="vbe-state" role="alert">
        <EmptyState kind="error" size="md">
          <EmptyStateTitle>{t("loadFailed")}</EmptyStateTitle>
          <EmptyStateDescription>{failed}</EmptyStateDescription>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={props.onExit}>
              {t("back")}
            </Button>
            <Button variant="primary" onClick={() => setAttempt((n) => n + 1)}>
              {t("retry")}
            </Button>
          </div>
        </EmptyState>
      </div>
    );
  if (!loaded)
    return (
      <div className="vbe-state" aria-busy>
        <Spinner label={t("loading")} />
      </div>
    );
  return <LoadedEditor key={loaded.page.id} {...props} initialPage={loaded.page} site={loaded.site} />;
}

function LoadedEditor({ client, session, registry, locale: uiLocale, onExit, components, initialPage, site }: PageEditorProps & { initialPage: StoredPage; site: Site | null }) {
  const t = React.useMemo(() => editorText(uiLocale), [uiLocale]);
  const [page, setPage] = React.useState(initialPage);
  const pageRef = React.useRef(page);
  pageRef.current = page;
  const locales = React.useMemo(() => {
    const fromSite = site?.locales ?? [];
    const fromPage = Object.keys(initialPage.slugs);
    return fromSite.length ? [...fromSite, ...fromPage.filter((l) => !fromSite.includes(l))] : fromPage.length ? fromPage : [uiLocale];
  }, [site, initialPage.slugs, uiLocale]);
  const defaultLocale = site?.defaultLocale ?? locales[0]!;
  const can = React.useMemo(
    () => ({ write: hasPermission(session, "pages.write"), publish: hasPermission(session, "pages.publish"), library: hasPermission(session, "library.write"), media: hasPermission(session, "media.write") }),
    [session],
  );

  const [store] = React.useState<EditorStore>(() => createEditorStore({ doc: initialPage.draft, registry, contentLocale: defaultLocale }));
  const [save] = React.useState<SaveController>(() => {
    const c = createSaveController({
      version: initialPage.version,
      delayMs: can.write ? 2500 : 0,
      saveDraft: async (doc, o) => {
        const p = await client.pages.saveDraft(initialPage.id, doc, o);
        setPage(p);
        return { version: p.version, updatedAt: p.updatedAt };
      },
      onSaved: (doc) => store.markSaved(doc),
    });
    c.init(initialPage.draft, initialPage.version);
    return c;
  });
  React.useEffect(() => {
    let last = store.getState().doc;
    const off = store.subscribe(() => {
      const d = store.getState().doc;
      if (d !== last) {
        last = d;
        if (can.write) save.change(d);
      }
    });
    return () => {
      off();
      save.dispose();
    };
  }, [store, save, can.write]);

  const drag = React.useRef<DragState | null>(null);
  const media = React.useMemo(() => mediaAdapter(client, uiLocale), [client, uiLocale]);
  const [publishIssues, setPublishIssues] = React.useState<EditorIssue[]>([]);
  const [live, setLive] = React.useState("");
  const announce = React.useCallback((m: string) => setLive((prev) => (prev === m ? `${m} ` : m)), []);

  // Library cache for linked sections.
  const libCache = React.useRef(new Map<string, LibraryItem | null>());
  const libPending = React.useRef(new Set<string>());
  const [libVersion, setLibVersion] = React.useState(0);
  const library = React.useMemo(
    () => ({
      get: (id: string) => libCache.current.get(id),
      load: (id: string) => {
        if (libCache.current.has(id) || libPending.current.has(id)) return;
        libPending.current.add(id);
        client.library.get(id).then(
          (item) => {
            libCache.current.set(id, item);
            setLibVersion((n) => n + 1);
          },
          () => {
            libCache.current.set(id, null);
            setLibVersion((n) => n + 1);
          },
        );
      },
      version: libVersion,
    }),
    [client, libVersion],
  );

  // Layers
  const [issuesOpen, setIssuesOpen] = React.useState(false);
  const [revisionsOpen, setRevisionsOpen] = React.useState(false);
  const [scheduleOpen, setScheduleOpen] = React.useState(false);
  const [renameId, setRenameId] = React.useState<string | null>(null);
  const [saveSectionId, setSaveSectionId] = React.useState<string | null>(null);
  const [leaving, setLeaving] = React.useState(false);
  const saveState = React.useSyncExternalStore(save.subscribe, save.getState, save.getState);

  // Browser-level guard.
  React.useEffect(() => {
    const onBefore = (e: BeforeUnloadEvent) => {
      if (save.hasUnsaved || save.getState().status === "saving") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", onBefore);
    return () => window.removeEventListener("beforeunload", onBefore);
  }, [save]);

  const fail = React.useCallback(
    (e: unknown) => {
      if (errCode(e) === "conflict") return; // the conflict dialog takes over
      const issues = e instanceof AdminApiError ? e.issues : undefined;
      if (issues?.length) {
        setPublishIssues(issuesFromApi(store.getState().doc, issues));
        setIssuesOpen(true);
      }
      toast.danger(errMessage(e));
    },
    [store],
  );

  const actions: EditorActions = React.useMemo(() => {
    const flush = async () => {
      const ok = await save.flush();
      if (!ok && save.getState().status !== "conflict") toast.danger(save.getState().error?.message ?? t("saveFailed"));
      return ok;
    };
    const versioned = async (task: (version: number) => Promise<StoredPage>) => {
      const p = await save.run(task);
      setPage(p);
      return p;
    };
    return {
      async save() {
        if (!can.write) return false;
        const ok = await save.save();
        if (!ok && save.getState().status === "error") toast.danger(save.getState().error?.message ?? t("saveFailed"));
        return ok;
      },
      async publish() {
        if (!can.publish) return;
        const blocking = collectIssues(store.getState().doc, registry, locales).filter((i) => i.source === "publish" && i.severity === "error");
        if (blocking.length) {
          setIssuesOpen(true);
          toast.danger(t("publishBlocked", { count: blocking.length }));
          return;
        }
        if (!(await flush())) return;
        try {
          const wasLive = pageRef.current.status === "published";
          await versioned((v) => client.pages.publish(pageRef.current.id, v));
          setPublishIssues([]);
          toast.success(wasLive ? t("updatedToast") : t("publishedToast"));
        } catch (e) {
          fail(e);
        }
      },
      async schedule(iso) {
        if (!(await flush())) return;
        try {
          await versioned(() => client.pages.schedule(pageRef.current.id, iso));
          toast.success(t("scheduledToast", { time: new Intl.DateTimeFormat(uiLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)) }));
        } catch (e) {
          fail(e);
          throw e;
        }
      },
      async cancelSchedule() {
        try {
          await versioned(() => client.pages.cancelSchedule(pageRef.current.id));
          toast.success(t("scheduleCancelledToast"));
        } catch (e) {
          fail(e);
        }
      },
      async unpublish() {
        try {
          await versioned(() => client.pages.unpublish(pageRef.current.id));
          toast.success(t("unpublishedToast"));
        } catch (e) {
          fail(e);
        }
      },
      async openPreview() {
        const win = window.open("about:blank", "_blank");
        try {
          await flush();
          const { token } = await client.pages.previewToken(pageRef.current.id);
          const loc = store.getState().contentLocale;
          const slug = pageRef.current.slugs[loc] ?? pageRef.current.slugs[defaultLocale] ?? Object.values(pageRef.current.slugs)[0] ?? "";
          const href = previewHref(slug, pageRef.current.slugs[loc] !== undefined ? loc : defaultLocale, site, token);
          if (win) win.location.href = href;
          else window.open(href, "_blank", "noopener");
        } catch (e) {
          win?.close();
          fail(e);
        }
      },
      insertType(type) {
        if (!can.write) return;
        const s = store.getState();
        const node = newNodeFor(registry, type, { locale: s.contentLocale, text: { heading: t("sampleHeading"), paragraph: t("sampleParagraph"), listItem: t("sampleListItem"), quote: t("sampleQuote") } });
        const r = store.insert(node);
        if (r.ok) announce(t("inserted", { name: registry.get(type)?.title ?? type }));
        else if (r.error) toast.danger(r.error.message);
      },
      async copy(cut) {
        const s = store.getState();
        const node = s.selectedId ? findNode(s.doc, s.selectedId)?.node : undefined;
        if (!node) return;
        await writeClipboard([node], { clipboard: navigator.clipboard, storage: safeStorage() });
        if (cut && can.write) store.remove(node.id);
        announce(t("copied", { count: 1 }));
      },
      async paste(text) {
        if (!can.write) return;
        const raw = text ?? (await readClipboard({ clipboard: navigator.clipboard, storage: safeStorage() }));
        const nodes = parseBlocks(raw, store.getState().doc);
        if (!nodes?.length) return void toast(t("pasteEmpty"));
        const r = store.insert(nodes);
        if (r.ok) announce(t("pasted", { count: nodes.length }));
        else if (r.error) toast.danger(r.error.message);
      },
      exit() {
        if (save.hasUnsaved || save.getState().status === "saving" || save.getState().status === "error") setLeaving(true);
        else onExit();
      },
      openRevisions: () => setRevisionsOpen(true),
      openIssues: () => setIssuesOpen(true),
      openSaveSection: (id) => setSaveSectionId(id),
      openRename: (id) => setRenameId(id),
      async insertLibrary(item, mode) {
        if (!can.write) return;
        try {
          if (item.kind === "template") {
            const copies = item.blocks.map((b) => cloneWithFreshIds(b));
            const r = store.insert(copies);
            if (!r.ok && r.error) toast.danger(r.error.message);
            return;
          }
          const { nodes } = await client.library.instantiate(item.id, mode);
          if (mode === "linked") {
            libCache.current.set(item.id, item);
            setLibVersion((n) => n + 1);
          }
          const r = store.insert(nodes);
          if (!r.ok && r.error) toast.danger(r.error.message);
          else announce(t("inserted", { name: item.name }));
        } catch (e) {
          fail(e);
        }
      },
      async unlinkSection(id) {
        const loc = findNode(store.getState().doc, id);
        const ref = loc?.node.props?.ref;
        if (!loc || typeof ref !== "string") return;
        try {
          const item = libCache.current.get(ref) ?? (await client.library.get(ref));
          if (!item) return;
          const copies: BlockNode[] = item.blocks.map((b) => cloneWithFreshIds(b));
          const r = store.insert(copies, { container: loc.container, index: loc.index + 1 });
          if (r.ok) store.remove(id);
          if (copies[0]) store.select(copies[0].id);
        } catch (e) {
          fail(e);
        }
      },
      async updatePageMeta(patch) {
        try {
          await versioned((v) => client.pages.updateMeta(pageRef.current.id, patch, v));
          toast.success(t("pageMetaSaved"));
          return true;
        } catch (e) {
          fail(e);
          return false;
        }
      },
    };
  }, [save, store, client, registry, can, t, uiLocale, locales, defaultLocale, site, fail, announce, onExit]);

  const doc = React.useSyncExternalStore(store.subscribe, () => store.getState().doc, () => store.getState().doc);
  const issues = React.useMemo(() => {
    const local = collectIssues(doc, registry, locales);
    const seen = new Set(local.map((i) => `${i.nodeId}|${i.message}`));
    return [...local, ...publishIssues.filter((i) => !seen.has(`${i.nodeId}|${i.message}`) && (!i.nodeId || findNode(doc, i.nodeId)))];
  }, [doc, registry, locales, publishIssues]);
  const errorCount = issues.filter((i) => i.severity === "error").length;

  const ctx: EditorContextValue = {
    store,
    save,
    client,
    session,
    registry,
    components,
    t,
    uiLocale,
    site,
    page,
    locales,
    defaultLocale,
    can,
    media,
    drag,
    actions,
    publishIssues,
    library,
    announce,
  };

  const reloadFromServer = async () => {
    try {
      const fresh = await client.pages.get(page.id);
      setPage(fresh);
      store.reset(fresh.draft);
      save.reloaded(fresh.draft, fresh.version);
      toast(t("conflictReloaded"));
    } catch (e) {
      toast.danger(errMessage(e));
    }
  };
  const overwrite = async () => {
    try {
      const fresh = await client.pages.get(page.id);
      setPage(fresh);
      const ok = await save.overwrite(fresh.version);
      if (!ok) toast.danger(save.getState().error?.message ?? t("saveFailed"));
    } catch (e) {
      toast.danger(errMessage(e));
    }
  };

  return (
    <EditorProvider value={ctx}>
      <TooltipProvider>
        <MediaPickerProvider adapter={media}>
          <EditorShell issueCount={issues.length} errorCount={errorCount} onSchedule={() => setScheduleOpen(true)} />
          <IssuesSheet open={issuesOpen} onOpenChange={setIssuesOpen} issues={issues} />
          <RevisionsSheet
            open={revisionsOpen}
            onOpenChange={setRevisionsOpen}
            onRestore={async (rev) => {
              try {
                await save.flush();
                const p = await save.run(() => client.pages.restore(page.id, rev.id));
                setPage(p);
                store.reset(p.draft);
                save.reloaded(p.draft, p.version);
                toast.success(t("revisionRestored"));
              } catch (e) {
                fail(e);
              }
            }}
          />
          <ScheduleDialog open={scheduleOpen} onOpenChange={setScheduleOpen} />
          <RenameDialog id={renameId} onClose={() => setRenameId(null)} />
          <SaveSectionDialog id={saveSectionId} onClose={() => setSaveSectionId(null)} />
          <LeaveDialog
            open={leaving}
            onCancel={() => setLeaving(false)}
            onDiscard={() => {
              setLeaving(false);
              save.dispose();
              onExit();
            }}
            onSave={async () => {
              const ok = await save.flush();
              if (ok) {
                setLeaving(false);
                onExit();
              } else toast.danger(save.getState().error?.message ?? t("saveFailed"));
            }}
          />
          <ConflictDialog open={saveState.status === "conflict"} onReload={reloadFromServer} onOverwrite={overwrite} />
          <div className="sr-only" role="status" aria-live="polite">
            {live}
          </div>
        </MediaPickerProvider>
      </TooltipProvider>
    </EditorProvider>
  );
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function EditorShell({ issueCount, errorCount, onSchedule }: { issueCount: number; errorCount: number; onSchedule: () => void }) {
  const { t } = useEditor();
  const [root, setRoot] = React.useState<HTMLDivElement | null>(null);
  const error = useEditorState((s) => s.error);
  const { store } = useEditor();
  useEditorKeys(root);
  // Surface rejected commands (placement rules, anchors) once.
  React.useEffect(() => {
    if (!error) return;
    if (error.code !== "invalid_value") toast.danger(error.message);
    const h = setTimeout(() => store.clearError(), 4000);
    return () => clearTimeout(h);
  }, [error, store]);
  return (
    <div ref={setRoot} className="vbe" data-vbe-keys="" tabIndex={-1} aria-label={t("editor")}>
      <TopBar issueCount={issueCount} errorCount={errorCount} onSchedule={onSchedule} />
      <div className="vbe-body">
        <LeftPanel />
        <main className="vbe-main" aria-label={t("canvas")}>
          <Canvas />
        </main>
        <Inspector />
      </div>
    </div>
  );
}

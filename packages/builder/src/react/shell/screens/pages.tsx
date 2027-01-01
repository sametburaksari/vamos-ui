"use client";
// Pages: list with search and status filter, create (blank / template), title & address, duplicate,
// delete; "Open editor" goes to `pages/:id/edit` where the shell mounts the page editor.

import * as React from "react";
import { Alert, Badge, Button, Checkbox, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, EmptyState, Field, Input, NativeSelect, RadioGroup, toast, useConfirm, type MenuEntry } from "@vamos-ui/react";
import { DataTable, type DataTableColumn } from "@vamos-ui/react/data-table";
import type { PageStatus } from "../../../model/schemas";
import type { PageSummary } from "../../../repo/pages";
import { AdminApiError } from "../../../api/client";
import { fieldIssues, useAdmin } from "../context";
import { ListSkeleton, Screen, ScreenError, ScreenHeader, useAsync } from "../feedback";
import { slugPath, uniqueSlug, useSite } from "../hooks";
import { IconPlus } from "../icons";
import { pickText } from "../router";

const STATUS_TONE: Record<PageStatus, "neutral" | "success" | "info"> = { draft: "neutral", published: "success", scheduled: "info" };

export function PageStatusBadge({ page }: { page: Pick<PageSummary, "status" | "dirty" | "template"> }) {
  const { m } = useAdmin();
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <Badge tone={STATUS_TONE[page.status]} dot>
        {m.pages.status[page.status]}
      </Badge>
      {page.status !== "draft" && page.dirty ? <Badge tone="warning">{m.pages.changed}</Badge> : null}
      {page.template ? <Badge>{m.pages.template}</Badge> : null}
    </span>
  );
}

export function pagePath(page: Pick<PageSummary, "slugs">, locale: string): string {
  const slug = page.slugs[locale] ?? Object.values(page.slugs)[0] ?? "";
  return `/${slug}`;
}

export function PagesScreen() {
  const { client, m, f, can, href, navigate, query, errorText } = useAdmin();
  const confirm = useConfirm();
  const { defaultLocale } = useSite();
  const list = useAsync(() => client.pages.list(), [client]);
  const [status, setStatus] = React.useState<PageStatus | "">("");
  const [creating, setCreating] = React.useState(query.get("new") === "1");
  const [editing, setEditing] = React.useState<PageSummary | null>(null);

  React.useEffect(() => {
    if (query.get("new") === "1") setCreating(true);
  }, [query]);

  const closeCreate = (open: boolean) => {
    setCreating(open);
    if (!open && query.get("new")) navigate(href("pages"), { replace: true });
  };

  const pages = list.data ?? [];
  const rows = status ? pages.filter((p) => p.status === status) : pages;
  const titleOf = (p: PageSummary) => pickText(p.title, defaultLocale);
  const editorHref = (p: PageSummary) => href(`pages/${encodeURIComponent(p.id)}/edit`);

  const duplicate = async (p: PageSummary) => {
    try {
      const taken = new Set(pages.map((x) => x.slugs[defaultLocale] ?? ""));
      const slugs: Record<string, string> = {};
      for (const [loc, slug] of Object.entries(p.slugs)) {
        const takenHere = new Set(pages.map((x) => x.slugs[loc] ?? ""));
        slugs[loc] = uniqueSlug(slug, loc === defaultLocale ? taken : takenHere, m.pages.copySuffix);
      }
      const title = typeof p.title === "string" ? `${p.title} (${m.pages.copySuffix})` : Object.fromEntries(Object.entries(p.title).map(([k, v]) => [k, `${v} (${m.pages.copySuffix})`]));
      await client.pages.create({ title, slugs, fromPageId: p.id, template: p.template, parentId: p.parentId });
      toast.success(m.pages.duplicated);
      await list.reload();
    } catch (e) {
      toast.danger(errorText(e));
    }
  };

  const remove = (p: PageSummary) =>
    confirm({
      title: f(m.pages.deleteTitle, { title: titleOf(p) }),
      description: m.pages.deleteText,
      tone: "danger",
      confirmLabel: m.common.delete,
      cancelLabel: m.common.cancel,
      onConfirm: async () => {
        await client.pages.remove(p.id);
        list.setData((d) => d?.filter((x) => x.id !== p.id));
        toast.success(m.common.deleted);
      },
    });

  const columns: DataTableColumn<PageSummary>[] = [
    {
      id: "title",
      header: m.pages.colTitle,
      accessor: (p) => titleOf(p),
      mobile: "title",
      cell: ({ row }) => (
        <span className="grid min-w-0">
          <span className="truncate font-medium text-fg">{titleOf(row)}</span>
        </span>
      ),
    },
    { id: "path", header: m.pages.colPath, accessor: (p) => pagePath(p, defaultLocale), mobile: "subtitle", cell: ({ row }) => <span className="font-mono text-[12.5px] text-fg-muted">{pagePath(row, defaultLocale)}</span> },
    { id: "status", header: m.pages.colStatus, accessor: "status", sortable: true, searchable: false, filter: false, mobile: "badge", cell: ({ row }) => <PageStatusBadge page={row} /> },
    { id: "updatedAt", header: m.pages.colUpdated, accessor: "updatedAt", type: "datetime", filter: false, mobile: "meta" },
  ];

  const rowActions = (p: PageSummary): MenuEntry[] => [
    { id: "open", label: m.pages.open, href: editorHref(p) },
    ...(can("pages.write")
      ? [
          { id: "meta", label: m.pages.rename, onSelect: () => setEditing(p) },
          { id: "duplicate", label: m.pages.duplicate, onSelect: () => void duplicate(p) },
        ]
      : []),
    ...(can("pages.delete") ? [{ type: "separator" as const }, { id: "delete", label: m.common.delete, tone: "danger" as const, onSelect: () => void remove(p) }] : []),
  ];

  return (
    <Screen wide>
      <ScreenHeader
        title={m.pages.title}
        description={m.pages.description}
        actions={
          can("pages.write") ? (
            <Button variant="primary" onClick={() => setCreating(true)}>
              <IconPlus />
              {m.pages.newPage}
            </Button>
          ) : undefined
        }
      />
      {list.error && !list.data ? (
        <ScreenError error={list.error} onRetry={() => void list.reload()} />
      ) : list.loading && !list.data ? (
        <ListSkeleton />
      ) : (
        <DataTable
          caption={m.pages.caption}
          data={rows}
          columns={columns}
          getRowId={(p) => p.id}
          rowHref={editorHref}
          rowActions={rowActions}
          getRowLabel={titleOf}
          defaultState={{ sort: [{ id: "updatedAt", desc: true }] }}
          pagination={rows.length > 50 ? "pages" : "none"}
          toolbar={
            <NativeSelect
              size="sm"
              aria-label={m.pages.filterLabel}
              value={status}
              onChange={(e) => setStatus(e.target.value as PageStatus | "")}
              items={[
                { value: "", label: m.pages.allStatuses },
                { value: "published", label: m.pages.status.published },
                { value: "draft", label: m.pages.status.draft },
                { value: "scheduled", label: m.pages.status.scheduled },
              ]}
            />
          }
          empty={
            status ? (
              <EmptyState kind="no-results" size="sm" title={m.pages.noResults} />
            ) : (
              <EmptyState
                size="sm"
                title={m.pages.emptyTitle}
                description={m.pages.emptyText}
                actions={can("pages.write") ? <Button variant="primary" onClick={() => setCreating(true)}>{m.pages.newPage}</Button> : undefined}
              />
            )
          }
          noResults={<EmptyState kind="no-results" size="sm" title={m.pages.noResults} />}
        />
      )}
      {creating ? <CreatePageDialog open onOpenChange={closeCreate} pages={pages} defaultLocale={defaultLocale} /> : null}
      {editing ? (
        <PageMetaDialog
          page={editing}
          defaultLocale={defaultLocale}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void list.reload();
          }}
        />
      ) : null}
    </Screen>
  );
}

function CreatePageDialog({ open, onOpenChange, pages, defaultLocale }: { open: boolean; onOpenChange: (open: boolean) => void; pages: PageSummary[]; defaultLocale: string }) {
  const { client, m, navigate, href, errorText, can } = useAdmin();
  const [title, setTitle] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [slugEdited, setSlugEdited] = React.useState(false);
  const [from, setFrom] = React.useState("blank");
  const [asTemplate, setAsTemplate] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<Record<string, string>>({});
  const library = React.useMemo(() => (can("pages.read") ? client.library.list({ kind: "template" }).catch(() => []) : Promise.resolve([])), [client, can]);
  const [libraryTemplates, setLibraryTemplates] = React.useState<{ id: string; name: string; description?: string }[]>([]);
  React.useEffect(() => {
    let live = true;
    void library.then((items) => live && setLibraryTemplates(items));
    return () => {
      live = false;
    };
  }, [library]);

  const effectiveSlug = slugEdited ? slug : slugPath(title, defaultLocale);
  const taken = pages.some((p) => (p.slugs[defaultLocale] ?? null) === effectiveSlug);
  const templates = pages.filter((p) => p.template);
  const options = [
    { value: "blank", label: m.pages.blank, description: m.pages.blankText },
    ...templates.map((p) => ({ value: `page:${p.id}`, label: pickText(p.title, defaultLocale), description: pagePath(p, defaultLocale) })),
    ...libraryTemplates.map((t) => ({ value: `lib:${t.id}`, label: t.name, ...(t.description ? { description: t.description } : {}) })),
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || taken) return;
    setBusy(true);
    setError(null);
    setIssues({});
    try {
      let doc: { version: 1; blocks: never[] } | undefined;
      let fromPageId: string | undefined;
      if (from.startsWith("page:")) fromPageId = from.slice(5);
      else if (from.startsWith("lib:")) doc = { version: 1, blocks: (await client.library.instantiate(from.slice(4), "copy")).nodes as never[] };
      const page = await client.pages.create({
        title: title.trim(),
        slugs: { [defaultLocale]: effectiveSlug },
        ...(asTemplate ? { template: true } : {}),
        ...(fromPageId ? { fromPageId } : {}),
        ...(doc ? { doc } : {}),
      });
      onOpenChange(false);
      navigate(href(`pages/${encodeURIComponent(page.id)}/edit`));
    } catch (err) {
      if (err instanceof AdminApiError && err.code === "slug_taken") setIssues({ slug: m.pages.slugTaken });
      else {
        setError(errorText(err));
        const fi = fieldIssues(err);
        setIssues({ ...(fi.title ? { title: fi.title } : {}), ...(Object.entries(fi).find(([k]) => k.startsWith("slugs")) ? { slug: Object.entries(fi).find(([k]) => k.startsWith("slugs"))![1] } : {}) });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form onSubmit={submit} noValidate>
          <DialogHeader title={m.pages.createTitle} description={m.pages.createText} />
          <DialogBody className="grid gap-4">
            {error ? (
              <Alert tone="danger" live="assertive">
                {error}
              </Alert>
            ) : null}
            <Field label={m.pages.pageTitle} required error={issues.title}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} data-autofocus required maxLength={200} />
            </Field>
            <Field label={m.pages.slug} hint={m.pages.slugHint} error={issues.slug ?? (taken ? m.pages.slugTaken : undefined)}>
              <Input
                value={effectiveSlug}
                onChange={(e) => {
                  setSlugEdited(true);
                  setSlug(e.target.value.toLowerCase());
                }}
                onBlur={() => slugEdited && setSlug(slugPath(slug, defaultLocale))}
                className="font-mono"
                spellCheck={false}
                autoCapitalize="off"
                leading="/"
              />
            </Field>
            {options.length > 1 ? (
              <Field label={m.pages.startFrom}>
                <RadioGroup value={from} onValueChange={setFrom} items={options} variant="card" />
              </Field>
            ) : null}
            <Checkbox checked={asTemplate} onCheckedChange={(v) => setAsTemplate(v === true)} label={m.pages.saveAsTemplate} description={m.pages.saveAsTemplateText} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              {m.common.cancel}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!title.trim() || taken}>
              {m.pages.createAndEdit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PageMetaDialog({ page, defaultLocale, onClose, onSaved }: { page: PageSummary; defaultLocale: string; onClose: () => void; onSaved: () => void }) {
  const { client, m, errorText } = useAdmin();
  const locales = Object.keys(page.slugs).length ? Object.keys(page.slugs) : [defaultLocale];
  const [title, setTitle] = React.useState(pickText(page.title, defaultLocale));
  const [slugs, setSlugs] = React.useState<Record<string, string>>({ ...page.slugs });
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const nextTitle = typeof page.title === "string" ? title.trim() : { ...page.title, [defaultLocale]: title.trim() };
      const clean = Object.fromEntries(Object.entries(slugs).map(([k, v]) => [k, slugPath(v, k)]));
      await client.pages.updateMeta(page.id, { title: nextTitle, slugs: clean }, page.version);
      toast.success(m.common.saved);
      onSaved();
    } catch (err) {
      setError(err instanceof AdminApiError && err.code === "slug_taken" ? m.pages.slugTaken : errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form onSubmit={submit} noValidate>
          <DialogHeader title={m.pages.metaTitle} />
          <DialogBody className="grid gap-4">
            {error ? (
              <Alert tone="danger" live="assertive">
                {error}
              </Alert>
            ) : null}
            <Field label={m.pages.pageTitle} required>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required data-autofocus />
            </Field>
            {locales.map((loc) => (
              <Field key={loc} label={locales.length > 1 ? `${m.pages.slug} (${loc})` : m.pages.slug} hint={m.pages.slugHint}>
                <Input value={slugs[loc] ?? ""} onChange={(e) => setSlugs((s) => ({ ...s, [loc]: e.target.value.toLowerCase() }))} className="font-mono" spellCheck={false} leading="/" />
              </Field>
            ))}
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              {m.common.cancel}
            </Button>
            <Button type="submit" variant="primary" loading={busy}>
              {m.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

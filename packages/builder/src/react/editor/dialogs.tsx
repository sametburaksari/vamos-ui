"use client";
// Editor layers: issues, revisions, schedule, rename, save-as-section, leave guard, conflict.

import * as React from "react";
import {
  Badge,
  Button,
  ConfirmDialog,
  DateTimePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  Field,
  Input,
  Sheet,
  SheetBody,
  SheetContent,
  SheetHeader,
  Skeleton,
  Switch,
} from "@vamos-ui/react";
import { findNode } from "../../doc/ops";
import type { RevisionSummary } from "../../repo/pages";
import { useEditor, useEditorState } from "./context";
import { useTypeTitle } from "./canvas";
import { nodeLabel } from "./state/blocks";
import type { EditorIssue } from "./state/issues";
import { isoToLocal, localToIso } from "./state/page-meta";

export function IssuesSheet({ open, onOpenChange, issues }: { open: boolean; onOpenChange: (o: boolean) => void; issues: EditorIssue[] }) {
  const { t, store, registry } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const typeTitle = useTypeTitle();
  const blocking = issues.filter((i) => i.source === "publish");
  const advice = issues.filter((i) => i.source === "lint");
  const row = (i: EditorIssue) => {
    const node = i.nodeId ? findNode(doc, i.nodeId)?.node : undefined;
    return (
      <li key={i.key} className="vbe-issue" data-severity={i.severity}>
        <span className="vbe-issue-dot" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-fg">{i.message}</p>
          <p className="text-xs text-fg-muted">
            {node ? nodeLabel(registry, node, typeTitle) : i.blockType}
            {i.locale ? ` · ${i.locale.toUpperCase()}` : ""}
          </p>
        </div>
        {node ? (
          <Button
            size="xs"
            variant="ghost"
            onClick={() => {
              store.select(node.id);
              onOpenChange(false);
            }}
          >
            {t("showBlock")}
          </Button>
        ) : null}
      </li>
    );
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="end" size="sm">
        <SheetHeader title={t("issuesTitle")} />
        <SheetBody>
          {!issues.length ? <p className="text-sm text-fg-muted">{t("issuesEmpty")}</p> : null}
          {blocking.length ? (
            <section className="vbe-issue-group">
              <h3 className="vbe-eyebrow">{t("issuesPublish")}</h3>
              <ul>{blocking.map(row)}</ul>
            </section>
          ) : null}
          {advice.length ? (
            <section className="vbe-issue-group">
              <h3 className="vbe-eyebrow">{t("issuesAdvice")}</h3>
              <ul>{advice.map(row)}</ul>
            </section>
          ) : null}
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}

export function RevisionsSheet({ open, onOpenChange, onRestore }: { open: boolean; onOpenChange: (o: boolean) => void; onRestore: (rev: RevisionSummary) => Promise<void> }) {
  const { t, client, page, uiLocale, can } = useEditor();
  const [items, setItems] = React.useState<RevisionSummary[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [confirm, setConfirm] = React.useState<RevisionSummary | null>(null);
  React.useEffect(() => {
    if (!open) return;
    setItems(null);
    setFailed(false);
    client.pages.revisions(page.id).then(setItems, () => setFailed(true));
  }, [open, client, page.id]);
  const fmt = (iso: string) => new Intl.DateTimeFormat(uiLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const kind = (k: RevisionSummary["kind"]) => (k === "publish" ? t("revisionPublish") : k === "autosave" ? t("revisionAutosave") : t("revisionRestore"));
  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent side="end" size="sm">
          <SheetHeader title={t("revisionsTitle")} />
          <SheetBody>
            {failed ? <p className="text-sm text-danger">{t("revisionsLoadFailed")}</p> : null}
            {!items && !failed ? (
              <div className="vbe-section-stack" aria-busy>
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
                <Skeleton className="h-12" />
              </div>
            ) : null}
            {items && !items.length ? <p className="text-sm text-fg-muted">{t("revisionsEmpty")}</p> : null}
            {items?.length ? (
              <ol className="vbe-revisions">
                {items.map((r) => (
                  <li key={r.id} className="vbe-revision">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-fg">{fmt(r.createdAt)}</p>
                      <p className="text-xs text-fg-muted">
                        <Badge size="sm" tone={r.kind === "publish" ? "success" : "neutral"}>
                          {kind(r.kind)}
                        </Badge>
                      </p>
                    </div>
                    <Button size="xs" variant="secondary" disabled={!can.write} onClick={() => setConfirm(r)}>
                      {t("revisionRestoreAction")}
                    </Button>
                  </li>
                ))}
              </ol>
            ) : null}
          </SheetBody>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={!!confirm}
        title={t("revisionRestoreAction")}
        description={t("revisionRestoreConfirm")}
        confirmLabel={t("revisionRestoreAction")}
        cancelLabel={t("cancel")}
        onConfirm={async () => {
          if (confirm) await onRestore(confirm);
          onOpenChange(false);
        }}
        onResult={() => setConfirm(null)}
      />
    </>
  );
}

export function ScheduleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t, page, actions } = useEditor();
  const [value, setValue] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (open) setValue(isoToLocal(page.publishAt) ?? isoToLocal(new Date(Date.now() + 24 * 3600_000).toISOString()));
  }, [open, page.publishAt]);
  const iso = localToIso(value);
  const future = !!iso && Date.parse(iso) > Date.now();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader title={t("scheduleTitle")} description={t("scheduleHint")} />
        <DialogBody>
          <Field label={t("scheduleAt")}>
            <DateTimePicker value={value} onValueChange={setValue} />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!future}
            onClick={async () => {
              if (!iso) return;
              setBusy(true);
              try {
                await actions.schedule(iso);
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("scheduleConfirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RenameDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, store, registry } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const node = id ? findNode(doc, id)?.node : undefined;
  const [value, setValue] = React.useState("");
  React.useEffect(() => {
    setValue(node?.label ?? "");
  }, [node?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={!!node} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (node) store.setLabel(node.id, value);
            onClose();
          }}
        >
          <DialogHeader title={t("renameTitle")} description={node ? nodeLabel(registry, node) : undefined} />
          <DialogBody>
            <Field label={t("renameLabel")}>
              <Input autoFocus maxLength={80} value={value} placeholder={node ? nodeLabel(registry, { ...node, label: undefined }) : undefined} onChange={(e) => setValue(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" variant="primary">
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SaveSectionDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, client, registry, announce } = useEditor();
  const doc = useEditorState((s) => s.doc);
  const node = id ? findNode(doc, id)?.node : undefined;
  const [name, setName] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [global, setGlobal] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (node) {
      setName(nodeLabel(registry, node));
      setCategory("");
      setGlobal(false);
      setError(null);
    }
  }, [node?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={!!node} onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!node || !name.trim()) return;
            setBusy(true);
            setError(null);
            try {
              await client.library.create({ kind: "section", name: name.trim(), ...(category.trim() ? { category: category.trim() } : {}), blocks: [node], global });
              window.dispatchEvent(new Event("vbe:library-changed"));
              announce(t("saveSectionDone"));
              onClose();
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <DialogHeader title={t("saveSectionTitle")} />
          <DialogBody className="vbe-section-stack">
            <Field label={t("saveSectionName")} required error={error ?? undefined}>
              <Input autoFocus maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label={t("saveSectionCategory")}>
              <Input maxLength={60} value={category} onChange={(e) => setCategory(e.target.value)} />
            </Field>
            <Field orientation="horizontal" label={t("saveSectionGlobal")} hint={t("saveSectionGlobalHint")}>
              <Switch checked={global} onCheckedChange={setGlobal} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t("cancel")}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              {t("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LeaveDialog({ open, onCancel, onSave, onDiscard }: { open: boolean; onCancel: () => void; onSave: () => Promise<void>; onDiscard: () => void }) {
  const { t } = useEditor();
  const [busy, setBusy] = React.useState(false);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent size="sm">
        <DialogHeader title={t("leaveTitle")} description={t("leaveBody")} />
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>
            {t("cancel")}
          </Button>
          <Button variant="danger-ghost" onClick={onDiscard}>
            {t("leaveDiscard")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave();
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("leaveSave")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConflictDialog({ open, onReload, onOverwrite }: { open: boolean; onReload: () => Promise<void>; onOverwrite: () => Promise<void> }) {
  const { t } = useEditor();
  const [busy, setBusy] = React.useState<"reload" | "overwrite" | null>(null);
  const run = (k: "reload" | "overwrite", fn: () => Promise<void>) => async () => {
    setBusy(k);
    try {
      await fn();
    } finally {
      setBusy(null);
    }
  };
  return (
    <Dialog open={open}>
      <DialogContent size="sm" dismissible={false} hideClose>
        <DialogHeader title={t("conflictTitle")} description={t("conflictBody")} />
        <DialogFooter>
          <Button variant="secondary" loading={busy === "reload"} disabled={!!busy} onClick={run("reload", onReload)}>
            {t("conflictReload")}
          </Button>
          <Button variant="primary" loading={busy === "overwrite"} disabled={!!busy} onClick={run("overwrite", onOverwrite)}>
            {t("conflictOverwrite")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

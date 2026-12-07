"use client";
// Library: sections and page templates saved from the editor. Rename, describe, link/unlink,
// delete. Inserting happens in the page editor.

import * as React from "react";
import { Alert, Badge, Button, Card, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, EmptyState, Field, Input, Item, ItemActions, ItemContent, ItemDescription, ItemList, ItemMeta, ItemTitle, Switch, Tabs, TabsList, TabsTrigger, Textarea, toast, useConfirm, useFormat } from "@vamos-ui/react";
import type { LibraryItem } from "../../../model/schemas";
import { useAdmin } from "../context";
import { ListSkeleton, Screen, ScreenError, ScreenHeader, useAsync } from "../feedback";
import { IconSections } from "../icons";

type Kind = "section" | "template";

export function LibraryScreen() {
  const { client, m, f, can } = useAdmin();
  const fmt = useFormat();
  const confirm = useConfirm();
  const [kind, setKind] = React.useState<Kind>("section");
  const list = useAsync(() => client.library.list(), [client]);
  const [editing, setEditing] = React.useState<LibraryItem | null>(null);
  const writable = can("library.write");
  const items = (list.data ?? []).filter((i) => i.kind === kind).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const remove = (item: LibraryItem) =>
    confirm({
      title: f(m.library.deleteTitle, { name: item.name }),
      description: m.library.deleteText,
      tone: "danger",
      confirmLabel: m.common.delete,
      cancelLabel: m.common.cancel,
      onConfirm: async () => {
        await client.library.remove(item.id);
        list.setData((d) => d?.filter((x) => x.id !== item.id));
        toast.success(m.common.deleted);
      },
    });

  return (
    <Screen>
      <ScreenHeader
        title={m.library.title}
        description={m.library.description}
        tabs={
          <Tabs value={kind} onValueChange={(v) => setKind(v as Kind)}>
            <TabsList>
              <TabsTrigger value="section">{m.library.sections}</TabsTrigger>
              <TabsTrigger value="template">{m.library.templates}</TabsTrigger>
            </TabsList>
          </Tabs>
        }
      />
      {list.error && !list.data ? (
        <ScreenError error={list.error} onRetry={() => void list.reload()} />
      ) : !list.data ? (
        <ListSkeleton columns={2} />
      ) : items.length ? (
        <Card>
          <ItemList>
            {items.map((item) => (
              <Item key={item.id}>
                <ItemContent>
                  <ItemTitle>{item.name}</ItemTitle>
                  <ItemDescription>
                    {[item.description, item.category, f(m.library.blocks, { count: item.blocks.length }), f(m.library.updated, { date: fmt.relative(item.updatedAt) })].filter(Boolean).join(" · ")}
                  </ItemDescription>
                </ItemContent>
                <ItemMeta>{item.global ? <Badge tone="accent">{m.library.global}</Badge> : null}</ItemMeta>
                {writable ? (
                  <ItemActions>
                    <Button size="sm" variant="ghost" onClick={() => setEditing(item)} aria-label={`${m.common.edit}: ${item.name}`}>
                      {m.common.edit}
                    </Button>
                    <Button size="sm" variant="danger-ghost" onClick={() => void remove(item)} aria-label={`${m.common.delete}: ${item.name}`}>
                      {m.common.delete}
                    </Button>
                  </ItemActions>
                ) : null}
              </Item>
            ))}
          </ItemList>
        </Card>
      ) : (
        <EmptyState icon={<IconSections />} title={m.library.emptyTitle} description={m.library.emptyText} />
      )}
      {editing ? (
        <LibraryDialog
          item={editing}
          onClose={() => setEditing(null)}
          onSaved={(next) => {
            list.setData((d) => d?.map((x) => (x.id === next.id ? next : x)));
            setEditing(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

function LibraryDialog({ item, onClose, onSaved }: { item: LibraryItem; onClose: () => void; onSaved: (i: LibraryItem) => void }) {
  const { client, m, errorText } = useAdmin();
  const [name, setName] = React.useState(item.name);
  const [description, setDescription] = React.useState(item.description ?? "");
  const [category, setCategory] = React.useState(item.category ?? "");
  const [global, setGlobal] = React.useState(item.global);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const next = await client.library.update(item.id, { name: name.trim(), description: description.trim(), category: category.trim(), global });
      toast.success(m.common.saved);
      onSaved(next);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form onSubmit={submit} noValidate>
          <DialogHeader title={m.library.editTitle} />
          <DialogBody className="grid gap-4">
            {error ? (
              <Alert tone="danger" live="assertive">
                {error}
              </Alert>
            ) : null}
            <Field label={m.library.name} required>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required data-autofocus />
            </Field>
            <Field label={m.library.itemDescription} optional>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} />
            </Field>
            <Field label={m.library.category} optional>
              <Input value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} />
            </Field>
            {item.kind === "section" ? <Switch checked={global} onCheckedChange={setGlobal} label={m.library.global} description={m.library.globalText} /> : null}
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              {m.common.cancel}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              {m.common.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

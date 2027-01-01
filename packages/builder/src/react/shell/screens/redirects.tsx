"use client";
// Redirects: list, add / edit (saving the same "from" path updates it), delete.

import * as React from "react";
import { Alert, Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, EmptyState, Field, Input, NativeSelect, toast, useConfirm, type MenuEntry } from "@vamos-ui/react";
import { DataTable, type DataTableColumn } from "@vamos-ui/react/data-table";
import type { Redirect, RedirectInput } from "../../../model/schemas";
import { fieldIssues, useAdmin } from "../context";
import { ListSkeleton, Screen, ScreenError, ScreenHeader, useAsync } from "../feedback";
import { IconPlus } from "../icons";

const STATUSES = ["301", "302", "307", "308"] as const;

export function RedirectsScreen() {
  const { client, m, f } = useAdmin();
  const confirm = useConfirm();
  const list = useAsync(() => client.redirects.list(), [client]);
  const [editing, setEditing] = React.useState<Partial<Redirect> | null>(null);

  const remove = (r: Redirect) =>
    confirm({
      title: f(m.redirects.deleteTitle, { from: r.from }),
      description: m.redirects.deleteText,
      tone: "danger",
      confirmLabel: m.common.delete,
      cancelLabel: m.common.cancel,
      onConfirm: async () => {
        await client.redirects.remove(r.id);
        list.setData((d) => d?.filter((x) => x.id !== r.id));
        toast.success(m.common.deleted);
      },
    });

  const columns: DataTableColumn<Redirect>[] = [
    { id: "from", header: m.redirects.from, accessor: "from", mobile: "title", cell: ({ row }) => <span className="font-mono text-[13px] text-fg">{row.from}</span> },
    { id: "to", header: m.redirects.to, accessor: "to", mobile: "subtitle", cell: ({ row }) => <span className="font-mono text-[13px] text-fg-muted break-all">{row.to}</span> },
    { id: "status", header: m.redirects.status, accessor: (r) => String(r.status), filter: false, mobile: "badge", cell: ({ row }) => <span className="tabular text-fg-muted">{row.status}</span> },
    { id: "note", header: m.redirects.note, accessor: (r) => r.note ?? "", mobile: "meta" },
  ];
  const rowActions = (r: Redirect): MenuEntry[] => [
    { id: "edit", label: m.common.edit, onSelect: () => setEditing(r) },
    { type: "separator" },
    { id: "delete", label: m.common.delete, tone: "danger", onSelect: () => void remove(r) },
  ];

  return (
    <Screen wide>
      <ScreenHeader
        title={m.redirects.title}
        description={m.redirects.description}
        actions={
          <Button variant="primary" onClick={() => setEditing({})}>
            <IconPlus />
            {m.redirects.add}
          </Button>
        }
      />
      {list.error && !list.data ? (
        <ScreenError error={list.error} onRetry={() => void list.reload()} />
      ) : !list.data ? (
        <ListSkeleton columns={3} />
      ) : (
        <DataTable
          caption={m.redirects.caption}
          data={list.data}
          columns={columns}
          getRowId={(r) => r.id}
          getRowLabel={(r) => r.from}
          rowActions={rowActions}
          onRowClick={(r) => setEditing(r)}
          pagination={list.data.length > 50 ? "pages" : "none"}
          empty={<EmptyState size="sm" title={m.redirects.emptyTitle} description={m.redirects.emptyText} actions={<Button variant="primary" size="sm" onClick={() => setEditing({})}>{m.redirects.add}</Button>} />}
        />
      )}
      {editing ? (
        <RedirectDialog
          initial={editing}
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

function RedirectDialog({ initial, onClose, onSaved }: { initial: Partial<Redirect>; onClose: () => void; onSaved: () => void }) {
  const { client, m, errorText } = useAdmin();
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<Record<string, string>>({});
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const note = String(fd.get("note") ?? "").trim();
    const input: RedirectInput = {
      from: String(fd.get("from") ?? "").trim(),
      to: String(fd.get("to") ?? "").trim(),
      status: Number(fd.get("status")) as 301,
      ...(note ? { note } : {}),
    };
    setBusy(true);
    setError(null);
    setIssues({});
    try {
      // Changing the source path: drop the old rule (rules are keyed by "from").
      if (initial.id && initial.from && initial.from !== input.from) await client.redirects.remove(initial.id);
      await client.redirects.save(input);
      toast.success(m.common.saved);
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setIssues(fieldIssues(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form onSubmit={submit} noValidate>
          <DialogHeader title={m.redirects.editTitle} />
          <DialogBody className="grid gap-4">
            {error ? (
              <Alert tone="danger" live="assertive">
                {error}
              </Alert>
            ) : null}
            <Field label={m.redirects.from} hint={m.redirects.fromText} required error={issues.from}>
              <Input name="from" defaultValue={initial.from ?? "/"} className="font-mono" spellCheck={false} required data-autofocus />
            </Field>
            <Field label={m.redirects.to} hint={m.redirects.toText} required error={issues.to}>
              <Input name="to" defaultValue={initial.to ?? "/"} className="font-mono" spellCheck={false} required />
            </Field>
            <Field label={m.redirects.status}>
              <NativeSelect name="status" defaultValue={String(initial.status ?? 301)} items={STATUSES.map((s) => ({ value: s, label: m.redirects.statuses[s] }))} />
            </Field>
            <Field label={m.redirects.note} optional>
              <Input name="note" defaultValue={initial.note ?? ""} maxLength={200} />
            </Field>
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

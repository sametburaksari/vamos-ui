"use client";
// Users: list, invite (email with a set-password link), change role / name, disable, remove.

import * as React from "react";
import { Alert, Avatar, Badge, Button, Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader, EmptyState, Field, Input, RadioGroup, toast, useConfirm, type MenuEntry } from "@vamos-ui/react";
import { DataTable, type DataTableColumn } from "@vamos-ui/react/data-table";
import type { PublicUser } from "../../../auth/auth";
import type { Role } from "../../../auth/roles";
import { fieldIssues, useAdmin } from "../context";
import { ListSkeleton, Screen, ScreenError, ScreenHeader, useAsync } from "../feedback";
import { IconPlus } from "../icons";

const STATUS_TONE = { active: "success", invited: "info", disabled: "neutral" } as const;

export function UsersScreen() {
  const { client, session, m, f, can, query, navigate, href, errorText } = useAdmin();
  const confirm = useConfirm();
  const list = useAsync(() => client.users.list(), [client]);
  const [inviting, setInviting] = React.useState(query.get("invite") === "1");
  const [editing, setEditing] = React.useState<PublicUser | null>(null);
  const me = session.user!;
  const writable = can("users.write");
  const assignable = session.assignableRoles;

  const closeInvite = (open: boolean) => {
    setInviting(open);
    if (!open && query.get("invite")) navigate(href("users"), { replace: true });
  };

  const setStatus = async (u: PublicUser, status: "active" | "disabled") => {
    try {
      const next = await client.users.update(u.id, { status });
      list.setData((d) => d?.map((x) => (x.id === u.id ? next : x)));
      toast.success(f(status === "disabled" ? m.users.disabled : m.users.enabled, { name: u.name }));
    } catch (e) {
      toast.danger(errorText(e));
    }
  };

  const remove = (u: PublicUser) =>
    confirm({
      title: f(m.users.removeTitle, { name: u.name }),
      description: m.users.removeText,
      tone: "danger",
      confirmLabel: m.common.remove,
      cancelLabel: m.common.cancel,
      onConfirm: async () => {
        await client.users.remove(u.id);
        list.setData((d) => d?.filter((x) => x.id !== u.id));
        toast.success(m.common.deleted);
      },
    });

  const manageable = (u: PublicUser) => writable && u.id !== me.id && (assignable.includes(u.role) || me.role === "owner");

  const columns: DataTableColumn<PublicUser>[] = [
    {
      id: "name",
      header: m.users.name,
      accessor: "name",
      mobile: "title",
      cell: ({ row }) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar name={row.name} size="sm" />
          <span className="grid min-w-0">
            <span className="truncate font-medium text-fg">
              {row.name}
              {row.id === me.id ? <span className="ms-1.5 text-fg-muted">({m.users.you})</span> : null}
            </span>
            <span className="truncate text-[12.5px] text-fg-muted">{row.email}</span>
          </span>
        </span>
      ),
    },
    { id: "email", header: m.users.email, accessor: "email", hideable: true, mobile: "hidden", cell: ({ row }) => <span className="text-fg-muted">{row.email}</span> },
    { id: "role", header: m.users.role, accessor: (u) => m.users.roles[u.role], mobile: "meta", filter: false },
    { id: "status", header: m.users.status, accessor: "status", mobile: "badge", filter: false, cell: ({ row }) => <Badge tone={STATUS_TONE[row.status]} dot>{m.users.statuses[row.status]}</Badge> },
    { id: "lastLoginAt", header: m.users.lastLogin, accessor: (u) => u.lastLoginAt ?? null, type: "datetime", filter: false, mobile: "meta" },
  ];

  const rowActions = (u: PublicUser): MenuEntry[] =>
    manageable(u)
      ? [
          { id: "edit", label: m.users.editUser, onSelect: () => setEditing(u) },
          u.status === "disabled" ? { id: "enable", label: m.users.enable, onSelect: () => void setStatus(u, "active") } : { id: "disable", label: m.users.disable, onSelect: () => void setStatus(u, "disabled") },
          { type: "separator" },
          { id: "remove", label: m.common.remove, tone: "danger", onSelect: () => void remove(u) },
        ]
      : [];

  const users = list.data ?? [];
  return (
    <Screen wide>
      <ScreenHeader
        title={m.users.title}
        description={m.users.description}
        actions={
          writable && assignable.length ? (
            <Button variant="primary" onClick={() => setInviting(true)}>
              <IconPlus />
              {m.users.invite}
            </Button>
          ) : undefined
        }
      />
      {list.error && !list.data ? (
        <ScreenError error={list.error} onRetry={() => void list.reload()} />
      ) : !list.data ? (
        <ListSkeleton columns={4} />
      ) : (
        <>
          <DataTable caption={m.users.caption} data={users} columns={columns} getRowId={(u) => u.id} getRowLabel={(u) => u.name} rowActions={writable ? rowActions : undefined} pagination="none" />
          {users.length <= 1 && writable ? <EmptyState className="mt-(--gap)" size="sm" title={m.users.emptyTitle} description={m.users.emptyText} /> : null}
        </>
      )}
      {inviting ? <InviteDialog onOpenChange={closeInvite} onInvited={(u) => list.setData((d) => [...(d ?? []), u])} /> : null}
      {editing ? (
        <EditUserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={(u) => {
            list.setData((d) => d?.map((x) => (x.id === u.id ? u : x)));
            setEditing(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

function RolePicker({ value, onChange }: { value: Role; onChange: (r: Role) => void }) {
  const { session, m } = useAdmin();
  return <RadioGroup value={value} onValueChange={(v) => onChange(v as Role)} variant="card" items={session.assignableRoles.map((r) => ({ value: r, label: m.users.roles[r], description: m.users.roleText[r] }))} aria-label={m.users.role} />;
}

function InviteDialog({ onOpenChange, onInvited }: { onOpenChange: (o: boolean) => void; onInvited: (u: PublicUser) => void }) {
  const { client, session, m, f, errorText, locale } = useAdmin();
  const [role, setRole] = React.useState<Role>(session.assignableRoles.includes("editor") ? "editor" : session.assignableRoles[session.assignableRoles.length - 1]!);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<Record<string, string>>({});
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") ?? "");
    setBusy(true);
    setError(null);
    setIssues({});
    try {
      const u = await client.users.invite({ email, name: String(fd.get("name") ?? ""), role, locale: locale.split("-")[0]! });
      toast.success(f(m.users.invited, { email: u.email }));
      onInvited(u);
      onOpenChange(false);
    } catch (err) {
      setError(errorText(err));
      setIssues(fieldIssues(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form onSubmit={submit} noValidate>
          <DialogHeader title={m.users.inviteTitle} description={m.users.inviteText} />
          <DialogBody className="grid gap-4">
            {!session.features.mail ? <Alert tone="warning">{m.users.inviteNoMail}</Alert> : null}
            {error ? (
              <Alert tone="danger" live="assertive">
                {error}
              </Alert>
            ) : null}
            <Field label={m.users.email} required error={issues.email}>
              <Input name="email" type="email" autoComplete="off" required data-autofocus />
            </Field>
            <Field label={m.users.name} required error={issues.name}>
              <Input name="name" autoComplete="off" required />
            </Field>
            <Field label={m.users.role}>
              <RolePicker value={role} onChange={setRole} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={() => onOpenChange(false)}>
              {m.common.cancel}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!session.features.mail}>
              {m.users.invite}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditUserDialog({ user, onClose, onSaved }: { user: PublicUser; onClose: () => void; onSaved: (u: PublicUser) => void }) {
  const { client, m, errorText, session } = useAdmin();
  const [name, setName] = React.useState(user.name);
  const [role, setRole] = React.useState<Role>(user.role);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSaved(await client.users.update(user.id, { name: name.trim(), ...(role !== user.role ? { role } : {}) }));
      toast.success(m.common.saved);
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
          <DialogHeader title={m.users.editUser} description={user.email} />
          <DialogBody className="grid gap-4">
            {error ? (
              <Alert tone="danger" live="assertive">
                {error}
              </Alert>
            ) : null}
            <Field label={m.users.name} required>
              <Input value={name} onChange={(e) => setName(e.target.value)} required data-autofocus />
            </Field>
            {session.assignableRoles.length ? (
              <Field label={m.users.role}>
                <RolePicker value={role} onChange={setRole} />
              </Field>
            ) : null}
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

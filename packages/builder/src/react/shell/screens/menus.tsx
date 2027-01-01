"use client";
// Menus: one tree per locale, reordered and nested by drag or keyboard (kit SortableTree, max
// three levels), items linking to a page or an address, saved as a whole.

import * as React from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardFooter,
  CardHeader,
  Checkbox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  EmptyState,
  Field,
  IconButton,
  Input,
  Item,
  ItemContent,
  ItemDescription,
  ItemList,
  ItemTitle,
  NativeSelect,
  RadioGroup,
  Tabs,
  TabsList,
  TabsTrigger,
  toast,
  useConfirm,
} from "@vamos-ui/react";
import { moveTreeNode, SortableTree } from "@vamos-ui/react/sortable";
import type { Menu, MenuItem } from "../../../model/schemas";
import type { PageSummary } from "../../../repo/pages";
import { fieldIssues, useAdmin } from "../context";
import { ListSkeleton, Screen, ScreenError, ScreenHeader, useAsync } from "../feedback";
import { useSite } from "../hooks";
import { IconClose, IconEdit, IconMenus, IconPlus } from "../icons";
import { pickText } from "../router";

const newItemId = () => `mi${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function mapItems(items: MenuItem[], fn: (i: MenuItem) => MenuItem | null): MenuItem[] {
  return items.flatMap((i) => {
    const next = fn(i);
    if (!next) return [];
    return [next.children ? { ...next, children: mapItems(next.children, fn) } : next];
  });
}

export function MenusScreen() {
  const { client, m, can } = useAdmin();
  const list = useAsync(() => client.menus.list(), [client]);
  const pages = useAsync(() => (can("pages.read") ? client.pages.list() : Promise.resolve([] as PageSummary[])), [client, can]);
  const site = useSite();
  const [selected, setSelected] = React.useState<string | null>(null);
  const [creating, setCreating] = React.useState(false);
  const menus = list.data ?? [];
  const current = menus.find((x) => x.id === selected) ?? menus[0] ?? null;

  return (
    <Screen wide>
      <ScreenHeader
        title={m.menus.title}
        description={m.menus.description}
        actions={
          <Button variant="primary" onClick={() => setCreating(true)}>
            <IconPlus />
            {m.menus.newMenu}
          </Button>
        }
      />
      {list.error && !list.data ? (
        <ScreenError error={list.error} onRetry={() => void list.reload()} />
      ) : !list.data ? (
        <ListSkeleton rows={3} columns={2} />
      ) : !menus.length ? (
        <EmptyState icon={<IconMenus />} title={m.menus.emptyTitle} description={m.menus.emptyText} actions={<Button variant="primary" onClick={() => setCreating(true)}>{m.menus.newMenu}</Button>} />
      ) : (
        <div className="grid items-start gap-(--gap) @min-[56rem]/shell:grid-cols-[15rem_minmax(0,1fr)]">
          <Card>
            <ItemList aria-label={m.menus.title}>
              {menus.map((menu) => (
                <Item key={menu.id} interactive asChild>
                  <button type="button" aria-current={menu.id === current?.id ? "true" : undefined} data-state={menu.id === current?.id ? "selected" : undefined} onClick={() => setSelected(menu.id)} className="w-full text-start">
                    <ItemContent>
                      <ItemTitle>{menu.name}</ItemTitle>
                      {menu.location ? <ItemDescription className="font-mono">{menu.location}</ItemDescription> : null}
                    </ItemContent>
                  </button>
                </Item>
              ))}
            </ItemList>
          </Card>
          {current ? (
            <MenuEditor
              key={`${current.id}:${current.updatedAt}`}
              menu={current}
              locales={site.locales}
              defaultLocale={site.defaultLocale}
              pages={pages.data ?? []}
              onSaved={(next) => list.setData((d) => d?.map((x) => (x.id === next.id ? next : x)))}
              onDeleted={() => {
                list.setData((d) => d?.filter((x) => x.id !== current.id));
                setSelected(null);
              }}
            />
          ) : null}
        </div>
      )}
      {creating ? (
        <MenuSettingsDialog
          onClose={() => setCreating(false)}
          onSaved={(menu) => {
            list.setData((d) => [...(d ?? []), menu]);
            setSelected(menu.id);
            setCreating(false);
          }}
          locales={site.locales}
        />
      ) : null}
    </Screen>
  );
}

function MenuEditor({ menu, locales, defaultLocale, pages, onSaved, onDeleted }: { menu: Menu; locales: string[]; defaultLocale: string; pages: PageSummary[]; onSaved: (m: Menu) => void; onDeleted: () => void }) {
  const { client, m, f, errorText } = useAdmin();
  const confirm = useConfirm();
  const allLocales = [...new Set([...locales, ...Object.keys(menu.items)])];
  const [loc, setLoc] = React.useState(allLocales.includes(defaultLocale) ? defaultLocale : allLocales[0]!);
  const [items, setItems] = React.useState<Record<string, MenuItem[]>>(() => structuredClone(menu.items));
  const [editing, setEditing] = React.useState<{ item: MenuItem | null } | null>(null);
  const [renaming, setRenaming] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const tree = items[loc] ?? [];
  const dirty = JSON.stringify(items) !== JSON.stringify(menu.items);
  const setTree = (next: MenuItem[]) => setItems((x) => ({ ...x, [loc]: next }));
  const pageTitle = (id: string) => {
    const p = pages.find((x) => x.id === id);
    return p ? pickText(p.title, loc) : id;
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const clean = Object.fromEntries(Object.entries(items).filter(([, v]) => v.length));
      const next = await client.menus.update(menu.id, { name: menu.name, ...(menu.location ? { location: menu.location } : {}), items: clean });
      toast.success(m.common.saved);
      onSaved(next);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    confirm({
      title: f(m.menus.deleteTitle, { name: menu.name }),
      description: m.menus.deleteText,
      tone: "danger",
      confirmLabel: m.common.delete,
      cancelLabel: m.common.cancel,
      onConfirm: async () => {
        await client.menus.remove(menu.id);
        toast.success(m.common.deleted);
        onDeleted();
      },
    });

  return (
    <Card>
      <CardHeader
        titleAs="h2"
        title={menu.name}
        description={menu.location ? <span className="font-mono">{menu.location}</span> : undefined}
        action={
          <div className="flex flex-wrap items-center gap-2">
            {dirty ? <Badge tone="warning">{m.menus.unsaved}</Badge> : null}
            <Button size="sm" variant="ghost" onClick={() => setRenaming(true)}>
              {m.menus.menuSettings}
            </Button>
          </div>
        }
      />
      <CardBody className="grid gap-4">
        {error ? (
          <Alert tone="danger" live="assertive">
            {error}
          </Alert>
        ) : null}
        {allLocales.length > 1 ? (
          <Tabs value={loc} onValueChange={setLoc}>
            <TabsList aria-label={m.settings.locales}>
              {allLocales.map((l) => (
                <TabsTrigger key={l} value={l}>
                  {l}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : null}
        <SortableTree<MenuItem>
          nodes={tree}
          maxDepth={3}
          getLabel={(n) => n.label}
          onMove={(e) => setTree(moveTreeNode(tree, e.id, e.parentId, e.index))}
          renderItem={(n) => (
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="truncate text-fg">{n.label}</span>
              <span className="truncate font-mono text-[12px] text-fg-muted">{n.pageId ? pageTitle(n.pageId) : n.href}</span>
            </span>
          )}
          renderActions={(n) => (
            <>
              <IconButton size="sm" variant="ghost" label={`${m.common.edit}: ${n.label}`} onClick={() => setEditing({ item: n })}>
                <IconEdit />
              </IconButton>
              <IconButton size="sm" variant="ghost" label={`${m.common.remove}: ${n.label}`} onClick={() => setTree(mapItems(tree, (i) => (i.id === n.id ? null : i)))}>
                <IconClose />
              </IconButton>
            </>
          )}
          empty={<EmptyState size="sm" framed title={m.menus.noItems} />}
        />
        <div>
          <Button size="sm" onClick={() => setEditing({ item: null })} disabled={tree.length >= 100}>
            <IconPlus />
            {m.menus.addItem}
          </Button>
        </div>
      </CardBody>
      <CardFooter className="justify-between">
        <Button variant="danger-ghost" onClick={() => void remove()}>
          {m.common.delete}
        </Button>
        <div className="flex gap-2">
          <Button onClick={() => setItems(structuredClone(menu.items))} disabled={!dirty || saving}>
            {m.common.cancel}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={saving} disabled={!dirty}>
            {m.common.save}
          </Button>
        </div>
      </CardFooter>
      {editing ? (
        <MenuItemDialog
          item={editing.item}
          pages={pages}
          locale={loc}
          onClose={() => setEditing(null)}
          onSave={(item) => {
            setTree(editing.item ? mapItems(tree, (i) => (i.id === item.id ? { ...item, ...(i.children ? { children: i.children } : {}) } : i)) : [...tree, item]);
            setEditing(null);
          }}
        />
      ) : null}
      {renaming ? <MenuSettingsDialog menu={{ ...menu, items }} onClose={() => setRenaming(false)} onSaved={(next) => { setRenaming(false); onSaved(next); }} locales={locales} /> : null}
    </Card>
  );
}

function MenuItemDialog({ item, pages, locale, onClose, onSave }: { item: MenuItem | null; pages: PageSummary[]; locale: string; onClose: () => void; onSave: (i: MenuItem) => void }) {
  const { m } = useAdmin();
  const [label, setLabel] = React.useState(item?.label ?? "");
  const [kind, setKind] = React.useState<"page" | "url">(item?.href ? "url" : pages.length ? "page" : "url");
  const [pageId, setPageId] = React.useState(item?.pageId ?? "");
  const [href, setHref] = React.useState(item?.href ?? "");
  const [newTab, setNewTab] = React.useState(item?.newTab ?? false);
  const valid = label.trim() && (kind === "page" ? !!pageId : !!href.trim());
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="md">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid) return;
            onSave({ id: item?.id ?? newItemId(), label: label.trim(), ...(kind === "page" ? { pageId } : { href: href.trim() }), ...(newTab ? { newTab } : {}) });
          }}
        >
          <DialogHeader title={item ? m.menus.editItem : m.menus.addItem} />
          <DialogBody className="grid gap-4">
            <Field label={m.menus.label} required>
              <Input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} required data-autofocus />
            </Field>
            <Field label={m.menus.linkTo}>
              <RadioGroup variant="segmented" orientation="horizontal" size="sm" value={kind} onValueChange={(v) => setKind(v as "page" | "url")} items={[{ value: "page", label: m.menus.linkPage, disabled: !pages.length }, { value: "url", label: m.menus.linkUrl }]} aria-label={m.menus.linkTo} />
            </Field>
            {kind === "page" ? (
              <Field label={m.menus.page} required>
                <NativeSelect value={pageId} onChange={(e) => setPageId(e.target.value)} placeholder={m.menus.choosePage} items={pages.map((p) => ({ value: p.id, label: `${pickText(p.title, locale)} — /${p.slugs[locale] ?? Object.values(p.slugs)[0] ?? ""}` }))} />
              </Field>
            ) : (
              <Field label={m.menus.href} hint={m.menus.hrefText} required>
                <Input value={href} onChange={(e) => setHref(e.target.value)} className="font-mono" spellCheck={false} />
              </Field>
            )}
            <Checkbox checked={newTab} onCheckedChange={(v) => setNewTab(v === true)} label={m.menus.newTab} />
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              {m.common.cancel}
            </Button>
            <Button type="submit" variant="primary" disabled={!valid}>
              {item ? m.common.save : m.common.add}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function MenuSettingsDialog({ menu, locales, onClose, onSaved }: { menu?: Menu; locales: string[]; onClose: () => void; onSaved: (m: Menu) => void }) {
  const { client, m, errorText } = useAdmin();
  const [name, setName] = React.useState(menu?.name ?? "");
  const [location, setLocation] = React.useState(menu?.location ?? "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [issues, setIssues] = React.useState<Record<string, string>>({});
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setIssues({});
    try {
      const input = { name: name.trim(), ...(location.trim() ? { location: location.trim() } : {}), items: menu ? Object.fromEntries(Object.entries(menu.items).filter(([, v]) => v.length)) : { [locales[0] ?? "en"]: [] } };
      const saved = menu ? await client.menus.update(menu.id, input) : await client.menus.create(input);
      toast.success(m.common.saved);
      onSaved(saved);
    } catch (err) {
      setError(errorText(err));
      setIssues(fieldIssues(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent size="sm">
        <form onSubmit={submit} noValidate>
          <DialogHeader title={menu ? m.menus.menuSettings : m.menus.newMenu} />
          <DialogBody className="grid gap-4">
            {error ? (
              <Alert tone="danger" live="assertive">
                {error}
              </Alert>
            ) : null}
            <Field label={m.menus.name} required error={issues.name}>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required data-autofocus />
            </Field>
            <Field label={m.menus.location} hint={m.menus.locationText} optional error={issues.location}>
              <Input value={location} onChange={(e) => setLocation(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} className="font-mono" placeholder="header" maxLength={40} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button type="button" onClick={onClose}>
              {m.common.cancel}
            </Button>
            <Button type="submit" variant="primary" loading={busy} disabled={!name.trim()}>
              {menu ? m.common.save : m.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

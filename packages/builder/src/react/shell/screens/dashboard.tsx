"use client";
// Home: greeting, page counts, quick actions, recently edited pages and extension widgets.

import * as React from "react";
import { Button, Card, CardBody, CardHeader, EmptyState, Item, ItemContent, ItemDescription, ItemList, ItemMeta, ItemTitle, SkeletonGroup, SkeletonRow, Stat, StatGroup, useFormat, useLink } from "@vamos-ui/react";
import { useAdmin } from "../context";
import { ScreenBoundary, ScreenError, ScreenHeader, Screen, useAsync } from "../feedback";
import { useSite } from "../hooks";
import { IconPages, IconPlus, IconSettings, IconUpload, IconUsers } from "../icons";
import { pickText } from "../router";
import { PageStatusBadge, pagePath } from "./pages";

export function DashboardScreen() {
  const admin = useAdmin();
  const { client, session, m, f, can, href, extensions, locale } = admin;
  const Link = useLink();
  const fmt = useFormat();
  const { defaultLocale } = useSite();
  const pages = useAsync(() => (can("pages.read") ? client.pages.list() : Promise.resolve([])), [client, can]);
  const recent = [...(pages.data ?? [])].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  const count = (s: string) => (pages.data ?? []).filter((p) => p.status === s).length;

  const actions = [
    can("pages.write") && { id: "page", label: m.shell.newPage, icon: <IconPlus />, to: href("pages?new=1"), primary: true },
    can("media.write") && session.features.media && { id: "media", label: m.shell.uploadMedia, icon: <IconUpload />, to: href("media?upload=1") },
    can("site.write") && { id: "settings", label: m.dashboard.editSettings, icon: <IconSettings />, to: href("settings") },
    can("users.write") && { id: "invite", label: m.dashboard.inviteUser, icon: <IconUsers />, to: href("users?invite=1") },
  ].filter(Boolean) as { id: string; label: string; icon: React.ReactNode; to: string; primary?: boolean }[];

  const widgets = extensions.flatMap((e) => (e.widgets ?? []).filter((w) => !w.permission || can(w.permission)).map((w) => ({ ...w, key: `${e.id}.${w.id}` })));
  const screenProps = { params: {}, query: admin.query, client, session, locale, navigate: admin.navigate, basePath: admin.basePath };

  return (
    <Screen wide>
      <ScreenHeader
        size="lg"
        title={f(m.dashboard.greeting, { name: session.user?.name.split(" ")[0] ?? "" })}
        description={m.dashboard.greetingText}
        actions={
          actions.length ? (
            <>
              {actions.map((a) => (
                <Button key={a.id} asChild variant={a.primary ? "primary" : "secondary"}>
                  <Link href={a.to}>
                    {a.icon}
                    {a.label}
                  </Link>
                </Button>
              ))}
            </>
          ) : undefined
        }
      />

      {can("pages.read") ? (
        <>
          <StatGroup aria-label={m.pages.title}>
            <Stat label={m.dashboard.published} value={pages.data ? count("published") : undefined} loading={!pages.data} />
            <Stat label={m.dashboard.drafts} value={pages.data ? count("draft") : undefined} loading={!pages.data} />
            <Stat label={m.dashboard.scheduled} value={pages.data ? count("scheduled") : undefined} loading={!pages.data} />
          </StatGroup>

          <Card className="mt-(--gap)">
            <CardHeader
              titleAs="h2"
              title={m.dashboard.recentPages}
              action={
                <Button asChild variant="link" size="sm">
                  <Link href={href("pages")}>{m.dashboard.viewAll}</Link>
                </Button>
              }
            />
            {pages.error ? (
              <CardBody>
                <ScreenError error={pages.error} onRetry={() => void pages.reload()} />
              </CardBody>
            ) : !pages.data ? (
              <SkeletonGroup className="grid gap-1 px-(--card-p) pb-(--card-p)">
                {[0, 1, 2].map((i) => (
                  <SkeletonRow key={i} columns={3} />
                ))}
              </SkeletonGroup>
            ) : recent.length ? (
              <ItemList className="border-t border-line">
                {recent.map((p) => (
                  <Item key={p.id} interactive asChild>
                    <Link href={href(`pages/${encodeURIComponent(p.id)}/edit`)}>
                      <ItemContent>
                        <ItemTitle>{pickText(p.title, defaultLocale)}</ItemTitle>
                        <ItemDescription>
                          <span className="font-mono">{pagePath(p, defaultLocale)}</span> · {fmt.relative(p.updatedAt)}
                        </ItemDescription>
                      </ItemContent>
                      <ItemMeta>
                        <PageStatusBadge page={p} />
                      </ItemMeta>
                    </Link>
                  </Item>
                ))}
              </ItemList>
            ) : (
              <CardBody>
                <EmptyState
                  size="sm"
                  icon={<IconPages />}
                  title={m.dashboard.noPages}
                  description={m.dashboard.noPagesText}
                  actions={
                    can("pages.write") ? (
                      <Button asChild variant="primary" size="sm">
                        <Link href={href("pages?new=1")}>{m.shell.newPage}</Link>
                      </Button>
                    ) : undefined
                  }
                />
              </CardBody>
            )}
          </Card>
        </>
      ) : null}

      {widgets.length ? (
        <div className="mt-(--gap) grid gap-(--gap) @min-[900px]/shell:grid-cols-2">
          {widgets.map((w) => {
            const W = w.component;
            return (
              <Card key={w.key} data-widget={w.key}>
                <CardHeader titleAs="h2" title={pickText(w.title, locale)} />
                <CardBody>
                  <ScreenBoundary resetKey={w.key} fallback={() => <EmptyState kind="error" size="sm" title={m.common.unknownError} />}>
                    <W {...screenProps} />
                  </ScreenBoundary>
                </CardBody>
              </Card>
            );
          })}
        </div>
      ) : null}
    </Screen>
  );
}

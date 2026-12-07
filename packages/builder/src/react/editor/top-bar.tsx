"use client";
// Top bar: back, page title + status, content locale, devices, zoom, undo/redo, issues,
// revisions, preview, save state and the publish split button.

import * as React from "react";
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  NativeSelect,
  ToggleGroup,
  ToggleGroupItem,
} from "@vamos-ui/react";
import { useEditor, useEditorState, useSaveState } from "./context";
import { titleIn } from "./state/page-meta";
import { DEVICE_WIDTHS, type Device } from "./state/store";
import { IconAlert, IconArrowLeft, IconCheck, IconChevronDown, IconCloud, IconDesktop, IconExternal, IconHistory, IconMobile, IconRedo, IconTablet, IconUndo, IconZoomIn, IconZoomOut } from "./icons";

export function TopBar({ issueCount, errorCount, onSchedule }: { issueCount: number; errorCount: number; onSchedule: () => void }) {
  const { t, store, page, locales, defaultLocale, actions, can, session, uiLocale } = useEditor();
  const canUndo = useEditorState((s) => s.canUndo);
  const canRedo = useEditorState((s) => s.canRedo);
  const device = useEditorState((s) => s.device);
  const zoom = useEditorState((s) => s.zoom);
  const contentLocale = useEditorState((s) => s.contentLocale);
  const save = useSaveState();
  const [publishing, setPublishing] = React.useState(false);
  const title = titleIn(page.title, contentLocale, defaultLocale) || t("untitled");
  const fmtTime = (iso: string) => new Intl.DateTimeFormat(uiLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const status =
    page.status === "scheduled" && page.publishAt
      ? t("scheduledFor", { time: fmtTime(page.publishAt) })
      : page.status === "published"
        ? page.dirty || save.status === "dirty"
          ? t("statusChanged")
          : t("statusPublished")
        : t("statusDraft");
  const devices: { value: Device; label: string; Icon: typeof IconDesktop }[] = [
    { value: "desktop", label: t("desktop"), Icon: IconDesktop },
    { value: "tablet", label: `${t("tablet")} · ${DEVICE_WIDTHS.tablet}px`, Icon: IconTablet },
    { value: "mobile", label: `${t("mobile")} · ${DEVICE_WIDTHS.mobile}px`, Icon: IconMobile },
  ];
  const zoomPct = zoom === "fit" ? t("zoomFit") : `${Math.round(zoom * 100)}%`;

  const publish = async () => {
    setPublishing(true);
    try {
      await actions.publish();
    } finally {
      setPublishing(false);
    }
  };

  return (
    <header className="vbe-topbar">
      <div className="vbe-topbar-start">
        <IconButton size="sm" label={t("back")} onClick={actions.exit} tooltipSide="bottom">
          <IconArrowLeft />
        </IconButton>
        <div className="vbe-title">
          <p className="vbe-title-text" title={title}>
            {title}
          </p>
          <p className="vbe-title-status">{status}</p>
        </div>
      </div>

      <div className="vbe-topbar-center">
        {locales.length > 1 ? (
          <NativeSelect size="sm" aria-label={t("contentLocale")} className="vbe-locale" value={contentLocale} items={locales.map((l) => ({ value: l, label: l.toUpperCase() }))} onChange={(e) => store.setContentLocale(e.target.value)} />
        ) : null}
        <ToggleGroup aria-label={t("device")} size="sm" value={device} onValueChange={(v) => v && store.setDevice(v as Device)}>
          {devices.map(({ value, label, Icon }) => (
            <ToggleGroupItem key={value} value={value} aria-label={label} title={label}>
              <Icon />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="vbe-zoom" role="group" aria-label={t("zoom")}>
          <IconButton size="xs" label={t("zoomOut")} shortcut="mod+-" tooltipSide="bottom" onClick={() => store.zoomStep(-1, typeof zoom === "number" ? zoom : 1)}>
            <IconZoomOut />
          </IconButton>
          <button type="button" className="vbe-zoom-value" title={zoom === "fit" ? t("zoomActual") : t("zoomFit")} onClick={() => store.setZoom(zoom === "fit" ? 1 : "fit")}>
            {zoomPct}
          </button>
          <IconButton size="xs" label={t("zoomIn")} shortcut="mod+=" tooltipSide="bottom" onClick={() => store.zoomStep(1, typeof zoom === "number" ? zoom : 1)}>
            <IconZoomIn />
          </IconButton>
        </div>
      </div>

      <div className="vbe-topbar-end">
        <IconButton size="sm" label={t("undo")} shortcut="mod+z" tooltipSide="bottom" disabled={!canUndo || !can.write} onClick={() => store.undo()}>
          <IconUndo />
        </IconButton>
        <IconButton size="sm" label={t("redo")} shortcut="mod+shift+z" tooltipSide="bottom" disabled={!canRedo || !can.write} onClick={() => store.redo()}>
          <IconRedo />
        </IconButton>
        <span className="vbe-divider" aria-hidden />
        <Button size="sm" variant="ghost" onClick={actions.openIssues} aria-label={t("issuesCount", { count: issueCount })} className="vbe-issues-btn" data-tone={errorCount ? "danger" : issueCount ? "warning" : undefined}>
          {errorCount || issueCount ? <IconAlert /> : <IconCheck />}
          <span className="vbe-hide-narrow">{t("issues")}</span>
          {issueCount ? (
            <Badge size="sm" tone={errorCount ? "danger" : "warning"}>
              {issueCount}
            </Badge>
          ) : null}
        </Button>
        <IconButton size="sm" label={t("revisions")} tooltipSide="bottom" onClick={actions.openRevisions}>
          <IconHistory />
        </IconButton>
        <IconButton size="sm" label={t("preview")} tooltipSide="bottom" disabled={!session.features.preview} onClick={() => void actions.openPreview()}>
          <IconExternal />
        </IconButton>
        <SaveIndicator />
        {can.write ? (
          <div className="vbe-publish" role="group">
            <Button size="sm" variant="primary" loading={publishing} disabled={!can.publish || save.status === "conflict"} onClick={() => void publish()} title={can.publish ? undefined : t("noPublishPermission")}>
              {page.status === "published" ? t("update") : t("publish")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton size="sm" variant="primary" label={t("publishMenu")} disabled={!can.publish} tooltip={false}>
                  <IconChevronDown />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={onSchedule}>{t("schedule")}</DropdownMenuItem>
                {page.status === "scheduled" ? <DropdownMenuItem onSelect={() => void actions.cancelSchedule()}>{t("cancelSchedule")}</DropdownMenuItem> : null}
                {page.status === "published" ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-danger" onSelect={() => void actions.unpublish()}>
                      {t("unpublish")}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : (
          <Badge>{t("readOnly")}</Badge>
        )}
      </div>
    </header>
  );
}

function SaveIndicator() {
  const { t, actions, uiLocale } = useEditor();
  const save = useSaveState();
  const time = save.savedAt ? new Intl.DateTimeFormat(uiLocale, { timeStyle: "short" }).format(new Date(save.savedAt)) : "";
  const label =
    save.status === "saving"
      ? t("saving")
      : save.status === "dirty"
        ? t("unsaved")
        : save.status === "error"
          ? t("saveFailed")
          : save.status === "conflict"
            ? t("conflict")
            : save.savedAt
              ? t("savedAt", { time })
              : t("saved");
  return (
    <button type="button" className="vbe-save" data-status={save.status} onClick={() => void actions.save()} title={save.error?.message ?? t("save")} aria-live="polite">
      {save.status === "error" || save.status === "conflict" ? <IconAlert /> : save.status === "dirty" ? <span className="vbe-dot" aria-hidden /> : <IconCloud />}
      <span className="vbe-hide-narrow">{label}</span>
    </button>
  );
}

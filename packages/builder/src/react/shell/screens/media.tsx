"use client";
// Media library: the kit's MediaLibrary (grid/list, drag-and-drop upload with progress, alt text
// editing with autosave, usage, delete) over the site's own storage.

import * as React from "react";
import { EmptyState } from "@vamos-ui/react";
import { MediaLibrary, type MediaLibraryHandle } from "@vamos-ui/react/media";
import { useAdmin } from "../context";
import { Screen, ScreenHeader } from "../feedback";
import { IconMedia } from "../icons";

export function MediaScreen() {
  const { m, media, can, query, navigate, href, session } = useAdmin();
  const handle = React.useRef<MediaLibraryHandle>(null);
  const wantsUpload = query.get("upload") === "1";

  React.useEffect(() => {
    if (!wantsUpload || !media) return;
    const t = setTimeout(() => handle.current?.openFileDialog(), 50);
    navigate(href("media"), { replace: true });
    return () => clearTimeout(t);
  }, [wantsUpload, media, navigate, href]);

  return (
    <Screen wide>
      <ScreenHeader title={m.media.title} description={m.media.description} />
      {!session.features.media || !media ? (
        <EmptyState icon={<IconMedia />} title={m.media.notConfiguredTitle} description={m.media.notConfiguredText} />
      ) : (
        <MediaLibrary adapter={media} selection="none" detailsPanel="side" readOnly={!can("media.write")} handleRef={handle} height="min(70vh, 48rem)" />
      )}
    </Screen>
  );
}

// The page editor (Elementor-style canvas). Owned by the editor work package; the shell mounts it
// at `{basePath}/pages/:id/edit`. The props below are the contract — keep them stable.
import type * as React from "react";
import type { BlockRegistry } from "@vamos-ui/react/blocks/schema";
import type { AdminClient, SessionInfo } from "../../api/client";

export interface PageEditorProps {
  pageId: string;
  client: AdminClient;
  session: SessionInfo;
  /** Same registry the public site renders with (components included). */
  registry: BlockRegistry;
  locale: string;
  /** Leave the editor (back to the pages list). */
  onExit: () => void;
  /** Framework bindings for the canvas (`{ Image, Link }`), same as the site's renderer. */
  components?: Record<string, React.ComponentType<any>>;
}

export { PageEditor } from "./page-editor";

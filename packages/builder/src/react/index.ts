// Public API of @vamos-ui/builder/react — the admin UI: shell (routing, login, screens) and the
// page editor. Client components; import "@vamos-ui/builder/react/styles.css" once.
export type { AdminScreen, AdminScreenProps, AdminUiExtension } from "./shell/extension";
export { PageEditor, type PageEditorProps } from "./editor";
export * from "./shell";

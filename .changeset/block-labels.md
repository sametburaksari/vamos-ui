---
"@vamos-ui/react": minor
"@vamos-ui/builder": minor
---

`BlockNode.label`: an optional, editor-only block name (max 80 characters). Backward compatible: older docs need no change and renderers ignore it; the block editor's ProseMirror conversion keeps it. In `@vamos-ui/builder`, the new `setLabel` doc op backs the navigator's Rename, which now works for every block (it no longer writes a layout box's accessible-name `label` prop).

---
"@vamos-ui/react": minor
"@vamos-ui/builder": patch
---

`SchemaForm`: a `widgets.image` widget now edits every `f.image()` field, including images nested in groups and lists (gallery items, team members, testimonials); without one, images are still edited as a group. The page editor's media picker uses it, so nested images get the picker like top-level ones.

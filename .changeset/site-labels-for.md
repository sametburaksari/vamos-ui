---
"@vamos-ui/react": minor
"@vamos-ui/builder": patch
---

New `siteLabelsFor(locale)`: every built-in string of the site blocks in one language, picked per block type. `renderDoc` and `BlockRenderer` accept it as `labels`. The page editor's canvas now uses it, so a page edited in Turkish, German, French, Spanish or Arabic shows the same built-in strings as the published page.

The admin's setup and sign-in screens open in the browser's language (English or Turkish). The editor's panel tabs show their full names instead of overflowing the panel.

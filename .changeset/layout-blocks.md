---
"@vamos-ui/react": minor
---

Layout and widget blocks for page builders: a container (stack, row or grid with columns per container width, gap, alignment, width, minimum height, per-box theme), a columns preset with columns, and widgets — button, image, spacer, video and map (load on click), icon list, icon box, tabs, accordion, counter, progress bars, testimonial and social icons — with inspector labels, Turkish strings and lint rules (empty containers, more than four columns, missing alt text, unsourced figures). An HTML embed block is available only when a site turns it on, and its markup is always sanitized (`sanitizeHtml`). The renderer now validates every nested block on its own, enforces each slot's allowed blocks and limits, passes nesting depth to components and marks nested blocks for selection in edit mode.

---
"@vamos-ui/react": patch
---

`useCart().checkout()` now returns `{ ok: false, error: "out-of-stock", shortages }` when the checkout answers 409 because stock ran out (with `inventory`), instead of reporting a network error.

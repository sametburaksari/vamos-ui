---
"@vamos-ui/builder": minor
---

Maintenance mode at the HTTP level: `maintenanceGate()` decides whether a request gets the maintenance page (admin paths, signed-in editors, valid preview links and exempt paths pass), and `maintenanceResponse()` / `maintenanceHeaders()` answer `503 Service Unavailable` with `Retry-After` and `Cache-Control: no-store`. `resolvePage` maintenance results now carry `retryAfter` (option `retryAfter`, default one hour).

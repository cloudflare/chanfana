---
"chanfana": patch
---

Fix Hono routes with an optional path parameter, like `/posts/:page?`, rejecting requests that leave it out with `400` and `expected object, received null`. `.optional()` and `.default()` in `request.params` now apply, as they already do with itty-router.

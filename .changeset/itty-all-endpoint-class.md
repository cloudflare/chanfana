---
"chanfana": patch
---

Fix `all()` on `fromIttyRouter()` with an `OpenAPIRoute` class, which failed every request with `Class constructor ... cannot be invoked without 'new'`. The endpoint now runs for every HTTP method. As with `fromHono()`, routes registered with `all()` are not added to the OpenAPI schema.

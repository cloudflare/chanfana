---
"chanfana": patch
---

Fix the documented paths of nested Hono routers that have their own base path. The mount path was left out, so a child using `basePath("/users")` mounted with `app.route("/v1", child)` was documented at `/users/...` while it was served at `/v1/users/...`.

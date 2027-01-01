---
"chanfana": patch
---

Run the project's `wrangler` directly in the `chanfana` CLI instead of through `npx`. This fixes `spawn npx ENOENT` on Windows, and on Ubuntu `wrangler` no longer keeps running after the command. If `wrangler` is not installed in the project, the CLI still uses `npx`.

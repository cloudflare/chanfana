---
"chanfana": patch
---

Fix `/openapi.json` and `/openapi.yaml` returning a `500` when a schema contains a BigInt value, like `z.bigint().default(5n)`. BigInt values are now documented as decimal strings, matching the `string` type that `z.bigint()` is documented with.

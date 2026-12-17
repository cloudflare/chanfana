---
"chanfana": patch
---

Improve Zod v4 tree-shaking by switching runtime `src/` imports to `import * as z from "zod"` and passing `{ ZodType: z.ZodType }` to `extendZodWithOpenApi()`.

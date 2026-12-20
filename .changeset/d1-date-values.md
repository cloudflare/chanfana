---
"chanfana": patch
---

Bind `Date` values as ISO-8601 strings in the D1 endpoints. SQLite has no date type and D1 rejects objects, so a model with a `z.date()` or `z.coerce.date()` field failed with a 500 on create and update, and a list filtered on a date field failed with `D1_TYPE_ERROR: Type 'object' not supported for value`.

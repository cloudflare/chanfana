---
"chanfana": patch
---

Fix `D1ListEndpoint` returning no rows when a nullable field is filtered with an empty query parameter (for example `?parent_id=`), or when `before()` adds a filter whose value is `null`. The filter now matches the rows where the column is `NULL`.

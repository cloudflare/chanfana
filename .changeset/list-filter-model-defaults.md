---
"chanfana": patch
---

Fix `ListEndpoint` and `D1ListEndpoint` filtering by a model field's `.default()` value when the query parameter is not sent. Listing without a filter now returns every row.

---
"chanfana": patch
---

Split a comma-joined header value into array items when the array element type cannot contain a comma (`number`, `boolean`, `bigint`, `date`), so `z.array(z.number())` accepts repeated headers, which the Fetch API joins as `1, 2`. `z.array(z.string())` is not split, because a string item may contain a comma. Query and path parameters are unchanged: a comma there is ordinary data.

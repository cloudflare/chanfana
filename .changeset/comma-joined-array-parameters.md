---
"chanfana": patch
---

Split a comma-joined header value into array items when the array element type cannot contain a comma (`number`, `boolean`, `bigint`), so `z.array(z.number())` accepts repeated headers, which the Fetch API joins as `1, 2`. `z.array(z.string())` and `z.array(z.date())` are not split, because an item of either type may contain a comma: a string value like `Doe, John`, and a valid HTTP-date like `Wed, 21 Oct 2015 07:28:00 GMT`. Query and path parameters are unchanged: a comma there is ordinary data.

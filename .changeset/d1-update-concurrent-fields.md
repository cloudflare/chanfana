---
"chanfana": patch
---

Fix `D1UpdateEndpoint` writing back every column of the row it read, which undid a concurrent update to other fields. It now leaves out the fields that neither the request nor `before()` changed.

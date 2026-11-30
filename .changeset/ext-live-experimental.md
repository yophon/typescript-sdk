---
'@modelcontextprotocol/server': minor
---

Return a `MissingRequiredClientCapabilityError` thrown by a tool as a `-32021` protocol error instead of an `isError` result, as the 2026-07-28 spec requires. Add `@modelcontextprotocol/server/ext/live`, an experimental server side for the third-party live sessions extension (`io.github.yophon/live`).

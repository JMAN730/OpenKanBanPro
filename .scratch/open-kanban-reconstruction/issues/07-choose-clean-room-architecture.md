# Choose the clean-room architecture

Type: grilling
Status: resolved
Assignee: codex
Blocked by: 02, 03, 04, 05, 06, 13

## Question

Which desktop stack, module boundaries, persistence APIs, security model, and platform abstractions best satisfy the recovered compatibility requirements while remaining maintainable and secure?

## Answer

The self-grilled decision is recorded in the independently authored
[Open Kanban clean-room architecture](../../../outputs/clean-room-architecture.md)
and [architecture decision record](../../../docs/adr/0001-use-capability-scoped-project-and-session-engines.md).

Open Kanban uses Electron, React, TypeScript, and a direct compatible
version-8 Project codec. A three-entry capability-scoped `ProjectEngine`
serves Electron main and the companion CLI; a separate `SessionEngine` owns
PTY traffic. The sandboxed renderer receives immutable snapshots and semantic
notices through a frozen, schema-validated bridge. Trusted build-time catalogs
extend views, exports, runtimes, and formats without executing Project code.

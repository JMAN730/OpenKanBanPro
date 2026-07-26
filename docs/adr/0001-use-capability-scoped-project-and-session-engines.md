# Use capability-scoped Project and Session engines

Open Kanban uses a three-entry `ProjectEngine` (`open`, `perform`, `observe`)
and a separate `SessionEngine` behind Electron main. This preserves portable
version-8 Project files while preventing renderer paths or raw process
arguments from becoming authority; trusted catalogs provide extensibility
without making Project folders executable.

## Considered options

A monolithic Electron module would simplify scaffolding but mix privilege and
domain behavior. A universal plugin kernel would maximize flexibility but
create an unsafe, shallow interface. Entity repositories would make common
renderer and CLI flows chatty and push cross-record correctness into callers.

## Consequences

All domain changes cross one typed Project seam, PTY traffic uses its own
bounded lane, and format/view/export/runtime extensions are trusted build-time
contributions. The implementation must maintain capability binding, runtime
schemas, transaction recovery, and extension bags for compatible round trips.


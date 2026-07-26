# Open Kanban clean-room architecture

Status: Adopted by *Choose the clean-room architecture*.

This document defines the independently authored architecture for the Open
Kanban desktop application. It implements the compatibility and security
contracts in this repository without reusing recovered source, branding,
assets, or translations.

## Decisions

| Area | Decision |
|---|---|
| Product identity | Ship as **Open Kanban**, application ID `org.openkanban.desktop`, URL scheme `openkanban://`, and companion command `open-kanban`. |
| Desktop stack | Electron 43, React 19, TypeScript 6, and Vite 8. |
| Packaging | Electron Forge with ASAR integrity, hardened Electron fuses, Windows Squirrel artifacts, and macOS ZIP/DMG artifacts. |
| Project format | Read and write the compatible version-8 Project format directly. Pure, idempotent migrations upgrade versions 6 and 7. Unknown safe fields are retained in extension bags. |
| Canonical model | Human-readable Project files remain authoritative. Activity Entries and audit receipts are records, not an event-sourced write model. |
| Public seam | A deep `ProjectEngine` module with three entry points: `open`, `perform`, and `observe`. |
| PTY seam | A separate `SessionEngine` module owns high-volume terminal streams, child processes, Session persistence, and recovery. |
| Renderer state | Immutable initial snapshots plus monotonic deltas, consumed through `useSyncExternalStore`; views never perform filesystem work or domain joins. |
| Privilege model | Electron main owns filesystem, watchers, dialogs, search indexing, export sinks, PTYs, updater, and OS integration. Preload exposes a frozen, schema-validated capability bridge. |
| Extension model | Trusted build-time catalogs for views, exporters, runtime adapters, and Project format codecs. Project files are data and can never load executable extensions. |
| Testing seams | `ProjectEngine`, `SessionEngine`, the typed IPC bridge, the companion CLI process, and accessible renderer workflows. |

## Module and process layout

```text
src/
  core/
    project-engine/      # public ProjectEngine seam
    model/               # domain types and runtime schemas
    formats/             # compatible codecs and migrations
    exports/             # deterministic export projections
    search/              # incremental Project index
  desktop/
    main/                # capability host and privileged adapters
    preload/             # frozen, typed bridge
    renderer/            # React application and trusted view catalog
    sessions/            # public SessionEngine seam
  cli/                   # open-kanban adapter over ProjectEngine
```

`core` imports neither Electron nor React. The CLI and Electron main use the
same Project implementation. The renderer is a caller, not a second domain
implementation.

## ProjectEngine interface

```ts
interface ProjectEngine {
  open(input: OpenProject): Promise<OpenedProject>;

  perform<I extends ProjectIntent>(
    capability: ProjectCapability,
    intent: I,
  ): Promise<ProjectOutcome<I>>;

  observe(
    capability: ProjectCapability,
    after: ProjectCursor,
    signal: AbortSignal,
  ): AsyncIterable<ProjectNotice>;
}
```

`ProjectCapability` is opaque, sender-bound, and minted only after Electron
main or the local CLI canonicalizes an approved Project root. Renderer calls
never contain a filesystem path. `ProjectIntent` is a closed discriminated
union of semantic queries and commands; it contains no generic CRUD or
filesystem operations.

### Interface invariants

- Project open is all-or-abort. An unreadable canonical Ticket never produces
  a partial Board.
- Migrations are pure, deterministic, idempotent, backed up before commit, and
  written once through the atomic writer.
- Each successful mutation produces a monotonic revision and a semantic
  notice only after durable canonical writes.
- Mutation request IDs are idempotency keys.
- Writes validate input, acquire Leases in lexical resource order, compare
  expected hashes immediately before mutation, write same-directory temporary
  files, rename atomically, update reciprocal records, and append redacted
  audit receipts.
- Stale Ticket writes preserve both versions as a Conflict; they never
  overwrite silently.
- Canonical state, derived projections, machine-local coordination, and trash
  remain separate persistence classes.
- Common mutations touch only affected records. Rebalance and bulk cleanup are
  explicitly linear in the affected collection.
- Expected failures are typed outcomes with safe details and correlation IDs.
  Absolute paths, stacks, content, command arguments, and environment values
  never cross into renderer errors.

## SessionEngine interface

PTY byte streams have materially different performance and threat properties,
so they do not travel through `ProjectEngine.perform`.

```ts
interface SessionEngine {
  launch(project: ProjectCapability, intent: LaunchIntent):
    Promise<SessionOutcome<SessionHandle>>;
  attach(handle: SessionHandle, sink: TerminalSink):
    Promise<SessionOutcome<TerminalSnapshot>>;
  control(handle: SessionHandle, action: SessionControl):
    Promise<SessionOutcome<void>>;
}
```

`LaunchIntent` selects a trusted runtime, Member, Ticket, or explicitly
confirmed plain shell. It cannot contain raw executable paths, arguments,
working directories, or environment variables. Main resolves those values
from a trusted runtime catalog. Project-defined probes and custom commands
require a local operator grant keyed to the canonical Project identity and
configuration hash. Opening a Project never executes or probes them.

Terminal output uses a sequenced `MessagePort` lane with bounded replay and
backpressure. Control requests remain on schema-validated request/response
IPC. Attach is established before output replay so startup bytes are not lost.

## Persistence and recovery

The compatible version-8 codec maps disk records to a normalized internal
model while retaining safe unknown fields for lossless round trips. The
Project writer owns:

1. runtime and domain validation;
2. resource-scoped serialization;
3. Lease and optimistic-concurrency checks;
4. a recoverable multi-file transaction journal;
5. same-directory temporary writes and atomic rename;
6. reciprocal-link, trash, projection, Activity Entry, and audit updates;
7. watcher echo suppression and ordered notice publication.

Derived files can always be regenerated. Machine-local records never decide
canonical truth. Migration and interrupted-write recovery always preserve the
original bytes until the replacement is fully verified.

## Trusted catalogs

- **Views** are renderer-only lazy modules over read-only selections and
  semantic commands. Board, List, Calendar, Notes, Gantt, Team, and Graph
  share pure filtering, grouping, scheduling, and relationship projections.
- **Exporters** consume an immutable revision-pinned snapshot and emit
  progress plus artifacts. Only a dialog-minted save grant connects an
  artifact to a filesystem sink. PDF receives an owned document model, never
  arbitrary renderer HTML.
- **Runtime adapters** hide executable detection, argument compilation,
  version probes, resume flags, and capture rules. Detection uses `execFile`
  without a shell, with NUL rejection, timeouts, and bounded output.
- **Format codecs** probe, decode, encode, and migrate Project formats. No
  Project-loaded JavaScript is permitted.

## Electron security model

- Every renderer uses `sandbox: true`, `contextIsolation: true`, and
  `nodeIntegration: false`.
- Production content is served from a privileged custom application scheme,
  not `file://`.
- The preload exposes neither `ipcRenderer` nor a generic send/invoke method.
  Main and preload use one versioned contract, runtime validation, fixed
  channels, payload limits, sender-origin checks, and sender-bound
  capabilities.
- Navigation and window creation are denied by default. Only approved
  `https:`, `http:`, and `mailto:` URLs may be handed to the OS.
- There are no renderer-visible generic filesystem methods. Purpose-built
  operations resolve real paths and enforce canonical Project containment,
  including symlink and junction escape checks.
- Attachment and asset names are sanitized basenames with extension, type,
  and size limits. The asset scheme authorizes by canonical containment.
- Markdown, Mermaid, SVG, and Lottie content are untrusted and rendered under
  a restrictive CSP with explicit sanitization.
- Persisted Session environment uses deny-wins secret redaction. Weakening the
  policy requires an out-of-Project operator acknowledgement.
- Transcripts are classified as sensitive, remain machine-local, are excluded
  from version control and supported cloud sync, and are replayed only by an
  explicit recovery action.
- Packaged binaries disable `ELECTRON_RUN_AS_NODE`, Node options, CLI
  inspection, and unnecessary `file://` privileges; cookie encryption, ASAR
  integrity validation, and ASAR-only loading are enabled.
- Updates are disabled unless an explicitly configured Open Kanban update
  origin and signing policy are present. Downgrades are never automatic.

## Platform abstractions

Windows and macOS adapters cover dialogs, filesystem reveal, notifications,
terminal backends, signing, and update verification. Spotlight is a no-op
adapter outside macOS. Widgets expose a support result and fail closed on
unsupported hosts. Linux can use the same seams later without weakening the
v1 Windows/macOS acceptance bar.

## Performance contract

- Project files load with bounded parallelism and a configurable 10-second
  cloud-file timeout.
- The renderer receives one initial normalized snapshot and incremental
  revisioned notices; selectors isolate rerenders.
- Search, graph/Gantt projections, ZIP generation, and large exports are
  cancellable and yield or run off the renderer thread.
- Search indexing is incremental and bounded; feeds, caches, transcript replay,
  and terminal buffers have explicit caps.
- Resource-specific mutation queues permit unrelated writes to proceed without
  sacrificing per-resource ordering.

## Rejected shapes

- A monolithic Electron module was rejected because it would mix domain rules,
  React state, filesystem authority, and process execution.
- One generic plugin interface was rejected because it would create an
  omnipotent extension seam and make Project folders executable.
- Dozens of entity repositories and IPC handlers were rejected because callers
  would need to coordinate transactions, authorization, and joins themselves.
- Event sourcing was rejected because portable human-readable Project files
  are already the canonical write model.


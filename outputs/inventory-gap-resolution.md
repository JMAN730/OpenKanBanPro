# Carbon-copy inventory gap resolution

Status: Adopted for v1 by *Close carbon-copy inventory gaps*.

Scope: This document closes the product-behavior gaps left by the
[inventory](./product-behavior-inventory.md), the
[v1 parity boundary](./v1-parity-boundary.md), and the
[compatibility corpus](./compatibility-corpus.md). It specifies observable
replacement behavior; it is not an implementation design and is not legal advice.

## Evidence and clean-room posture

The decisions start from the independently authored outputs above and the
[project format](./project-file-format-spec.md). Targeted structural inspection of
the quarantined recovered bundle was used only where those outputs could not answer
the question:

- renderer composition established the Notes-to-Ticket relationship, the seven
  runnable views, the two archive entry layouts, Notes-only zen dispatch, and
  in-memory undo limits;
- the privileged widget service established the platform gate;
- package metadata and localization key paths established that a companion CLI was
  declared but not present and that icon auto-suggest copy had no runnable consumer.

No recovered source text, UI copy, assets, screenshots, translations, or fixture
bytes are reproduced here or in the corpus. All prose and fixtures are independently
authored.

## Decision summary

| Gap | v1 decision | Classification |
|---|---|---|
| Notes model | Notes is a projection and editor over ordinary Tickets; there is no Note entity or Note file format. | **IN, locked** |
| Table view | No runnable Table component, route, menu entry, or default shortcut was found. Do not invent one for v1. | **DEFERRED** |
| Project exports | Markdown bundle and Obsidian vault are ZIPs with the layouts below. JSON snapshot is a direct JSON file, not a ZIP. | **IN, locked** |
| Companion CLI | Ship the command grammar and machine-readable contract below under the original product name selected by the foundation work. | **IN, locked** |
| Icon auto-suggest | Ship manual bundled-library search only. Do not expose auto-suggest and make no suggestion-network request. | Manual picker **IN**; local auto-suggest **DEFERRED**; vendor network **OUT** |
| Widgets | The v1 widget is macOS-only. Windows and Linux return unsupported. | macOS **IN**; other OS widgets **DEFERRED** |
| Zen | Zen is an ephemeral Notes-only editor mode with the precise scope below. | **IN, locked** |
| Undo/redo | Application history is 50 entries; editor history is 100 groups with a 500 ms grouping window. | **IN, locked** |

## 1. Notes is a Ticket projection

“Note” is a view noun, not a persisted domain type.

- The Notes view consumes the same filtered Ticket collection as the other views.
  Opening or editing a note reads and writes that Ticket's title, Markdown body,
  attachments, status, tags, dates, priority, links, and other existing fields.
- Creating from Notes creates an ordinary Ticket in the configured Notes default
  Column when that Column still exists; otherwise it uses the first Column by
  ascending `order`. It does not add a discriminator or create a `notes/` path.
- Deleting from Notes performs the normal 30-day Ticket soft-delete. Locks,
  optimistic concurrency, Conflicts, audit behavior, and undo are identical to
  Ticket operations elsewhere.
- Notes search is case-insensitive over title and body. The v1 sidebar supports
  status grouping, first-tag grouping (including an untagged group), and ungrouped
  display. Sorting supports title, creation date, priority, and due date in both
  directions.
- Global Ticket filters apply. Consequently, an edit made in Notes is immediately
  visible on Board/List and an edit made elsewhere is immediately visible in Notes.

Security contract: Notes gets no alternate write path. Markdown remains untrusted,
attachments remain confined to `attachments/<ticket-id>/`, and read-only/Conflict
states may not be bypassed by the Notes editor.

Corpus lock:
[`notes-ticket-projection.jsonl`](./compatibility-corpus/fixtures/traces/notes-ticket-projection.jsonl).

## 2. Table does not ship in v1

The runnable view registry, render branches, native menu, and shortcut registry
contain Board, List, Calendar, Notes, Gantt, Team, and relationship graph, but no
Table implementation. Table-related localization residue is insufficient evidence
of a shipped workflow.

For v1:

- `table` is not a selectable/default view identifier and is not shown in menus,
  settings, or shortcut binding UI;
- an unknown persisted default view falls back to Board without mutating canonical
  Project data;
- release notes list Table as DEFERRED, not OUT.

A post-v1 Table feature needs a separately designed interaction contract and
synthetic fixtures; localization residue alone must not determine it.

## 3. Project export containers and layouts

### 3.1 Markdown bundle ZIP

For the selected Ticket scope, the archive entry set is:

```text
index.md
tickets/<ticket-id>.md
board.json                              # only when Board metadata is selected
comments.json                           # only when comments are selected and nonempty
attachments/<ticket-id>/<safe-name>     # only when attachments are selected
```

`index.md` groups links by Board Column. Ticket files are portable Markdown with
YAML frontmatter. `comments.json` is one root object keyed by Ticket ID. Attachment
bookkeeping files (`comments.json` and `activity.jsonl`) are never copied as user
attachments.

### 3.2 Obsidian vault ZIP

Each selected Ticket gets one Markdown note:

```text
Epics/<epic-slug>/<ticket-id>-<title-slug>.md       # valid epic wins
Sprints/<sprint-slug>/<ticket-id>-<title-slug>.md   # otherwise valid sprint
Tickets/<ticket-id>-<title-slug>.md                 # otherwise
Epics/<epic-slug>/_index.md                         # each nonempty epic
Sprints/<sprint-slug>/_index.md                     # each nonempty sprint
attachments/<ticket-id>/<safe-name>                 # when selected
```

A Ticket may be linked from both its epic and sprint index even though its note has
one location. Links become vault links, comments are embedded into the owning note,
and attachment embeds use the full vault-relative attachment path so duplicate
basenames cannot resolve to the wrong Ticket. The export does not inject a
`.obsidian/` configuration directory.

### 3.3 JSON snapshot is not an archive

The JSON snapshot is saved directly as one UTF-8 `.json` document. It is not wrapped
in a ZIP. Optional Board metadata, comments, Activity Entries, and redacted profile
records are top-level snapshot sections when selected.

### 3.4 Archive invariants and hardening

- Entry names use `/`, Unicode NFC, safe path segments, and deterministic collision
  suffixes. Absolute paths, drive/UNC prefixes, `.`/`..`, NUL, backslashes, empty
  segments, and segments over 255 UTF-8 bytes are rejected.
- Attachment source paths are canonicalized beneath the owning Ticket attachment
  directory. Symlinks, junctions, special files, and source/manifest filename
  mismatches are rejected rather than followed.
- The v1 default caps are 10,000 entries, 100 MiB per entry, 1 GiB uncompressed in
  total, and 1,024 UTF-8 bytes per complete entry path. Exceeding a cap fails the
  export before publishing a partial destination.
- ZIP output is streamed to a dialog-selected temporary sibling and atomically
  renamed. Cancellation removes the temporary file. No full-archive renderer
  `ArrayBuffer` is required.
- Archive entry order and ZIP timestamps are not compatibility surfaces. Tests
  compare a normalized entry set and synthetic contents, with generated timestamps
  normalized, rather than a proprietary or byte-for-byte ZIP hash.

Synthetic layout goldens:
[Markdown bundle](./compatibility-corpus/fixtures/exports/markdown-bundle.layout.json)
and
[Obsidian vault](./compatibility-corpus/fixtures/exports/obsidian-vault.layout.json).

## 4. Companion CLI v1 surface

The recovered package declares a companion executable but does not contain its
binary, so exact reference parsing cannot be recovered. V1 therefore locks an
independently designed grammar instead of guessing. In corpus traces,
`$OPEN_KANBAN_CLI` means the original executable name selected by the foundation
ticket; the upstream executable name and branding remain OUT.

```text
$OPEN_KANBAN_CLI [--project <dir>] [--json] [--no-color] <command>

agents detect
agents doctor
agents list
agents init-folder [--force]
leases list
leases release <resource> [--yes]
machines list
sync detect
sync status
sync apply
ticket assign <ticket-selector> (--member <member-selector> | --clear)
```

All command levels also accept `--help`; the root accepts `--version`.

Behavioral contract:

- `--project` defaults to the current directory, which must itself be an initialized
  Project. Paths are canonicalized; the CLI does not silently initialize or search
  parent directories.
- Read commands never mutate. `agents init-folder --force` may replace only files
  carrying this implementation's generated-file marker; it refuses authored files,
  symlinks, and partial collision sets. `leases release` prompts on a TTY and
  requires `--yes` when noninteractive. Assignment `--clear` removes the assignee
  and is mutually exclusive with `--member`.
- Ticket and Member selectors resolve an exact ID first, then one unique
  case-insensitive normalized title/name. Zero matches is not-found; multiple
  matches is ambiguous and performs no write.
- Assignment and other mutations use the same authorization, Lease, expected
  revision, atomic write, Conflict, and audit path as the desktop application.
  Project content cannot introduce executable commands or shell interpolation.
- `--json` writes exactly one versioned JSON envelope to stdout and disables color
  and prompts. Human diagnostics go to stderr in text mode. Neither mode emits
  Ticket bodies, mandates, environment values, credentials, or absolute paths
  unless a command's documented result requires that path.

Stable exit codes:

| Code | Meaning |
|---:|---|
| 0 | success |
| 1 | internal or operational I/O/runtime failure |
| 2 | usage or input validation error |
| 3 | Project/resource not found |
| 4 | domain validation error, including an ambiguous selector |
| 5 | Lease busy, stale revision, or Conflict |
| 6 | permission or authorization denied |
| 130 | operator cancellation |

Corpus lock:
[`companion-cli-v1.jsonl`](./compatibility-corpus/fixtures/traces/companion-cli-v1.jsonl).

## 5. Icon suggestion is absent and network-silent

Only localization residue was found for auto-suggest; no renderer consumer,
privileged handler, or suggestion provider was observable. V1 therefore does not
invent or contact one.

- The manual built-in-library, emoji, recent, color, search, and custom-upload
  picker remains IN.
- Auto-suggest controls are absent. Opening/searching the picker and bulk icon
  editing produce zero suggestion-related network requests.
- A local deterministic suggestion engine may be designed post-v1, but is DEFERRED
  and must be opt-in, explainable, licensed from fresh sources, and covered by a
  separate corpus change.
- Vendor endpoints, remote inference, telemetry, and sending Ticket title/body/tags
  off-device for icon selection are OUT.

Corpus lock:
[`icon-suggestion-no-network.jsonl`](./compatibility-corpus/fixtures/traces/icon-suggestion-no-network.jsonl).

## 6. Widget platform matrix

The reference integration is a macOS WidgetKit bridge. V1 support is:

| Runtime | `isSupported` | UI |
|---|---:|---|
| Packaged/signed macOS build with the project's own verified widget extension and App Group entitlement | `true` | Widget settings and manual sync available |
| macOS development/mispackaged build without that capability | `false` | Unavailable explanation; no filesystem polling |
| Windows | `false` | Widget settings hidden/unavailable |
| Linux | `false` | Widget settings hidden/unavailable |

Windows widgets and Linux widgets remain DEFERRED. The replacement must use its own
application group and signed helper identity, never the upstream identifiers.
Widget action files are untrusted IPC: enforce a closed schema, size/entry caps,
allowed action kinds, Ticket/Column ID validation, replay IDs, authorization,
Lease/CAS checks, and atomic consume/clear. Invalid actions are quarantined and
cannot become generic file or command operations.

Corpus lock:
[`widget-platform-gate.jsonl`](./compatibility-corpus/fixtures/traces/widget-platform-gate.jsonl).

## 7. Zen and undo precision

### 7.1 Zen

Static evidence shows the reference shortcut is accepted only in Notes and toggles
an ephemeral flag, but no compiled renderer consumes that flag; the released
1.1.51 layout therefore appears unchanged. Because the adopted parity boundary
still classifies Zen as IN, v1 completes the intended Notes focus mode with this
explicit, independently designed behavior instead of pretending the reference
no-op was a finished feature:

- Zen can be entered only while Notes is active. The shortcut is not consumed in
  other views.
- Entering hides global header/view chrome and the Notes list sidebar, expands the
  active editor, and preserves editor selection, scroll position, and unsaved state.
- The note title, formatting toolbar, save state, read-only/Lease/Conflict
  indicators, modal overlays, notifications/toasts, and a keyboard-accessible
  “exit zen” control remain visible. Security and data-loss warnings are never
  suppressed for visual minimalism.
- Changing view, closing/reloading the Project, or invoking zen again exits. The
  flag starts false and is not persisted.

Exact animation curves and pixel dimensions are not parity requirements.

### 7.2 Undo/redo

- The application mutation history holds the newest **50** entries, in memory, for
  the currently loaded Project. Opening, closing, switching, or reloading a Project
  clears both stacks.
- Undo/redo is LIFO. A fresh mutation clears redo. Application entries cover the
  inventoried Ticket, bulk, Column-removal, and subtask-conversion operations.
- A focused text input/editor receives text undo. Otherwise the application history
  receives the command.
- Rich-text history holds **100** change groups; adjacent editor transactions within
  **500 ms** form one group.
- Every application undo/redo revalidates authorization, current revision, path
  confinement, and Lease state. A stale action may produce a Conflict but may never
  clobber a newer external write. Non-retryable stale entries are discarded with a
  user-visible diagnostic.

Corpus lock:
[`zen-undo-precision.jsonl`](./compatibility-corpus/fixtures/traces/zen-undo-precision.jsonl).

## 8. What remains DEFERRED after v1

The open inventory list is now reduced to:

1. a newly designed Table view;
2. a local icon auto-suggestion engine;
3. Windows/Linux widget implementations;
4. pixel-level renderer physics such as drag easing, animation curves, and
   platform-specific focus timing.

These are explicit non-promises, not silent omissions. Notes persistence, archive
layouts, the replacement CLI grammar, macOS widget support, zen scope, and undo
depth are no longer deferred gaps.

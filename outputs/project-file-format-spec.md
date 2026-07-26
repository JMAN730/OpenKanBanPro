# Kanban Pro 1.1.51 project-format compatibility specification

## Scope

This independently written specification records persistence behavior observed
in the recovered application. It is for a clean-room open-source
implementation; it does not reproduce source code, branding, or proprietary
assets. “Confirmed” details are enforced by recovered persistence or validation
logic. “Conventional” payloads are consumed consistently but not fully
validated. “Opaque” records are passed through and require fixture-based
follow-up before freezing a public schema.

## Persistence classes

The clone must distinguish:

- **Canonical shared state:** board, tickets, attachments, comments, activity,
  members, skills, profiles, runtime registry, conflicts, and audit history.
- **Derived projections:** `MAPPING.md`, root agent instructions, and generated
  team dossiers. These are replaceable.
- **Machine-local coordination:** sessions, machines, heartbeats, leases,
  locks, caches, and runtime preferences. These must not become authorities for
  canonical state.
- **Recoverable deletion state:** `.kanban/trash/`, retained temporarily.

## Project tree

```text
<project>/
  .kanban/
    board.json
    profiles.json
    profiles/<profile-id>.json
    profiles/.migrated
    agents.yaml
    agents.yaml.quarantine.log
    audit.ndjson
    notifications.json
    due-date-notif-prefs.json
    widget-prefs.json
    assets/<generated-name>
    assets/icons/manifest.json
    assets/icons/<icon-id>.<extension>
    team/members/<member-id>.md
    conflicts/<conflict-id>.md
    conflicts/archive/<conflict-id>.md
    trash/<ticket-id>/<ticket-id>.md
    trash/<ticket-id>/attachments/...
    trash/<ticket-id>/meta.json
    sessions/<session-id>/{meta.json,state.json,transcript.log,events.ndjson}
    sessions/<session-id>/transcript.log.<n>.gz
    sessions/_archive/<session-id>/...
    machines/<machine-id>.json
    leases/<resource>.json
    heartbeats/<session-id>.json
    locks/<ticket-id>.lock
    .cache/...
  tickets/<ticket-id>.md
  attachments/<ticket-id>/<binary-file>
  attachments/<ticket-id>/comments.json
  attachments/<ticket-id>/activity.jsonl
  attachments/avatars/...
  skills/<skill-id>/SKILL.md
  team/<member-slug>.md
  README.md
  CLAUDE.md
  AGENTS.md
  MAPPING.md
  .github/copilot-instructions.md
```

Optional missing directories mean empty collections.

## Board

`.kanban/board.json` is canonical JSON. The current reader migrates through
version 8. Its normalized root contains:

- `version`, currently `8`
- `columns`: `{ id, name, order, color? }[]`
- `tagColors`: tag-to-color map
- `fieldDefinitions`
- `displaySettings`
- `sprints`
- `epics`
- `ganttConfig`

Default columns are `col_backlog`, `col_todo`, `col_doing`, and `col_done`,
ordered zero through three.

A field definition contains `id`, `yamlKey`, `name`, `dataType`, `builtIn`,
`order`, `visible`, and `showOnCard`, plus optional `options`, `defaultValue`,
`linkProfiles`, and `scope`. Built-ins are priority, type, assignee, start date,
due date, and tags. Priorities are `none`, `low`, `medium`, `high`, and
`critical`; types are `task`, `bug`, `feature`, `story`, and `spike`.

A sprint is `{ id, name, startDate, endDate, color, created }`. An epic is
`{ id, name, color, description, targetDate, icon, iconColor, created }`.
Ticket `sprint` and `epic` values are foreign keys.

`ganttConfig.scheduleMode` is `field_mapping` or `sprint`. Field mapping uses
`startFieldYamlKey` and `endFieldYamlKey`; `__created` is a special start
source. Sprint mode derives both dates from the referenced sprint.

Migrations are idempotent and saved once atomically:

- Missing field definitions are seeded.
- Legacy assignees become dropdown options collected from loaded tickets.
- Field scopes are backfilled as global.
- Version 6 adds sprints, Gantt configuration, and start date.
- Version 7 adds epics.
- Version 8 makes start date visible on cards at order `2.5`.

An invalid ticket status is rewritten to `__uncategorized`; the board gains a
synthetic Uncategorized column at order 999, and the repaired ticket is saved.

## Tickets

`tickets/<id>.md` is YAML frontmatter followed by a Markdown body. The filename
stem should exactly match `id`.

Normalized fields are:

- Required on write: `id`, `title`, `status`, `rank`, `assignee`, `tags`,
  `created`, and `type`.
- Optional: `priority`, `dueDate`, `startDate`, `sprint`, `epic`,
  `attachments`, `links`, `subtasks`, `icon`, `iconColor`, `modified`,
  `modifiedBy`, and `completedAt`.
- Keys beginning `field_` are custom fields.

The forgiving reader defaults a missing ID from the filename, title to
`Untitled`, status to `__uncategorized`, rank to a generated fractional key,
assignee/tags to empty, creation time to now, priority to `none`, and type to
`task`. Dates normalize to `YYYY-MM-DD`.

The writer omits empty optionals, `priority: none`, empty arrays, and empty
custom fields. Unknown non-`field_` frontmatter is not confirmed as preserved.

Ranks are lexicographic fractional-index keys. Insert/move generates a key
between neighbors. Equal or reversed neighbors fall back after the preceding
key. Rebalancing rewrites the whole column. Consumers sort columns by numeric
order and tickets by rank.

Links are `{ targetId, type, isInverse? }`, where type is `blocks`,
`relates_to`, `duplicates`, or `parent`. Invalid entries are dropped. Links are
reciprocal: the target copy carries `isInverse: true`. Creation and deletion
must update both tickets as one logical mutation.

Subtasks are embedded records:

```text
{ id, title, done, description?, assignee?, dueDate?, created? }
```

Title is required; array order is display order. New IDs conventionally use
`st-<timestamp>` with a collision suffix. Subtasks have no independent column,
rank, priority, type, or tags.

Attachment metadata in frontmatter contains `id`, `filename`, `mimeType`,
`size`, and `created`. Missing MIME type defaults to
`application/octet-stream`; missing size defaults to zero.

If one cloud-backed ticket file is unavailable, project loading aborts rather
than returning a partial board.

## Attachments, comments, and activity

Attachment bytes live in `attachments/<ticket-id>/`. Persisted names must be
treated as untrusted basenames and confined to that directory.

`comments.json` is a JSON array. Conventional comment fields are `id`, `body`,
`authorId`, `authorDisplayName`, and `created`; storage otherwise passes records
through. Missing or invalid JSON reads as empty. Writes use a temporary file and
rename. The clone must add type/length checks and sanitize rendered Markdown.

`activity.jsonl` is append-only JSON Lines. Conventional entries contain
`timestamp` and `action`, with optional actor, field, old/new value, and
action-specific data. The aggregate feed adds `ticketId`, deduplicates on
timestamp/ticket/action/field, sorts newest-first, and caches at most 500.
Compatible readers should skip and diagnose individual malformed lines.

## Members and skills

Members are `.kanban/team/members/<id>.md` with YAML and optional Markdown.
IDs match `[A-Za-z0-9_-]{1,128}` and must match the filename. Fields include
required `id` and nonempty `name`; `kind` (`human` or `agent`, default agent);
optional `status` (`active`, `paused`, `retired`), `persona`, `mandate`,
`reportsTo`, `recommendedRuntime`, `profileId`, `role`, `avatar`, `skills`,
`skillsOptOut`, `created`, `modified`, and `modifiedBy`.

Avatar paths are normalized Unicode, at most 256 characters, contain no parent
traversal, remain under `attachments/avatars/`, and use PNG, JPEG, or WebP.
Member IDs are immutable. First duplicate wins; dangling managers become roots
with a diagnostic; cyclic members are dropped. Output is deterministic
root-first topological order with ID tie-breaking.

Skills are `skills/<id>/SKILL.md`. IDs match
`^[a-z][a-z0-9-]{0,63}$` and the folder name. Required fields are `id`,
nonempty `name`, and nonempty `description`; optional fields are `scope`
(`universal` or `assignable`), `dependsOn`, `tools`, and `license`. First
duplicate wins. Dangling dependency edges are removed with a diagnostic; cycles
are dropped; prerequisites sort first.

## Profiles and runtime registry

Profiles use `.kanban/profiles/<id>.json`. Their payload is **opaque** beyond
required `id`; observed consumers use `displayName` and `avatarFilename`.
Per-profile files override legacy `profiles.json`. Migration writes missing
per-profile files and `.migrated`; current saves also refresh the legacy
aggregate. Corrupt individual files are skipped.

`.kanban/agents.yaml` is version 1, with `version`, `tier1Recognised`,
`tier2Frameworks`, `tier3Custom`, `memberBindings`, and `syncRules`. Identifiers
match `^[a-z][a-z0-9_-]{0,63}$`. Registries are project-shared while
`memberBindings` is declared machine-local.

Malformed YAML/schema is never overwritten. It disables the in-memory registry
and appends `{ ts, reason, issues }` as NDJSON to the quarantine log. Missing
registries are seeded and valid writes are atomic.

## Sessions and coordination

Sessions use protocol version 1 under `.kanban/sessions/<session-id>/`; IDs
match `[A-Za-z0-9_.-]{1,128}`.

`meta.json` contains protocol/session IDs, nullable ticket ID, kind
(`ticket-bound` or `agent-shell`), project/member/runtime/profile identity,
label, command/arguments, start/activity/close times, exit data, state
(`open`, `closed`, `suspended`), and pin state.

`state.json` contains protocol/session IDs, nullable ticket ID, kind,
member/runtime/profile identity, last activity, working directory, terminal
dimensions, and filtered environment.

Terminal bytes go to `transcript.log`, rotated and gzip-compressed after 5 MiB;
structured events use `events.ndjson`. Open is idempotent and preserves history
and pins. Close flushes and records termination. Malformed sessions are skipped;
listings sort by activity. Unpinned closed sessions archive after 30 days.

Machine records contain ID, host/platform/architecture, owner, Tailscale tag,
memory/CPU/Docker/Wasmtime capabilities, labels, creation, and last-seen time.
Heartbeats contain session, machine, member, ticket, start/beat times, TTL,
nullable conversation ID, and nullable broker health.

Lease files mirror a resource beneath `.kanban/leases/`. They contain
`resource`, holder identity, acquisition/expiry times, and TTL. Observed TTL is
60 seconds for tickets/default and 30 seconds for members/agent registry.
Acquisition renews the same holder, replaces expired leases, and rejects a live
competitor. Leases coordinate writers but do not replace optimistic concurrency.
Legacy ticket locks become stale after 60 minutes.

## Conflicts and audit

Rejected ticket writes create Markdown conflict records under
`.kanban/conflicts/`. Frontmatter records the ticket, detection time/actor, and
local/remote hashes plus modification attribution. The body contains separate
current and rejected ticket blocks and resolution metadata. Strategies are
local, remote, or merged. Resolved records move to `conflicts/archive/` and are
not silently deleted.

`.kanban/audit.ndjson` is append-only canonical JSON. Top-level keys are exactly
`ts`, `kpShimVersion`, `verb`, `args`, `actor`, `machineId`, `sessionId`, and
`result`. Actors are member, human OS user, or external agent. Success records
intended state and a `sha256:` post-write hash; failure records a structured
error. Verb arguments are constrained, and private bodies are replaced with
lengths. Malformed lines are skippable. Audit failure does not roll back an
already completed mutation.

## Notifications, preferences, assets, and trash

`notifications.json` is newest-first JSON capped at 200. Conventional records
contain ID, type, ticket identity, actor data, preview, and creation time.
Truncation is salvaged through the last complete array terminator when possible;
otherwise it resets empty. Writes are atomic.

Preference reads merge partial JSON over defaults. Notifications default
enabled. Due-date alerts default to 24-hour lead, on-day 09:00, overdue alerts,
and the built-in due-date field. The widget defaults enabled, five tickets per
column, showing priority, assignee, and due date.

General assets live under `.kanban/assets/`. Limits are: logos 5 MiB
(PNG/SVG/JPEG), backgrounds 50 MiB (PNG/JPEG), fonts 2 MiB
(TTF/OTF/WOFF/WOFF2). Custom-icon manifest entries contain `id`,
`originalName`, `format`, `animated`, `uploaded`, and `fileSize`. Observed icon
formats include SVG, PNG, JPEG, GIF, WebP, and JSON/Lottie. SVG requires
sanitization; Lottie with external assets is rejected.

Deletion moves the ticket and attachment directory to
`.kanban/trash/<ticket-id>/` and writes `meta.json` with `deletedAt`. Restore
moves both back and reseeds the concurrency hash. Entries older than 30 days
are pruned; directory modification time is fallback age.

## Atomicity and security contract

Canonical writers should:

1. Validate IDs and confine paths beneath the project root.
2. Read the current record and hash it.
3. Acquire the relevant short lease for multi-machine coordination.
4. Compare the expected hash immediately before mutation.
5. Write a same-directory temporary file and rename it atomically.
6. Verify critical assets after rename.
7. Update reciprocal and derived records.
8. Append an audit receipt without private content.

Stale ticket writes preserve both versions as conflicts. Partial board loads
are forbidden. Malformed optional records may be skipped with diagnostics;
malformed canonical board data must stop mutation and offer recovery.

Sessions, transcripts, machines, leases, heartbeats, caches, temporary files,
and conflict scratch belong in `.kanban/.gitignore`. Authored state, archived
conflicts, and audit receipts remain portable.

The desktop shell must keep filesystem and process execution in its privileged
process behind narrow validated IPC. Markdown and SVG are untrusted; use strict
sanitization and CSP. The compatibility corpus must cover every migration,
malformed input, traversal attempt, graph cycle, stale lease, conflict,
cloud-file timeout, and interrupted atomic write.

## Remaining format uncertainty

Profile, comment, activity, notification, runtime-variant, and some display
payloads are intentionally pass-through at the persistence boundary. Exact
optional fields should be established with synthetic interaction traces before
freezing a public schema. A separate architecture decision must choose whether
the open implementation writes version 8 directly or imports it into a new
namespaced format.

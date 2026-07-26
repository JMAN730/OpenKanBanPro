# Kanban Pro 1.1.51 product-behavior inventory

## Scope and evidence basis

This is an independently authored behavioral specification for the clean-room
reconstruction. It records **what the recovered application does** as observable
facts, in original prose, using the canonical vocabulary from `CONTEXT.md`
(Project, Board, Column, Ticket, Activity Entry, Member, Agent Binding,
Session, Lease, Conflict). No proprietary strings, translations, branding, or
code are reproduced.

Evidence sources (all quarantined under `work/recovered/app/`, reference-only):

- Localization catalogs: `dist/kanban-pro/browser/i18n/` (39 JSON catalogs,
  1,998 leaf keys in the US-English catalog across ~80 namespaces). Key paths
  were used to enumerate features; message text was not copied.
- Main-process services: `dist/electron/electron/services/` (readable,
  commented compiled TypeScript output).
- Main process and IPC surface: `dist/electron/electron/main.js`
  (~160 `ipcMain.handle` channels enumerated).
- Renderer: compiled/minified Angular bundles under
  `dist/kanban-pro/browser/` (no source maps; behavior inferred from string
  constants and small readable fragments — flagged as such where used).

Confidence markings: unmarked statements are directly supported by readable
main-process code or by unambiguous key/constant evidence. Items marked
*(inferred)* come from minified renderer fragments or key names alone. Items
marked *(gap)* need fixture-based verification.

---

## 1. Workflows

### 1.1 Landing screen and Project lifecycle

The app opens on a landing screen offering three primary actions, each with a
subtitle: create a Project, open an existing Project folder, and a
"quick start" Project. A recent-Projects list is shown with per-entry remove,
plus a footer and tagline. A browser-mode indicator exists for non-Electron
contexts *(inferred from key `LANDING.BROWSER_MODE`)*.

**Create Project.** A two-step flow: pick a target location via a native
directory dialog, then name the Project in a dialog with validation. Distinct
error states exist for: empty name, invalid characters, reserved names, name
too long, target folder already existing, and a generic creation failure.
Creation shows an in-progress state. Errors from
`createProjectInFolder`/`promoteQuickStart` carry stable machine-readable
`code` fields so the renderer can branch per error
(`services/project-manager.js`).

**Open Project.** A native folder picker; opening an uninitialized folder
initializes it (`project:isInitialized`, `project:initialize` IPC). Loading
runs through named phases surfaced as progress text (starting, scanning,
reading Tickets, preparing) and is cancellable (`project:cancelLoad`). Load
failures distinguish: timeout, permission denied, and picker failure.

**Cloud-folder awareness.** When the Project lives in a detected cloud folder
(iCloud, OneDrive, Google Drive, Dropbox, generic cloud/slow storage), the
landing screen shows provider-specific hints, including "file not downloaded"
hints per provider and an action to reveal the folder in the OS file manager.
Each Ticket file read has a per-file timeout (default 10 s,
`project-manager.js`); if any cloud-backed Ticket file cannot be read, the
Project load aborts rather than showing a partial Board.

**Quick-start Project.** Creates a disposable Project stamped
`metadata.isQuickStart` in the Board file, stored in a temporary location. A
banner offers to promote it to a real Project: promotion copies the tree to a
user-chosen folder, strips the quick-start flag, then removes the source.
Distinct failure/confirmation states: target not empty, target occupied by
another Project (with "open existing" and "pick another" choices), promotion
failure, quick-start unavailable, and a resume-from-snapshot note. A resumable
quick-start is detected on relaunch (`project:isQuickStartResumable`) and
offered with resume/dismiss actions.

**Recent Projects.** Stored in a versioned JSON file in the per-user app-data
directory, capped at 10 entries, most-recently-used first
(`services/recents-manager.js`). Exposed on the landing screen and in the
File > Open Recent submenu (entry tooltips show the path); both offer
clear-all, and the submenu shows a disabled placeholder when empty.

**Onboarding.** A six-slide first-run carousel with previous/next/skip,
progress indicator, and a final "enter" action; slides illustrate the Board,
views, the Markdown/YAML file format, and terminal-based agents.

**Deep links.** A custom `kanbanpro://` URL scheme
(`services/url-scheme-handler.js`) supports: create Ticket (title, status,
body, tags), open Ticket by ID, append a note to a Ticket, add a tag to a
Ticket, widget actions (e.g. move Ticket to a Column), and open-app. Error
states exist for Project-not-found and Ticket-not-found targets.

### 1.2 Board and Column operations

- New Projects seed four Columns (backlog, to-do, in-progress, done). Columns
  can be added inline (placeholder input plus confirm/cancel), renamed by
  double-click, removed with a confirmation that warns how many Tickets will
  move (Tickets from a removed Column go to a synthetic "uncategorized"
  Column), and reordered by drag.
- Per-Column controls: collapse/expand (collapsed Columns render as a narrow
  rail), a color picker with a default plus eight named accent colors, and a
  per-Column sort menu (manual plus title, created date, due date, start date,
  priority, type, assignee — each ascending/descending, with an active-sort
  indicator).
- Board-level presentation: group-by (none, status, assignee, priority, type,
  sprint, epic), card color-coding by priority or type, and a filter bar.
- Filtering: composable per-field filters with operators that vary by data
  type — is/is-not, equals, contains/excludes, contains-any/contains-all,
  empty/not-empty, before/after/between for dates, greater/less-than for
  numbers, subtask-state filters (has open subtasks / all done), a quick
  assignee strip, an all-Columns scope selector, clear-all, and an empty state.
- Rank maintenance: card order uses fractional-index ranks; a Column can be
  rebalanced (`ticket:rebalanceColumn`), and a rank-rebalance retry affordance
  exists for the failure case.

### 1.3 Ticket lifecycle

- **Create:** inline "add Ticket" at Column foot (title placeholder,
  confirm/cancel), a global new-Ticket action, list-view inline add, and
  calendar-view "create on date" with confirmation.
- **Edit:** a Ticket detail modal with title, rich Markdown description
  (see §1.5), structured metadata side panel (status, priority, type,
  assignee, tags, start/due/completed dates, sprint, epic, icon, custom
  fields, add-property), attachments, linked Tickets, subtasks, comments, and
  an Activity Entry feed. Save states: saving, all-saved, unsaved; explicit
  save shortcut. A start-date-after-due-date warning exists. A collapsible
  metadata panel and a Ticket pager (previous/next with position indicator)
  are provided.
- **Drag and rank:** cards drag within and across Columns; keyboard
  equivalents exist (§5). Moves are recorded as Activity Entries
  (moved-from/to) and can be undone.
- **Duplicate:** via context menu/shortcut; the copy gets a name suffix.
- **Trash and restore:** deletion is a soft delete into the Project trash
  (`ticket:delete` moves the Ticket file, its attachment folder, and a
  deletion timestamp record; `ticket:restore` moves them back and reseeds the
  concurrency hash). Trash entries are pruned after 30 days
  (`pruneTrash`). Deletion prompts for confirmation (single and bulk, with an
  undo warning) and surfaces an undo toast.
- **Undo/redo:** an app-level undo service covers Ticket deleted (single and
  plural), Ticket updated, Ticket moved, bulk updates, Column removal, and
  subtask-conversion; menu undo/redo routes to text-editing undo when an
  editor has focus, otherwise to the app-level service (`services/menu.js`
  comment).
- **Completion:** completed Tickets carry a completed badge/tooltip and a
  completion date; reopening is recorded as an Activity Entry. An optional
  celebration/confetti effect on completion can be toggled in settings.
- **Watch/mute:** per-Ticket watch/unwatch and mute/unmute toggles.
- **Concurrency:** an in-use indicator shows when another editor holds the
  Ticket (being-edited-by, in-use-since); the Ticket can be opened read-only
  with a banner. Stale writes produce Conflicts (§9). Bulk operations skip
  locked Tickets with a warning count.
- **Reveal in OS:** a view-in-file-manager action exposes the backing
  Markdown file.

### 1.4 Subtasks

Embedded checklist items with title, done state, optional description,
assignee, and due date. Behaviors: add via placeholder, toggle done, expand or
collapse per-row detail, reorder (drag handle, move up/down), delete with
confirmation, hide/show completed, progress indicator, a card badge with
count, board-wide expand/collapse of card subtask peeks (shortcut), convert a
subtask to a full Ticket (undoable; the resulting relationship uses the
parent/subtask-of link type), an all-done prompt offering to move the parent
Ticket onward, and per-subtask locked-by indication. Subtask matches surface
in search (§7) and as an overlay in the relationship graph view.

### 1.5 Editor (Ticket description, comments, notes)

Rich Markdown editing with a formatting toolbar: bold, italic,
strikethrough, inline code, headings 1–3, bullet/ordered/task lists,
blockquote, horizontal rule, code block with automatic language detection,
tables, links (insert/apply/remove with popover), and Mermaid diagrams
(insert with starter templates — flowchart, sequence, class, ER, Gantt;
rendering state, error state, show/hide source toggle). GitHub-style
admonition blocks (note, tip, important, warning, caution) are rendered
*(inferred from `ALERT.*` keys)*. Images open in a lightbox with copy;
code blocks and Mermaid diagrams have their own lightbox treatment. PDF
attachments can be embedded/previewed with a large-file warning and an
open-externally action. The toolbar can collapse/expand.

### 1.6 Attachments, icons, avatars

- Attachments: attach via native file dialog or paste/drop; per-card
  attachment count and optional preview thumbnails (toggleable in settings);
  add/remove recorded as Activity Entries; filenames are indexed for search.
- Ticket icons: a picker with four tabs — two built-in icon libraries (one
  with per-weight variants: thin/light/regular/bold/fill/duotone), emoji
  (categorized, skin-tone selector), and custom uploads (SVG/PNG/JPEG/GIF/
  WebP/Lottie; distinct size-limit errors per format; Lottie files referencing
  external assets are rejected; delete with confirmation). Color selection via
  named palette plus hex input; recently-used section; search with progressive
  library loading. An optional AI-style auto-suggest can propose icons for
  Tickets, individually or in bulk (accept/dismiss/bulk-confirm/no-matches).
- Member avatars: upload/remove/reset with type and size errors; metadata is
  stripped on upload; initials placeholder otherwise.

### 1.7 Bulk selection

A selection mode (enter/exit via header action or shortcut) with a bulk bar:
selected count, select-Column, change status, change epic, change icon,
bulk edit fields (with a no-change option), export selected, delete with
confirmation, and clear selection. Locked Tickets are skipped with a warning.

### 1.8 Members, team, and Agent Bindings

- The team view is an organization-chart canvas: zoom in/out/reset, fit,
  minimap, orientation toggle, expand/collapse subtrees, multiple-roots
  indicator, drag-to-reparent with confirmation and cycle rejection, and a
  kind filter (human/agent). A second mode overlays skills.
- A "hire" wizard creates Members: choose kind (human or agent); for agents,
  set name and mandate, pick a runtime from a catalog of recognized
  command-line agent CLIs (with recommended flag, install status, off-PATH
  warnings, per-OS install commands and copy actions, framework tier section),
  confirm, then optionally open a terminal Session. For humans: name, role,
  bio, avatar, reports-to, with the option to start from an existing display
  profile and to link/unlink the profile; duplicate-name collisions against
  profiles and Members are called out with use-existing options.
- Member detail: identity (ID with copy, kind, created/modified/modified-by),
  role, mandate with history and last-updated, reports-to, assigned-Tickets
  table (status/priority/due), recent Activity Entries, recent Sessions with
  states (open/closed/suspended/archived) and resume, open-terminal, an
  openable generated dossier document, and skills management (assigned,
  universal, dependency-derived sources).
- Mandate edits require a typed reason and show an old/new confirmation diff;
  a read-only notice appears where editing is not allowed.
- Lifecycle: retire (with grace-window hint, blocked while the Member has
  assigned Tickets in some flows) and delete (with reparent note for direct
  reports). Kind changes (human↔agent) require confirmation.
- Malformed Member files surface quarantine banners distinguishing YAML
  errors, schema errors, and graph errors (duplicate ID, dangling or cyclic
  reports-to, ID/filename mismatch), with open-file and dismiss actions.
- Agent runtime detection: a settings panel lists detected CLIs with version,
  path, install command, last-refreshed time, and per-runtime status:
  found, not found, version too low, off-PATH, timeout, failed, unknown
  (`agents:detect`, `services/cli-detection*.js`). Agent Bindings are managed
  via bind/rebind/remove IPC and looked up per Member.
- Assignee normalization: a scanner finds Tickets whose assignee text does
  not match canonical Member identity, shows a mismatch toast and a batch
  modal (current vs suggested, select-all, apply) and a migration banner
  (`assignee:scanMismatches`, `assignee:batchNormalize`).

### 1.9 Terminal Sessions

- Ticket-bound and agent-shell Sessions run in embedded terminals
  (PTY-backed; `pty:*` IPC). A launch picker chooses which Member/runtime to
  launch, shows mandate previews, supports an unbound plain-shell tile, a
  remember-as-default checkbox with forget-default and stale-default hints,
  and a no-agent hint.
- Terminal panel: tabs with close/kill, collapse/expand, resize; a per-Ticket
  terminal pane that can pop down to the footer panel; pop-out to a separate
  window and re-dock (request/failure states); restart and stop actions
  (request/failure states); a high-contrast toggle; slash-command recognition
  feedback (recognized/unknown); runtime states: idle, running, exited,
  failed, needs-attention.
- Session pills list open/closed/suspended Sessions with pin/unpin, resume,
  stop, delete, pop-out, and transcript display; a TTL banner warns about
  expiry; unpinned closed Sessions archive after 30 days (format spec).
- Cards show badges when a Ticket has an active or resumable terminal
  Session.
- Crash/restart recovery: a recovery dialog lists orphaned Sessions with the
  Member (human/agent), what it was working on, last-seen status and
  this-machine indication, a queue counter, transcript view (with a
  transcript-missing state), and resume choices — resume with the runtime's
  resume flag or replay the prompt — plus open-fresh and dismiss.
- An install-help card per runtime offers copyable install steps (single and
  multi-step), inject-into-terminal, docs link, per-OS availability, MCP and
  "kanban-aware" capability badges, resume-capability notes, and
  requires-dependency hints.

### 1.10 Multi-machine coordination

Machine records, heartbeats, and Leases are user-visible in: a machines table
in settings (ID, host, capabilities, last-seen, held Leases; this-device vs
other-device markers), Lease force-release with confirmation, and blocked-save
states distinguishing: content-hash conflict, Lease held by another holder,
stale local copy, save blocked — each with refresh/recover actions
(`MULTI_MACHINE.*`, `leases:*`, `machines:*`, `heartbeats:*`).

### 1.11 Sprints and epics

- Sprints: side panel (toggleable from the View menu) listing active, future,
  and past sprints; create/edit/delete (with confirmation), name, start/end
  dates, color, create-next convenience, change-sprint on Tickets,
  none/unassigned states.
- Epics: side panel plus a management surface; create/edit/delete (with
  confirmation), name, description, color, icon, target date; assign
  selection to an epic, create-epic-from-selection, select-all in
  epic/unassigned; progress percentage (project-total vs visible subset);
  milestone on-track/at-risk indicators; epic tabs/badges on cards; toasts on
  assign/create/remove.

---

## 2. Views and screens

Seven primary views, switchable from the header, the View menu, and shortcuts
(§5): Board, List, Calendar, Notes, Gantt, Team, and a relationship-graph
view ("neuron"). A Table view label and shortcut key name exist in the
catalogs but no default binding is registered — likely vestigial or in
progress *(gap)*.

- **Board:** §1.2.
- **List:** grouped rows (by status, priority, type, assignee, sprint;
  ungrouped option), inline add with placeholder.
- **Calendar:** month/week/day scales, today button, weekday headers,
  create-Ticket-on-date, overflow ("more") indicator, unscheduled bucket,
  weekend visibility toggle (settings).
- **Notes:** a notes surface over Tickets/documents with grouping (by status
  or tag, all, untagged), search within notes, new note, delete note,
  expand/collapse groups, empty state *(inferred: exact data model of a
  "note" — dedicated entity vs. Ticket subset — not established; gap)*.
- **Gantt:** timeline with day/week/month scales; bars from either mapped
  date fields, sprint dates, or Ticket lifetime (created→now) — a setup
  wizard offers field-mapping, sprint, and lifetime modes plus an advanced
  option; drag to move, resize start/end; dependency connectors from Ticket
  links (blocks/blocked-by, relates, duplicates, parent) with a legend;
  cycle detection labeling; overdue and epic-overdue markers; epic summary
  rows with progress; expand/collapse lanes and all; unscheduled tray;
  today marker; prev/next navigation.
- **Team:** §1.8.
- **Relationship graph:** force-layout graph of Tickets; color-by status,
  epic, priority, or tag; density presets (tight/balanced/spread); overlays
  for links, epic, sprint, tags, assignee, priority, subtasks; custom
  relationship rules built from fields (shared-value vs reference modes);
  focus depth; hide orphans; fit-to-view; pin/unpin with reset; label
  visibility modes (auto/all/off); search within the graph; empty states for
  no Tickets and no relationships; node/link counts.
- **Zen mode:** a distraction-reduced mode toggled by shortcut.
- **Header:** view switcher, search, filters, notifications bell, selection
  mode, settings, theme toggle, project switcher/return-to-Projects, reload,
  zoom controls (with custom-zoom title), window caption controls
  (min/max/restore/close) on frameless platforms, project name/logo display.

---

## 3. Settings

A settings surface with fourteen tabs (Display, Views, Fields, Profiles,
Agents, Machines, Project Sync, Notifications, Widgets, Shortcuts, Language,
Export, Support, and a project/kanban preferences area):

- **Display:** theme accent color and named palette presets (including a
  glassmorphism option); background image upload per light/dark with
  brightness and blur controls, solid/gradient/none fill (linear/radial,
  angle, stops, presets, position, shape); custom logo upload with remove and
  hide-branding, show-project-name; body font choice (sans/serif/mono/custom
  upload, preview, reset); display density (compact/comfortable/spacious);
  card appearance options; confetti toggle; attachment-preview toggle;
  performance section; per-asset size/format limits with upload-failure
  errors (logos 5 MiB, backgrounds 50 MiB, fonts 2 MiB — format spec).
- **Views:** choose which views are enabled and the default view; per-view
  preferences (kanban, notes grouping, gantt defaults: enable, scale,
  group-by, schedule mode, start/end fields, show dependencies, show
  weekends).
- **Fields:** manage custom field definitions — name, YAML key, data type
  (text, number, date, dropdown, tag), options editing with validation
  errors (empty, duplicate, too long), visibility, show-on-card, scope
  (global, per-Column, per-type with hints), link-to-profiles, built-in vs
  custom marking, seeded-type lock, delete field with cleanup, restore
  defaults, rename option values with a success count of retitled Tickets.
- **Profiles:** local display profiles (create/edit, display name, photo);
  info explainer; add-profile-to-team as Member (with linked-to-Member,
  duplicate-name and retire-duplicate flows); no-profiles empty state.
- **Agents:** runtime detection panel (§1.8) and registry-reset notice.
- **Machines:** §1.10.
- **Project Sync:** detected cloud provider (iCloud/OneDrive/Google
  Drive/Dropbox/local/SMB/SSHFS/Tailscale/git-only), sync mechanism, status
  (applied/manual/skipped/failed), refresh, last-detected time,
  provider-specific warnings (e.g. Dropbox CLI missing, OneDrive on macOS,
  unsupported, manual fallback), rules-applied summary
  (`sync:detect|apply|loadStatus`).
- **Notifications:** master in-app toggle; only-assigned-to-me filter;
  per-type filter; OS banner toggle for activity; mute lists for agents and
  profiles (with empty states); due-date section — enable, lead time
  (none/15 min/1 h/4 h/1 d/2 d), on-day time (default 09:00), overdue alerts,
  watched date fields (with a no-date-fields state).
- **Widgets:** OS home/desktop widget support gate (`widget:isSupported`);
  enable toggle, default Column, max Tickets per Column, show
  priority/assignee/due-date/tags, how-to-add instructions, manual sync-now
  (`services/widget-sync.js`).
- **Shortcuts:** every shortcut is rebindable — click to change, press keys,
  reserved-combination error, already-assigned warning, reset one/all.
- **Language:** locale picker with search, system-default option (§8).
- **Export:** the Project-wide export tab (§6).
- **Support:** contact email (copy/compose), FAQ topics, privacy policy,
  website, socials, rate-the-app. A separate review prompt (two A/B copy
  variants) asks for an app-store review (`request-app-review` IPC,
  `services/app-store-review-feature.js`).

An auto-update banner announces a downloaded update (generic and
with-version variants) with restart-now, later, and dismiss; a post-update
welcome note appears after upgrading (`AUTO_UPDATE.*`,
`services/auto-updater-*.js`).

---

## 4. Commands / command surface

There is **no generic command palette**; the closest equivalents are:

- The search modal (§7), which doubles as a quick-open by title/ID.
- The native application menu (`services/menu.js`): App (macOS: about,
  preferences, hide/quit), File (new/open Project, open-recent submenu with
  clear, copy Project path, export Project, close Project), Edit (undo/redo
  routed to renderer, cut/copy/paste/select-all), View (toggle theme, the
  seven views, sprint/epic panel toggles, reload Project, zoom in/out/reset,
  full screen), Window, Help (website, report issue). Menu labels are pushed
  from the renderer's active locale (`menu:setLabels`), with English
  fallbacks used before the renderer loads.
- Context menus: Ticket card (open, details, change assignee/priority/type/
  icon/dates, share/export, duplicate, delete), Column menu (§1.2), epic
  menu, Session menus (§1.9), plus a native context-menu bridge
  (`contextMenu:show`).
- A companion `kp` CLI is declared and localized (detect/doctor/list agents,
  init agent-instruction folders with force-regenerate and collision/
  permission errors, list/release Leases with confirmation and
  invalid-resource errors, list machines, sync detect/apply/status, assign
  Tickets with ambiguity and permission-denied errors — `KP_CLI.*`), but the
  packaged binary is absent from the recovered bundle; treat exact CLI
  behavior as *(gap)*.
- Terminal slash-commands are recognized inside agent Sessions (§1.9).

---

## 5. Keyboard interactions

Defaults recovered from the renderer's shortcut registry (rebindable, §3;
"Mod" = Cmd on macOS, Ctrl elsewhere):

| Category | Action | Default |
|---|---|---|
| Global | Show shortcut overlay | ? |
| Global | Undo / Redo | Mod+Z / Mod+Shift+Z |
| Global | Toggle search | Mod+K |
| Global | Open settings | Mod+, |
| Global | Open export tab | Mod+Shift+E |
| Global | Open filters | Mod+Shift+F |
| Global | Toggle theme | Mod+Shift+D |
| Global | Reload Project | Mod+Shift+R |
| Board | New Ticket | Mod+Shift+N |
| Board | Duplicate Ticket | Mod+D |
| Board | Enter selection mode | Mod+Shift+B |
| Board | Clear filters | Mod+Shift+X |
| Board | Toggle subtask peeks | Mod+Shift+U |
| Board nav | Focus Board | Mod+0 |
| Board nav | Move card up/down | Mod+↑ / Mod+↓ |
| Board nav | Move card to prev/next Column | Mod+← / Mod+→ |
| Board nav | Move card to top/bottom | Mod+Shift+↑ / Mod+Shift+↓ |
| Board nav | New card in focused Column | N |
| Board nav | Edit focused card title | E |
| Board nav | Open type picker | T |
| Board nav | Delete focused card | Backspace |
| Ticket | Save | Mod+S |
| Ticket | Copy as Markdown | Mod+Shift+C |
| Ticket | Share | Mod+Shift+S |
| Ticket | Close modal | Escape |
| Views | Board/List/Calendar/Notes/Gantt/Team/Graph | Mod+1…Mod+7 |
| Views | Zen mode | Mod+Shift+M |

Native menu accelerators additionally: Mod+N new Project, Mod+O open
Project, Mod+R reload, Mod+W (Cmd+Shift+W on macOS) close Project,
Mod+Shift+T toggle theme (menu variant), Mod+= / Mod+- / Mod+0 zoom.
Note two internal collisions resolved by focus context: Mod+0
(zoom-reset menu vs focus-board) and Mod+Shift+E is shared between menu and
in-app binding.

Accessibility: arrow-key card navigation announces moves, boundary
conditions (top/bottom, first/last Column), pending deletion, active sort,
and a first-focus hint via ARIA live regions; extensive ARIA labels exist
across views.

---

## 6. Exports

**Per-Ticket / selection sharing.** A share menu with two sections —
copy to clipboard (Markdown, plain text, JSON, YAML, CSV) and save to file
(Markdown, JSON, CSV, PDF; text and YAML file variants also exist). Exports
can include description, status, comments (with counts), linked Tickets, and
subtasks. Bulk selections export with a count header. Copy/save success is
confirmed (copied/saved/exported states). File saving goes through a native
save dialog with per-format filters (`export:saveToFile`); binary payloads
(PDF) go through `file:exportBlob`.

**Ticket PDF.** The renderer builds a self-contained HTML document (project
assets inlined as base64 via `asset:readBase64`) and the main process renders
it in a hidden sandboxed offscreen window via the Chromium print pipeline:
A4, zero margins, backgrounds printed, no Chromium header/footer
(`pdf:generateFromHtml`). PDF content covers ID, title, status, type,
priority, assignee, dates, sprint, epic, tags, custom fields, description,
linked Tickets (deleted targets labeled), attachments, comments, a
generated-by footer and page numbering handled in-document.

**Project-wide export (export tab, Mod+Shift+E / File menu).** Five formats
with per-format descriptions and best-for hints: Markdown bundle, Obsidian
vault, JSON snapshot, flat CSV, Jira-compatible CSV. Scope selection: all,
current view, by status, assignee, tag, sprint, or epic, with a live count.
Options: include attachments (with hint), comments, Activity Entries, links,
Board metadata, profiles. Progress phases: gather, comments, activity,
attachments, pack, save; bundle-size estimate; cancel (abort maps to a
cancelled outcome); last-exported path/time recall; reset; empty-scope hint;
error states for busy, no Project, and generic failure. Bundle formats are
assembled in the renderer (a ZIP library ships in the bundle) and saved via
the native dialog. *(inferred: ZIP is the container for the
Markdown-bundle/Obsidian/snapshot formats; exact archive layout is a gap.)*

**Team chart export.** The org chart exports as PNG or SVG with success and
failure toasts (no-chart, no-SVG, generic error).

**Notes on "HTML export":** no user-facing HTML export was found; HTML is an
internal intermediate for PDF generation. *(gap: confirm none exists.)*

---

## 7. Search behavior

- **Engine:** an in-memory FlexSearch document index in the main process
  (`services/search-index.js`) over title, body, assignee (with profile
  alias/slug expansion), tags, subtask titles+descriptions, status, priority,
  attachment filenames, and flattened custom-field values. Forward
  tokenization (strict for status/priority), minimum query length 2, query
  cache of 100. The index is rebuilt on Project load (async, batches of 50,
  yielding to the event loop, with progress reporting) and updated
  incrementally on Ticket CRUD and file-watcher events.
- **Ranking:** exact/prefix ID matches rank above everything; field boosts
  ID 3.0 > title 2.0 > assignee/tags 1.5 > others 1.0; deduplication keeps
  the highest-priority field match per Ticket; default limit 20.
- **Snippets:** a lightweight metadata-only query serves keystrokes
  (~75 % smaller payload); snippets are fetched lazily per result
  (`search:getSnippet`): an ~80-character window around the first
  case-insensitive occurrence, ellipsized, with the match wrapped in a
  highlight mark.
- **UI:** a search modal (Mod+K, with platform-specific shortcut hints in
  placeholder and tooltip), live result count, keyboard navigate/open hints,
  no-results and no-results-for-query states, an index-building progress
  state, type-to-search hint, clear, Escape to close, and a subtask-match
  marker on results.
- **OS integration:** on macOS, Tickets are indexed into Core Spotlight via
  an in-process native addon; identifiers combine Project path and Ticket ID
  so Spotlight results deep-link into the right Project; non-macOS platforms
  no-op (`services/spotlight-indexer.js`). A settings toggle controls
  Spotlight indexing; removal APIs exist for deleted Tickets and whole
  Projects.

---

## 8. Localization behavior

- **Locale set:** 39 catalogs: ar, ca, cs, da, de, el, en-AU, en-CA, en-GB,
  en-US, es-ES, es-MX, fi, fr, fr-CA, he, hi, hr, hu, id, it, ja, ko, ms,
  nb, nl, pl, pt-BR, pt-PT, ro, ru, sk, sv, th, tr, uk, vi, zh-Hans,
  zh-Hant (+ the base English). Each locale carries English and native
  display names and a script direction.
- **Selection:** the renderer persists an explicit choice in local storage;
  otherwise it resolves the OS locale through a normalization chain —
  exact match, case-insensitive match, alias map (zh-CN→zh-Hans,
  zh-TW/zh-HK→zh-Hant, pt→pt-PT, es→es-ES, es-419→es-MX, en→en-GB, no→nb),
  bare-language prefix match — falling back to **en-GB** as the default.
  A system-default option and searchable picker exist in settings.
- **RTL:** Arabic and Hebrew are right-to-left; applying such a locale sets
  the document direction and language attributes, and stylesheets contain
  direction-aware rules.
- **Main process:** a separate minimal translator loads the same catalogs
  for native dialogs/menus with resolution order requested locale → language
  prefix → en-GB → final key segment (so native error dialogs never render
  blank or raw keys) (`services/main-translations.js`). The renderer pushes
  translated menu labels to main; English fallback labels cover the window
  before the renderer is ready. The renderer also informs main of locale
  changes so scheduled due-date notifications localize correctly.
- **Pluralization:** catalogs carry one/other plural variants for counts.

---

## 9. Error, empty, and failure states

Grouped inventory of user-visible non-happy paths (beyond those embedded
above):

- **Project open/create:** name validation errors (empty/invalid/reserved/
  too long), target-exists, create-failed, load timeout, permission denied,
  picker failed, per-provider cloud not-downloaded hints, load cancel.
- **Board integrity:** invalid Ticket status routes to a synthetic
  uncategorized Column; rank-rebalance failure offers retry; partial Board
  loads are forbidden (all-or-abort).
- **Concurrency/multi-machine:** Ticket in-use (read-only open, banner,
  since-time), locked-Ticket skips in bulk ops, content-hash conflict,
  Lease held-by-other, stale copy, save-blocked with recover/refresh,
  force-release confirmation.
- **Conflicts:** a banner (singular/plural) opens a Conflict modal listing
  stored Conflicts; empty state; side-by-side local vs remote headings;
  resolution strategies local/remote/merged, with an editable merge and
  save-merge action (`conflict:list|read|resolve`).
- **Members/registry:** YAML/schema/graph quarantine banners (§1.8); the
  agent-registry file is never overwritten when malformed — it is disabled
  and quarantined with a log (format spec); avatar upload errors (type,
  size, encode-failed).
- **Sessions/terminals:** stop/pop-out/dock failure toasts, transcript
  missing, orphaned-Session recovery dialog, unknown-terminal error state,
  needs-attention state, TTL expiry banner.
- **Exports:** busy, no-Project, generic failure, cancelled, empty scope;
  chart export no-chart/no-SVG/generic; clipboard copy failure.
- **Search:** no results (generic and per-query), index building.
- **Icon uploads:** per-format size errors, unsupported format, invalid
  Lottie, Lottie-with-external-assets rejection.
- **Deep links:** Project-not-found, Ticket-not-found.
- **Auto-update:** update-failure surfaces via log/banner only *(inferred)*.
- **Main-process crashes:** a localized native error dialog with title,
  message, and detail (`ERROR_DIALOG.MAIN_PROCESS.*`); a startup log banner
  guarantees a support-retrievable log file every session (`main.js`).
- **Notifications:** in-app list capped at 200 with a cap footer notice;
  truncated stores are salvaged or reset (format spec); notification types:
  assigned, comment, moved, Ticket created, priority changed, due-date
  changed/reminder, start-date changed, profile deleted, removed-from-project,
  system. A notification panel groups activity by today/yesterday/earlier
  with load-more, all-actors filter, unknown-actor fallback, mark-read,
  mark-all-read, dismiss, and an alerts/activity split.
- **Empty states:** no Tickets in Column, no recents, no notifications,
  no activity, no attachments, no linked Tickets, no subtasks, no epics
  (with hint), no sprints (hint), no notes, no profiles, no machines,
  no custom icons, team empty (with hire CTA and runtime suggestions),
  filtered-team empty, graph empties (no Tickets / no relationships),
  no agents detected, empty Lease/machine lists in the CLI.

---

## 10. Gaps and uncertainties

1. **Table view:** labels and a shortcut name exist without a registered
   default binding or menu entry; determine whether a Table view ships.
2. **Notes data model:** whether notes are a distinct entity or a Ticket
   projection is unresolved from strings alone.
3. **Project-bundle archive layout** (folder structure inside the ZIP for
   Markdown-bundle/Obsidian/snapshot formats) needs a fixture-based capture.
4. **`kp` CLI:** localized strings and IPC exist, but the binary is absent;
   exact commands/flags unverified.
5. **Auto-suggest icons:** the provider ("powered-by" attribution key) and
   whether it calls out over the network is unknown; privacy-relevant.
6. **Renderer-side behaviors** (drag physics, exact focus model, zen-mode
   scope, undo depth) are minified; they are described here only where
   string evidence is unambiguous.
7. **HTML export:** believed internal-only (PDF intermediate); confirm no
   user-facing HTML export exists.
8. **Review prompt A/B variants** and their trigger conditions are
   unverified.
9. **Widget platforms:** widget support is gated by an is-supported check;
   which OSes pass it was not established.

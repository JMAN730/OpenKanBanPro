# Inventory product behavior

Type: research
Status: resolved
Assignee: JMAN730
Blocked by: 01

## Question

What user-visible workflows, settings, views, commands, keyboard interactions, exports, search behavior, localization behavior, and error states exist in Kanban Pro 1.1.51?

## Answer

The observable product behavior is documented in the independently authored
[Kanban Pro 1.1.51 product-behavior inventory](../../../outputs/product-behavior-inventory.md),
written in original prose from clean-room behavioral evidence (1,998 i18n keys across 39 locale
catalogs, readable main-process services, ~160 IPC channels, minified-renderer constants with
inferences flagged).

Key findings: seven views (Board, List, Calendar, Notes, Gantt, team org-chart, relationship graph)
plus zen mode; a Table view exists in strings but is unbound (gap). Workflows cover
create/open/quick-start/recent Projects with cloud-folder hints and 10s per-file timeouts; Column
CRUD/sort/color/collapse; Ticket lifecycle with fractional ranks, 30-day soft-delete trash, restore,
undo/redo, watch/mute, and in-use/read-only concurrency states. Rich Ticket detail (Markdown editor
with Mermaid/tables/admonitions, subtasks convertible to Tickets, links, attachments, comments,
Activity Entries, icon picker). Team/agents: hire wizard, mandates, Agent Bindings with CLI-detection
statuses, PTY terminal Sessions with pop-out/recovery, Leases/machines/heartbeats surfaced in UI, and
a Conflict resolver (local/remote/merged). Settings span 14 tabs; a full rebindable default-shortcut
table was recovered (Mod+K search, Mod+1..7 views, board single-key nav). Exports: per-Ticket
share (MD/JSON/YAML/CSV/TXT/PDF via offscreen A4 Chromium print) and project-wide ZIP formats
(Markdown bundle, Obsidian vault, JSON snapshot, flat CSV, Jira CSV); no user-facing HTML export
found. Search: main-process FlexSearch over 9 fields with ID-priority, field boosts, lazy highlighted
snippets, and macOS Spotlight integration. Localization: 39 locales, en-GB ultimate fallback, alias
map, RTL for Arabic/Hebrew, separate main-process translator for native dialogs. Nine explicit gaps
recorded (notes model, bundle layout, absent `kp` CLI, icon auto-suggest provider, and others).

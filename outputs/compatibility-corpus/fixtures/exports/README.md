# Export fixtures

Goldens for `src/core/exports/`. All text goldens use LF line endings; a
Windows checkout with `core.autocrlf=true` will show CRLF on disk, which is
not a compatibility surface (tests normalize line endings before comparing).

## Per-Ticket exports (`tkt_alpha.*`)

Generated from the `full-surface` fixture's `tkt_alpha` Ticket
(`../projects/full-surface/tickets/tkt_alpha.md`) plus its Board, via
`exportTicketText(ticket, format, { board })`.

- `md` / `txt`: prose formats. `md` resolves `status` to the Board Column's
  display name (`Doing`); `txt` keeps the raw status id (`col_doing`) and
  omits Sprint/Epic/Tags for a shorter plain-text copy.
- `json` / `yaml`: the same structured projection
  (`buildTicketProjection` in `ticket.ts`), differing only in serialization.
  Bookkeeping fields (`hash`, `extensions`, `attachments`, `modified`,
  `modifiedBy`, `completedAt`) are excluded; custom `field_*` values are
  flattened onto the root object; `subtasks`/`links` drop bookkeeping
  sub-fields (`created`, `description`, `dueDate`, `isInverse`).
- `csv`: fixed-schema row, one Ticket per row (see below); no body,
  subtasks, links, or custom fields (those don't flatten into a stable
  column set).

## Project-wide CSV exports (`project-flat.csv`, `project-jira.csv`)

Generated from a snapshot combining the `full-surface` fixture's
`tkt_alpha`/`tkt_beta` Tickets, Board, and `mem_alex`/`mem_bot` Members via
`exportProjectCsv`.

### Flat CSV columns

Identical column set/order to the per-Ticket `csv` format above, one row per
selected Ticket:

```text
id,title,status,rank,assignee,tags,created,type,priority,startDate,dueDate,sprint,epic
```

Tags are `;`-joined within a cell so a multi-tag Ticket never adds a stray
CSV column. Optional fields (`startDate`, `dueDate`, `sprint`, `epic`) are
empty cells when absent.

### Jira-compatible CSV columns

```text
Issue key,Summary,Issue Type,Status,Priority,Assignee,Labels,Due Date,Created
```

Mapping notes (see `project-csv.ts`):

- `Issue key` = Ticket id; `Summary` = title.
- `Issue Type`: `task`/`spike` -> `Task`, `bug` -> `Bug`,
  `feature`/`story` -> `Story`. (Our model has no `sub-task`/`epic` issue
  type distinction; Epics are a separate Board concept.)
- `Status` = the Board Column's display name (falls back to the raw status
  id if the Column no longer exists).
- `Priority`: `none` -> `Lowest`, `low` -> `Low`, `medium` -> `Medium`,
  `high` -> `High`, `critical` -> `Highest`.
- `Assignee` = the assignee Member's `name` when resolvable, else the raw
  assignee id.
- `Labels` = space-joined tags (Jira's conventional CSV label separator).
- `Due Date` / `Created` are emitted as-is (`YYYY-MM-DD`); no locale
  reformatting is applied.

## ZIP layout contracts

`markdown-bundle.layout.json` and `obsidian-vault.layout.json` describe the
normalized entry **set** (paths + kinds), not exact bytes; ZIP entry order
and timestamps are not a compatibility surface (per
`../../../inventory-gap-resolution.md` §3.4). `exports-project-layouts.test.ts`
builds both archives from `full-surface` via `exportProject` and asserts the
entry set, forbidden entries, and path-safety invariants.

## `project-snapshot.json`

Kept as a hand-authored structural stub (see its own `note` field) — it is
illustrative of the JSON snapshot's top-level shape, not a byte golden.
`exportProjectJsonSnapshot`'s real shape is asserted structurally in
`exports-project-layouts.test.ts`, not by byte comparison against this file.

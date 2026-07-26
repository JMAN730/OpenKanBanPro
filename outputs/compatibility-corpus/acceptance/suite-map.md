# Black-box acceptance suite map

Maps v1 parity rows and Security Divergences to corpus artifacts.
Resolved inventory gaps point to the synthetic contracts from
*Close carbon-copy inventory gaps*. Remaining `deferred-gap` rows must not be
marked passing.

## Platforms / shell

| Parity item | Coverage | Artifact |
|---|---|---|
| Windows / macOS desktop | harness (later) | implementation tickets; corpus is OS-agnostic |
| Board / List / Calendar / Gantt / Team / Graph | deferred UI harness | traces + full-surface data feed views |
| Notes | seed | `notes-ticket-projection.jsonl` + `full-surface` |
| Zen | seed contract / UI harness later | `zen-undo-precision.jsonl` |
| Table | deferred-gap / DEFERRED | no runnable reference view; post-v1 design |
| Header chrome | harness (later) | — |

## Workflows

| Parity item | Coverage | Artifact |
|---|---|---|
| Project open/load | seed | `minimal-v8`, `full-surface` |
| Column CRUD | harness | extend traces |
| Ticket lifecycle | seed | `ticket-lifecycle.jsonl` |
| Subtasks / links | seed | `full-surface`, `link-reciprocal.jsonl` |
| Attachments / comments / activity | seed | `full-surface/attachments` |
| Members / skills / agents registry | seed | `full-surface` members + agents.yaml |
| Sessions / leases / machines | seed | `full-surface` + `lease-contention.jsonl` |
| Conflicts | seed | `cfl_1.md` + `conflict-stale-write.jsonl` |
| Sprints / epics | seed | `full-surface` board.json |
| Trash restore | seed | trash entry + lifecycle trace |
| Migration to v8 | seed | `board-v6-migrate` |

## Exports

| Parity item | Coverage | Artifact |
|---|---|---|
| Per-Ticket MD/TXT/JSON/YAML/CSV | implemented + goldens | `src/core/exports/ticket.ts`, `fixtures/exports/tkt_alpha.*`, `exports-ticket.test.ts` |
| Per-Ticket PDF | implemented, behavioral smoke | `src/core/exports/ticket-pdf.ts`, `exports-pdf-team.test.ts` |
| Project JSON snapshot | implemented, structural harness | `src/core/exports/project-json.ts`, `exports-project-layouts.test.ts` (`project-snapshot.json` stays a hand-authored shape stub) |
| Markdown bundle ZIP | implemented + layout harness | `src/core/exports/project-zip.ts`, `markdown-bundle.layout.json`, `exports-project-layouts.test.ts` |
| Obsidian vault ZIP | implemented + layout harness | `src/core/exports/project-zip.ts`, `obsidian-vault.layout.json`, `exports-project-layouts.test.ts` |
| Flat CSV / Jira CSV | implemented + goldens | `src/core/exports/project-csv.ts`, `fixtures/exports/project-flat.csv`, `fixtures/exports/project-jira.csv`, `exports-csv.test.ts` (columns documented in `fixtures/exports/README.md`) |
| Team PNG/SVG | implemented, behavioral smoke | `src/core/exports/team.ts`, `exports-pdf-team.test.ts` |
| User HTML export | out | must not exist |

## Search / i18n / settings / CLI

| Parity item | Coverage | Artifact |
|---|---|---|
| FlexSearch fields/boosts | implemented + unit harness | `src/core/search/`, `search.test.ts` (synthetic Ticket text; renderer/IPC wiring still later) |
| Spotlight | macOS harness later | — |
| i18n architecture + en-US/en-GB | foundation ticket | string catalogs not in this pack |
| Settings tabs | harness later | — |
| Companion CLI (original name) | seed contract | `companion-cli-v1.jsonl` |
| Widget platform gate | seed contract | `widget-platform-gate.jsonl` |
| Icon picker local search / no auto-suggest network | seed contract | `icon-suggestion-no-network.jsonl` |
| Application/editor undo limits | seed contract | `zen-undo-precision.jsonl` |
| Native menus / shortcuts | harness later | — |

## Security Divergences

| SD | Coverage | Artifact |
|---|---|---|
| SD-1..SD-3 path confinement | seed | `security-traversal` |
| SD-4 pty allowlist | harness later | extend traces |
| SD-5 IPC allowlist | architecture / product tests | — |
| SD-6 no agents auto-exec | seed | `malformed-agents` + `agents-open-no-exec.jsonl` |
| SD-7 env-policy confinement | harness later | — |
| SD-8 updater provider | release ticket | — |
| SD-9 sandbox posture | architecture / product tests | — |

## Explicit non-coverage (do not fake green)

1. Table view (post-v1 design)
2. Local icon auto-suggestion engine (manual local search remains IN)
3. Windows/Linux widget implementations
4. Pixel-level drag/focus/animation physics

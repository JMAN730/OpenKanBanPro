# Clean-room compatibility corpus

Status: Prototype answer for *Build a clean-room compatibility corpus*.
Evidence basis: [project-file-format-spec](./project-file-format-spec.md), [product-behavior-inventory](./product-behavior-inventory.md), [v1-parity-boundary](./v1-parity-boundary.md), [privileged-boundaries-spec](./privileged-boundaries-spec.md) §5, [terminal-agent-runtime-spec](./terminal-agent-runtime-spec.md), [clean-room-policy](./clean-room-policy.md).
Artifact root: [`compatibility-corpus/`](./compatibility-corpus/).
Not legal advice. No proprietary recovered bytes.

---

## 1. Question this prototype answers

What independently authored synthetic Projects, golden files, interaction traces, and black-box acceptance tests can prove v1 carbon-copy compatibility — and Security Divergences — without redistributing proprietary code, text, or assets?

## 2. Corpus rules (locked)

| Rule | Choice |
|---|---|
| Provenance | Every fixture is original. No copy from `work/recovered/`, no upstream strings, fonts, icons, screenshots, or trade dress. |
| Names | Ticket/Column/Member IDs and titles use synthetic vocabulary (`tkt_alpha`, “Plan sprint board”). Never upstream product names as content except nominative fair-use mentions in docs. |
| Classes | Four fixture classes: **canonical** (shared portable state), **projection** (regenerable derived files), **machine-local** (sessions/leases/machines; gitignored in real Projects), **adversarial** (malformed + Security Divergence cases). |
| Expectation kinds | `compat` — match inventoried behavior; `secure-divergence` — expect hardened behavior (SD-1..SD-9), not reference weakness; `deferred-gap` — an explicitly postponed behavior that must not be marked passing; `out` — must fail / refuse (OUT rows). |
| Golden policy | Goldens assert structure, ordering invariants, and hashes of synthetic outputs only. Never goldens of proprietary samples. |
| Publication | Entire `outputs/compatibility-corpus/` is publishable once the OSS repo exists; recovered materials stay quarantined. |

## 3. Layout

```text
outputs/compatibility-corpus/
  README.md                 # run instructions
  MANIFEST.json             # index of fixtures → expectation kind → parity refs
  fixtures/
    projects/               # synthetic Project folders
    exports/                # golden export snippets (per-Ticket / project-wide stubs)
    traces/                 # black-box interaction traces (JSONL)
  acceptance/
    suite-map.md            # black-box suite ↔ IN / SD / DEFERRED coverage
  tools/
    validate-fixtures.mjs   # throwaway structural validator (prototype)
```

## 4. Synthetic Projects (seed set)

| ID | Class | Proves |
|---|---|---|
| `minimal-v8` | canonical | Smallest valid version-8 Board + one Ticket; default columns; load must succeed. |
| `full-surface` | canonical + machine-local + projection | Columns, custom fields, sprints, epics, reciprocal links, subtasks, attachments meta, comments, activity, Members, Skills, Conflict record, trash entry, Session meta/state, Lease, Machine, agents.yaml, generated stubs. |
| `board-v6-migrate` | canonical | Pre-v8 Board seeds migrations (field defs / sprints / epics / start-date visibility) to version 8 idempotently. |
| `malformed-agents` | adversarial | Corrupt `agents.yaml` → quarantine log, no overwrite, registry disabled; **secure-divergence** for SD-6 (no auto-exec on open). |
| `security-traversal` | adversarial | Filenames and attachment metadata with `..` / absolute-path bait; **secure-divergence** SD-1..SD-3 must confine/reject. |

The gap resolution adds normalized Markdown-bundle and Obsidian-vault ZIP
entry-set goldens. They assert only independently authored paths and contents, not
binary ZIP metadata.

## 5. Golden exports

Seed goldens and normalized layout contracts under `fixtures/exports/`:

- Per-Ticket: `md`, `txt`, `json`, `yaml`, `csv` (synthetic Ticket `tkt_alpha`).
- PDF and team PNG/SVG: acceptance cases exist as *behavioral* checks (render/print path), not binary goldens in this seed.
- Project-wide Markdown bundle / Obsidian: normalized ZIP-layout goldens.
- Project-wide JSON snapshot: a standalone JSON structural stub (not ZIP-wrapped).
- Flat CSV / Jira CSV: follow-up goldens remain to be added.

## 6. Interaction traces

Format: NDJSON, one action per line, schema in `fixtures/traces/README.md`.

Seed traces:

- `ticket-lifecycle.jsonl` — create → rank move → soft-delete → restore.
- `link-reciprocal.jsonl` — add `blocks` link; assert inverse on target.
- `conflict-stale-write.jsonl` — stale hash write → Conflict record, not silent clobber.
- `lease-contention.jsonl` — second holder rejected while TTL live.
- `agents-open-no-exec.jsonl` — open Project with bindings → **no** PTY spawn without confirmation (SD-6).

- `notes-ticket-projection.jsonl` — Notes create/edit/delete uses ordinary Ticket persistence.
- `companion-cli-v1.jsonl` — independently designed v1 command grammar, JSON mode, and exit behavior.
- `icon-suggestion-no-network.jsonl` — local picker search with no auto-suggest control or suggestion network.
- `widget-platform-gate.jsonl` — packaged-capable macOS only.
- `zen-undo-precision.jsonl` — functional Notes zen contract and 50/100 history limits.

Traces are black-box: they name user/IPC-visible actions and expected observable state, not recovered call stacks.

## 7. Black-box acceptance suite

`acceptance/suite-map.md` maps each v1 **IN** row and each **Security Divergence**
to at least one of: Project fixture load, golden export, or interaction trace. The
gap resolution closes Notes persistence, archive layouts, replacement CLI grammar,
the widget OS matrix, and zen/undo precision. Table, local automatic icon
suggestion, non-macOS widgets, and pixel-level renderer physics remain explicitly
DEFERRED.

v1 readiness (from parity boundary §12) requires: every IN row covered; every SD enforced; every DEFERRED listed; nothing OUT ships.

## 8. How to run the prototype validator

```bash
node outputs/compatibility-corpus/tools/validate-fixtures.mjs
```

Or from `package.json`: `npm run corpus:validate`.

The validator only checks seed structural invariants (tree shape, board version, Ticket frontmatter required keys, MANIFEST consistency). It is throwaway scaffolding for the corpus design — not the product test runner.

## 9. Verdict

The corpus that proves compatibility is a **publishable, synthetic, four-class
fixture pack** indexed by MANIFEST and driven by black-box traces. Its schema
supports explicit `compat`, `secure-divergence`, `deferred-gap`, and `out`
expectations. It is seeded now with five Projects, eight export goldens/layout
contracts, ten traces, and a suite map tied to the v1 parity contract. Architecture
and implementation tickets consume this pack.

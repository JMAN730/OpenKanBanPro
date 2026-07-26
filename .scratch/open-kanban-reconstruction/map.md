# Open Kanban Reconstruction

Label: `wayfinder:map`

## Notes

- Destination: a clean-room, feature-compatible, open-source desktop application informed by observable Kanban Pro 1.1.51 behavior and formats.
- The user explicitly chose recovery/decompilation as the first phase.
- Recovered proprietary artifacts stay under `work/recovered/`, remain uncommitted, and are reference-only.
- Publish only independently authored source, original branding/assets, synthetic fixtures, and documentation.
- Security review covers Electron IPC, filesystem boundaries, external URLs, terminal/agent execution, multi-machine coordination, updates, and untrusted project folders.
- Maintain the canonical vocabulary in `CONTEXT.md`.

## Decisions so far

- [Catalog recovered artifacts and provenance](issues/01-catalog-recovered-artifacts.md) — Recovery is integrity-anchored and quarantined; only independently authored specifications, fixtures, assets, and implementation may be published.
- [Reconstruct project file formats](issues/02-reconstruct-project-file-formats.md) — The compatibility contract separates canonical shared data, generated projections, machine-local coordination state, and recoverable deletion state, with explicit migration, validation, atomicity, and failure rules.
- [Inventory product behavior](issues/03-inventory-product-behavior.md) — Seven views plus zen mode, full Project/Column/Ticket lifecycles, rich Markdown Ticket detail, team/agent coordination with PTY Sessions and Conflict resolution, 14 settings tabs, rebindable shortcuts, per-Ticket/project exports, FlexSearch, and 39-locale i18n are catalogued in original prose, with nine gaps flagged.
- [Map privileged boundaries](issues/04-map-privileged-boundaries.md) — Strong sandbox/contextIsolation posture, but no IPC channel allowlist or sender check; unconfined `fs:*`, filename-traversal in attachment/asset reads, substring-based asset auth, and trust-the-caller `pty:spawn` are the weaknesses a secure replacement must strengthen (prioritized P0/P1 list in the spec).
- [Establish the clean-room contribution and licensing policy](issues/12-establish-clean-room-policy.md) — Apache-2.0 license, DCO 1.1 sign-off with a clean-room certification, fresh-upstream dependency review with license allow/denylists, banned upstream trademarks, CycloneDX SBOM per release, and five automated + five manual release gates.
- [Specify terminal and agent runtime behavior](issues/05-specify-terminal-agent-runtime.md) — Main-process node-pty Sessions with a four-state lifecycle, debounced gzip-rotated transcripts, atomic session persistence, lease-expiry-driven orphan recovery with Claude-only conversation resume, execFile-based CLI detection into per-machine caches, machine-local lease-guarded Member Bindings, one-ruleset generated context files, and deny-wins redaction of persisted state only (live PTY env never redacted) — plus new security findings (env-policy overwrite, agents.yaml auto-exec on open, transcript secret sink) extending the privileged-boundaries list.
- [Define the v1 feature-parity boundary](issues/13-define-parity-boundary.md) — Carbon-copy product surface on Windows/macOS with hardened Security Divergences; full views/workflows/exports/agents IN; Linux, Table view, and non-English locale content DEFERRED; trademarks, vendor funnels, and insecure guts OUT.
- [Build a clean-room compatibility corpus](issues/06-build-compatibility-corpus.md) — Publishable four-class synthetic fixture pack (MANIFEST + Projects/goldens/traces/suite-map) with `compat` vs `secure-divergence` vs `deferred-gap` expectations; ZIP layouts remain gap-blocked.
- [Choose the clean-room architecture](issues/07-choose-clean-room-architecture.md) — Electron + React use a capability-scoped three-entry ProjectEngine, separate SessionEngine, direct compatible v8 codec, trusted catalogs, and hardened main/preload privilege seams.
- [Create the open-source project foundation](issues/08-create-open-source-project-foundation.md) — Apache-2.0/DCO governance, pinned CI, zero-known-vulnerability dependencies, license/provenance checks, CycloneDX SBOMs, hardened Electron Builder fuses, and protected signing/release gates establish the publishable implementation baseline.
- [Define malformed and legacy Project compatibility promises](issues/15-define-malformed-legacy-compatibility.md) — v8 compatibility, backed-up/idempotent v6/v7 repairs, safe unknown-field preservation, bounded decoding, structured diagnostics, atomic rollback, and read-only Recovery Mode define the fail-safe legacy boundary.
- [Close carbon-copy inventory gaps](issues/14-close-carbon-copy-inventory-gaps.md) — Notes is a Ticket projection; normalized archive layouts, an original CLI contract, network-silent icons, macOS-only widgets, Notes-only zen, and bounded undo/redo are locked in ten synthetic interaction traces and eight export contracts.
- [Define v1 localization depth](issues/16-define-v1-localization-depth.md) — Complete reviewed en-US/en-GB catalogs ship behind a typed, markup-free Locale Catalog with Intl formatting, safe fallback, RTL-ready layout, and pseudo-locale coverage; other languages wait for native review.
- [Implement the core project engine](issues/09-implement-core-project-engine.md) — Capability-scoped ProjectEngine with migration, Recovery Mode, trash-journal recovery, watchers, and atomic agent binding removal verified against the corpus.
- [Implement the desktop product](issues/10-implement-desktop-product.md) — ApplicationService, search/exports, Electron/PTY/updater, renderer/CLI surfaces, and E2E smoke verify the product shell.
- [Harden, package, and release](issues/11-harden-package-and-release.md) — Verify/audit/SBOM/package/checksum gates pass on Windows; updater install path restored; no remote/PR without authorization.

## Fog

- None remaining for v1 CSV/Jira/PDF/chart behavioral coverage beyond the corpus goldens and unit exporter suites.

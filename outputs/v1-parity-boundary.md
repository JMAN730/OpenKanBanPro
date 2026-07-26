# v1 Feature-Parity Boundary

Status: Adopted (grilling resolution of *Define the v1 feature-parity boundary*).
Scope: The concrete IN / DEFERRED / OUT contract that [Build a clean-room compatibility corpus](../.scratch/open-kanban-reconstruction/issues/06-build-compatibility-corpus.md) and [Choose the clean-room architecture](../.scratch/open-kanban-reconstruction/issues/07-choose-clean-room-architecture.md) build to.
Evidence basis: [product-behavior inventory](./product-behavior-inventory.md), [privileged-boundaries spec](./privileged-boundaries-spec.md) §5, [terminal & agent runtime spec](./terminal-agent-runtime-spec.md), [clean-room policy](./clean-room-policy.md).
Not legal advice.

---

## 1. Parity philosophy (locked)

| Decision | Choice |
|---|---|
| Success bar | **Carbon copy** of Kanban Pro 1.1.51’s inventoried product surface — not a trimmed “core” MVP. |
| Security posture | **Feature clone, hardened guts.** Match workflows/views/settings/exports/i18n/agents; IPC / filesystem / PTY / auth follow the P0/P1 strengthen list. User-visible failure-mode changes from hardening are **Security Divergences** (§5), not accidental drift. |
| Inventory gaps | **Best-effort IN** for the known surface. Unresolved gaps stay **DEFERRED** with follow-up research — they are not silent scope cuts and do not block claiming carbon-copy of *known* behavior. |
| Hard OUT carve-outs | Branding/trademarks; vendor Support/review funnel; insecure reference behaviors; vendor-tied network features. Companion CLI **IN under an original name** (not `kp`). |

Working name in docs remains “Open Kanban” until product naming fog clears; it is not a shipped trademark decision.

---

## 2. Classification legend

- **IN** — required for v1 release readiness; corpus and architecture must cover it.
- **DEFERRED** — intentionally post-v1 (or blocked on a gap ticket); must not be mistaken for OUT.
- **OUT** — must not ship; includes legal/clean-room bans and rejected insecure behaviors.

---

## 3. Platforms

| Item | Class | Notes |
|---|---|---|
| Windows desktop | **IN** | Primary reference platform (incl. ConPTY policy). |
| macOS desktop | **IN** | Including Spotlight integration (§7 inventory). |
| Linux desktop | **DEFERRED** | Not required for v1 carbon-copy bar; revisit after Win/macOS parity. |
| Mobile / web-only shell | **OUT** | Not in the reference product. |

---

## 4. Views and shell

| Item | Class | Notes |
|---|---|---|
| Board | **IN** | |
| List | **IN** | |
| Calendar | **IN** | |
| Notes | **IN** (best-effort) | Data model still a gap → follow-up research; ship a coherent Notes surface compatible with whatever model that research pins. |
| Gantt | **IN** | |
| Team (org chart) | **IN** | Including PNG/SVG export. |
| Relationship graph (“neuron”) | **IN** | |
| Zen mode | **IN** | Exact distraction scope may be inferred from strings until renderer gap closes. |
| Table view | **DEFERRED** | Labels/shortcut name unbound in reference; do not invent a Table view for v1 unless gap research proves it shipped. |
| Header chrome (view switcher, search, filters, notifications, selection, settings, theme, project switcher, zoom, window controls) | **IN** | Original branding/logo slots only — no upstream marks. |

---

## 5. Workflows

| Item | Class | Notes |
|---|---|---|
| Landing / Project lifecycle (create, open, quick-start, recent, cloud-folder hints, per-file timeouts) | **IN** | |
| Board & Column CRUD/sort/color/collapse | **IN** | |
| Ticket lifecycle (ranks, soft-delete trash, restore, undo/redo, watch/mute, in-use/read-only) | **IN** | |
| Subtasks (including convert-to-Ticket) | **IN** | |
| Markdown editor (Mermaid/tables/admonitions), comments, Activity Entries | **IN** | |
| Attachments, icons, avatars | **IN** | With path-confinement Security Divergences (§5). |
| Bulk selection | **IN** | |
| Members, hire wizard, mandates, Agent Bindings, CLI detection statuses | **IN** | Auto-exec of untrusted `agents.yaml` on open is **OUT** (Security Divergence); bindings still exist with explicit operator confirmation / allowlisted spawn. |
| Terminal Sessions (PTY, pop-out, recovery, transcripts, slash-commands) | **IN** | Hardened `pty:spawn` / cwd / env policy per §5. |
| Multi-machine coordination (machines, heartbeats, Leases, Conflicts) | **IN** | |
| Sprints | **IN** | |
| Epics | **IN** | |
| Deep links into Project/Ticket | **IN** | |

---

## 6. Settings

| Tab / area | Class | Notes |
|---|---|---|
| Display | **IN** | Original themes/assets only; no upstream glassmorphism pack copying. |
| Views | **IN** | |
| Fields (custom fields) | **IN** | |
| Profiles | **IN** | |
| Agents | **IN** | |
| Machines | **IN** | |
| Project Sync (provider detection / status) | **IN** | Detection and operator guidance; not a reimplementation of vendor cloud clients. |
| Notifications | **IN** | |
| Widgets | **IN** (best-effort) | Honor `isSupported`; OS matrix still a gap. |
| Shortcuts (fully rebindable) | **IN** | |
| Language | **IN** | See §8. |
| Export | **IN** | See §7. |
| Support | **IN** (rehomed) | Surface exists; **OUT** to ship upstream contact/FAQ/privacy/social/review URLs or copy. Replace with this project’s own materials when they exist. |
| Auto-update UX (banner, restart later/dismiss, post-update note) | **IN** | Own signed update provider — do not inherit upstream GitHub/updater config (Security Divergence). |
| App-store review prompt A/B | **OUT** | Vendor funnel. |

---

## 7. Exports

| Item | Class | Notes |
|---|---|---|
| Per-Ticket copy/save (MD, TXT, JSON, YAML, CSV, PDF) | **IN** | |
| Project-wide Markdown bundle, Obsidian vault, JSON snapshot, flat CSV, Jira CSV | **IN** | ZIP/archive layouts still a fixture gap — corpus must capture synthetic layouts, not proprietary samples. |
| Team chart PNG/SVG | **IN** | |
| User-facing HTML export | **OUT** | Inventory finds HTML only as PDF intermediate; do not add a user HTML export for “parity.” |

---

## 8. Search and localization

| Item | Class | Notes |
|---|---|---|
| FlexSearch modal (fields, boosts, snippets, ID priority, rebuild UX) | **IN** | Fresh implementation; do not copy proprietary index code. |
| macOS Spotlight deep-link indexing | **IN** | No-op elsewhere, as reference. |
| i18n architecture (39 locale codes, alias map, RTL ar/he, en-GB ultimate fallback, main-process translator) | **IN** | |
| Independently authored `en-US` / `en-GB` string catalogs | **IN** | |
| Remaining locale *content* completeness | **DEFERRED** | Recovered catalogs are reference-only and must not be copied. Missing locales fall back per the chain until independently authored. Shipping incomplete non-English catalogs is acceptable in v1; claiming “39 complete locales” is not required for v1. |
| Copying upstream translation catalogs or proprietary strings | **OUT** | Clean-room ban. |

---

## 9. Commands and CLI

| Item | Class | Notes |
|---|---|---|
| Native application menu + context menus | **IN** | |
| Search-as-quick-open (no generic command palette) | **IN** | Do not add a command palette for v1 “improvement.” |
| Companion CLI capability (detect/doctor/agents/leases/machines/sync/assign) | **IN** | Under an **original** binary/command name — not `kp` / Kanban Pro branding. Exact flags filled from inventory + gap research. |
| Upstream `kp` name and branding | **OUT** | |

---

## 10. Inventory gaps → DEFERRED research (not silent OUT)

These remain open from inventory §10; v1 proceeds on best-effort for the surrounding feature:

1. **Table view** — confirm absent vs unfinished → stays DEFERRED until proven.
2. **Notes data model** — distinct entity vs Ticket projection.
3. **Project-bundle ZIP layouts** — fixture capture for corpus.
4. **CLI flag/UX details** — binary absent in recovery.
5. **Icon auto-suggest provider** — if network/vendor-tied → **OUT** to call their service; replacement provider or local-only suggest is a separate post-decision. Default for v1: **OUT** to vendor network auto-suggest; optional local/no-op suggest may ship.
6. **Renderer physics / zen scope / undo depth** — match where testable; otherwise DEFERRED precision.
7. **HTML export confirmation** — treated OUT as user-facing (§7).
8. **Review prompt triggers** — OUT with the funnel.
9. **Widget OS support matrix** — best-effort IN where gated true.

Follow-up ticket: *Close carbon-copy inventory gaps*.

---

## 11. Security Divergences (intentional non-parity)

v1 **must not** reproduce these reference behaviors. Corpus cases that depend on them are classified as *secure-divergence* tests (expect hardened behavior), not compatibility failures.

| # | Divergence | Source |
|---|---|---|
| SD-1 | No unconfined generic `fs:*` / `file:readAsDataUrl` over arbitrary absolute paths — project-root or dialog-selected paths only | privileged-boundaries P0 |
| SD-2 | Attachment/asset filenames sanitized; canonical-prefix containment under project roots | privileged-boundaries P0 |
| SD-3 | Custom asset protocol authorizes by canonical containment, not substring | privileged-boundaries P0 |
| SD-4 | `pty:spawn` allowlisted / operator-confirmed; `cwd` confined; Windows shim quoting hardened | privileged-boundaries P1 + runtime spec |
| SD-5 | IPC channel allowlist + schema validation (+ sender checks on privileged channels) | privileged-boundaries P1 |
| SD-6 | Untrusted-project `agents.yaml` does **not** auto-exec on open | runtime spec security extension |
| SD-7 | Session env-policy file not writable via unconfined fs; deny-wins persistence redaction remains default | runtime spec |
| SD-8 | Updater uses this project’s pinned signed provider — not upstream GitHub/updater defaults | privileged-boundaries P1 |
| SD-9 | Preserve sandbox / contextIsolation / no nodeIntegration; external URL scheme allowlist; `execFile` CLI detection; `terminal:inject` guards | privileged-boundaries P0 preserve |

Live PTY environment remains full parent env (reference behavior) unless a future ticket deliberately changes it; only persisted state is redacted.

---

## 12. v1 acceptance gloss

v1 is ready when:

1. Every **IN** row above has corpus coverage and an implementation path under the chosen architecture.
2. Every **Security Divergence** is enforced and tested.
3. Every **DEFERRED** row is explicitly listed in release notes as not promised.
4. Nothing in **OUT** ships (marks, vendor funnels, insecure guts, copied catalogs, user HTML export, `kp` name).

This boundary does **not** decide desktop stack, product name, or Linux timing — those remain map fog / later tickets.

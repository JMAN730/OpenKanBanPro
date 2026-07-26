# Terminal & Agent Runtime Spec — PTYs, Sessions, CLI Detection, Bindings

Ticket: **Terminal and agent runtime behavior of Kanban Pro 1.1.51**. This is an
independently authored behavioral specification for the open-source reconstruction.
It records observable contracts (file layouts, IPC semantics, timings, state machines)
from the quarantined reference bundle at `work/recovered/`. No proprietary code or prose
is reproduced; identifiers (IPC channel names, file names, JSON keys, env var names) are
recorded as factual interface surface. Vocabulary follows `CONTEXT.md` (Project, Ticket,
Member, Agent Binding, Session, Lease, Conflict).

Cross-references: persistence shapes are in `project-file-format-spec.md` (§Sessions and
coordination) and are not restated; user-visible behavior is in
`product-behavior-inventory.md`; the IPC/security boundary is in
`privileged-boundaries-spec.md` (§2.3–§2.5, §3.B3/B4, §5). This spec covers runtime
*behavior* those documents reference.

Citation convention: bracketed paths are relative to
`work/recovered/app/dist/electron/`. All main-process services cited are compiled but
unminified TypeScript output with intact identifiers and doc comments; the renderer is
minified and is NOT used as evidence (see §10).

---

## 1. PTY spawn and lifecycle

Owner: the Electron main process (`electron/services/pty-manager.js`). PTYs deliberately
live in main, not the renderer, so window pop-out/pop-in and hot reloads never kill the
child process; renderers are mere subscribers by PTY id.

### 1.1 Spawn contract (`pty:spawn`)

- Channel `pty:spawn(options)` → returns a handle `{ id, pid, cwd, command, args, label,
  memberId, runtimeId, sessionId, ticketId, spawnedAt }` [`electron/main.js` handler
  ~L2382; `pty-manager.js` `spawnPty`].
- PTY ids are minted in-process as `pty_<epoch-base36>_<counter-base36>`; uniqueness is
  process-local only [`pty-manager.js` `mintPtyId`].
- Backend is `node-pty` with `name: 'xterm-256color'`. `cols`/`rows` are floored and
  clamped to ≥ 1 at spawn and on resize [`pty-manager.js` `spawnPty`, `resizePty`].
- `cwd` is taken verbatim from the caller. No confinement is applied (see
  privileged-boundaries-spec §5 item 9).
- Before returning, main (best-effort, non-blocking failure): writes the
  `kp-context.json` manifest and, for ticket-bound sessions, generates
  `KP-CONTEXT.md`/`KP-CONTEXT.json` synchronously so the agent sees fresh context at
  startup (§7), then emits a `session.start` audit receipt when the spawn is persistent
  [`electron/main.js` ~L2396–2488].
- v1.1.51 behavioral fix: the spawn handler does NOT auto-attach the sender. The renderer
  must subscribe to `pty:event:<id>` first, then call `pty:attach`, whose synchronous
  scrollback snapshot guarantees pre-attach bytes are delivered exactly once. (Electron
  does not buffer sends on listenerless channels; auto-attach dropped the first frames —
  on Windows the ConPTY DSR — producing permanently silent terminals in ≤ 1.1.50)
  [`electron/main.js` comment at the spawn handler].

### 1.2 Shell and command resolution

- When `command` is empty/omitted, main resolves the default interactive shell:
  Windows → `%COMSPEC%` if set, else the literal `pwsh.exe`; POSIX → `$SHELL` if set,
  else `zsh`. Resolution is a preference string handed to node-pty's PATH lookup, not a
  filesystem probe [`pty-manager.js` `resolveDefaultShell`].
- ConPTY policy (Windows): `useConpty: true` only on build ≥ 17763 (Windows 10 1809),
  parsed from the third dot-segment of `os.release()`; older builds force
  `useConpty: false` (WinPTY fallback). `conptyInheritCursor` is deliberately never set —
  it withheld all child output pending a `\x1b[6n` reply and deadlocked GUI-hosted
  terminals in ≤ 1.1.50 [`pty-manager.js` `isConPtyCapable`, `spawnPty`].
- Windows batch-shim wrap: commands whose basename ends `.cmd`/`.bat`, or is
  extension-less, are re-hosted as `%COMSPEC% /d /s /c "<quoted tail>"` because
  CreateProcessW only launches PE binaries (npm shims are batch files). The tail is one
  raw string with space-only quoting; `.ps1` shims and args containing double quotes pass
  through unescaped (documented non-goal; security note in privileged-boundaries-spec
  §3.B3). The returned handle keeps the operator-truthful original `command`
  [`pty-manager.js` `resolveWindowsSpawn`].
- No shell-escaping is performed anywhere on the spawn path — the security posture is
  "trust the caller"; production callers pass canonical Tier-1 CLI names or the default
  shell [`pty-manager.js` `spawnPty` doc comment].
- First-output latency is logged (spawn→first chunk ms) as a remote diagnostic for
  output-withhold regressions; `KP_PTY_DEBUG=1` adds per-chunk length/seq logging, never
  content [`pty-manager.js`].

### 1.3 Write / resize / kill / exit

- `pty:write(id, data)` forwards raw UTF-8 to stdin; unknown ids warn and no-op (a
  renderer may briefly hold a stale id across a pop-out handoff)
  [`pty-manager.js` `writeToPty`].
- `pty:resize(id, cols, rows)` clamps to ≥ 1, no-ops when unchanged, calls
  `pty.resize` (node-pty sends SIGWINCH), and debounce-patches `{cols, rows}` into the
  session's `state.json` when persistent [`pty-manager.js` `resizePty`].
- `pty:kill(id, signal)`: on Windows the signal is always dropped (node-pty's
  WindowsTerminal throws on any truthy signal — argless kill hard-kills via the
  ConPTY/WinPTY agent handle); on POSIX the default is `SIGTERM`
  [`pty-manager.js` `resolveKillSignal`, `killPty`].
- Exit: node-pty's exit callback classifies the terminal state — `exited` iff
  `exitCode === 0` and signal is absent/0, otherwise `failed` — then dispatches a final
  event `{ kind: 'exit', exitCode: number|null, signal: string|null }` to subscribers,
  stops the heartbeat, and finalizes the persisted session with the exit code/signal
  (§3). The in-memory session record lingers 10 s after exit so a pop-in renderer can
  replay the last frame, then is GC'd [`pty-manager.js` exit handler].

### 1.4 Attach / detach / subscriber fan-out

- `pty:attach(id)` returns `{ ok: false, reason: 'unknown_id' }` or
  `{ ok: true, scrollback, state }` synchronously, adds the sender to the subscriber set,
  clears the orphan clock, and auto-detaches on the WebContents `destroyed` event.
  Multiple renderers may subscribe to one PTY (main window + pop-out during handoff);
  one renderer may subscribe to many PTYs [`pty-manager.js` `attachWebContents`].
- Events fan out on the per-id channel `pty:event:<id>` (`ptyEventChannel` in
  `shared/kp-shim/pty-types.js`), each stamped with protocol version 1 and a
  per-session monotonically increasing `seq`. Event kinds: `data`, `state`, `exit`
  (plus the synchronous attach snapshot). Destroyed subscribers are pruned defensively
  during dispatch [`pty-manager.js` `dispatch`].
- `pty:list()` returns snapshots of every live PTY (id, pid, state, command, args, cwd,
  cols/rows, label, member/runtime/session/ticket ids, spawnedAt, subscriberCount,
  scrollbackBytes), sorted by `spawnedAt` ascending; the renderer calls it on boot/hot
  reload to repopulate terminals [`pty-manager.js` `listPtys`].

### 1.5 Scrollback and orphan GC

- Per-PTY in-memory scrollback ring: cap 1 MiB of UTF-16 chars
  (`KP_PTY_DEFAULT_SCROLLBACK_BYTES`), trimmed from the front without code-point-boundary
  care (xterm.js tolerates a truncated leading escape) [`pty-types.js`;
  `pty-manager.js` `appendScrollback`].
- Orphan GC: when the last subscriber detaches, an `orphanedSince` clock starts; a
  60-second sweep kills any PTY with zero subscribers for longer than
  `KP_PTY_ORPHAN_TTL_MS` = 30 minutes [`pty-types.js`; `pty-manager.js`
  `startOrphanGc`, `detachWebContents`]. This is a *local* liveness guard, distinct from
  the multi-machine orphan detection in §4.

### 1.6 In-process PTY state machine

States: `idle → running → exited | failed`. `idle → running` on the first output byte.
A `needs_attention` state exists in the vocabulary but v1.1.51 never produces it: the
prior silence heuristic (quiet ≥ 4 s ⇒ attention) was removed as pure false positives on
a prompt-at-rest; the state is reserved for a future explicit prompt-detector. State
changes dispatch `{ kind: 'state' }` events so the renderer's toolbar pill needs no
buffer parsing [`pty-manager.js` `bumpStateOnData`, `transitionState`, module header].

### 1.7 Pop-out / pop-in

`pty:popOut(id)` detaches the calling renderer and opens a detached BrowserWindow
routed to `#/terminal/detached/<id>`; resolves true once loaded. `pty:popIn(id)` closes
the detached window; the main renderer re-attaches via `pty:attach` when its panel
remounts. The PTY itself is untouched throughout [`electron/main.js` ~L2536–2557].

---

## 2. Transcripts

Owner: `electron/services/session-store.js`; constants in
`shared/kp-shim/session-types.js`.

- Capture point: the PTY data callback calls `appendTranscript(sessionId, chunk)` for
  persistent sessions only [`pty-manager.js` onData].
- Buffering: chunks accumulate in an in-memory per-session buffer and flush via
  `fs.appendFile` after a 50 ms debounce (`KP_SESSION_DEBOUNCE_TRANSCRIPT_MS`). Crash
  loss bound: at most one debounce window of output [`session-store.js`
  `appendTranscript`, module header].
- Rotation: when the live `transcript.log` reaches 5 MiB
  (`KP_TRANSCRIPT_ROTATION_BYTES`) after a flush, it is renamed to
  `transcript.log.<seq>` (seq = highest existing + 1, recovered by directory scan on
  re-open), a fresh empty live file is created, and the rotated chunk is gzipped in the
  background to `transcript.log.<seq>.gz` (raw deleted only after successful gzip; on
  gzip failure the uncompressed chunk is retained — data loss is never traded for
  compression) [`session-store.js` `flushTranscript`, `rotateTranscript`,
  `gzipRotatedChunk`, `highestRotationSeq`].
- Replay: `session:getTranscript` returns
  `{ sessionId, chunks: [{kind: 'live'|'rotated', sequence, bytes, text}], totalBytes }`
  — live chunk first, then rotated chunks newest-first, gz chunks gunzipped to UTF-8;
  unreadable chunks are skipped with a warning [`session-store.js` `getTranscript`].
- Recovery tail: `sessions:readTranscriptTail(projectPath, sessionId, maxChars=2000)`
  joins all chunks, strips ANSI escapes, trims, and returns the last N chars — the input
  to recovery replay (§4.4) [`session-store.js` `readTranscriptTail`;
  `shared/kp-shim/conversation-capture.js` `stripAnsi`, `composeReplayPrompt`].
- Live reattach within one app run replays from the in-memory 1 MiB scrollback (§1.5),
  not from disk; disk transcripts serve cross-restart resume, the session browser, and
  recovery.
- VCS hygiene: `.kanban/.gitignore` (seeded/self-healed on every load) excludes
  `sessions/*/transcript.log`, `sessions/*/transcript.log.*`, `sessions/_archive/`, plus
  every per-machine path (`.cache/`, `sessions/`, `machines/`, `leases/`, `heartbeats/`,
  `conflicts/.scratch/`, `sync-exclusions-applied.json` globs)
  [`session-store.js` `ensureKanbanGitignore`; `shared/kp-shim/per-machine-paths.js`].

---

## 3. Session persistence

File shapes are specified in project-file-format-spec §Sessions; this section fixes the
*when/how*.

- A PTY is persistent iff the spawn carries both `projectPath` and `sessionId`
  (`projectPath` defaults to the active project in the `pty:spawn` handler, so every
  `<kp-terminal>` launch persists; a truly ad-hoc PTY writes nothing). `ticketId` is
  optional: absent ⇒ `kind: 'agent-shell'`, present ⇒ `'ticket-bound'`
  [`pty-manager.js` `spawnPty` persistence gate; `electron/main.js` spawn handler].
- `openSession` is idempotent: it mkdirs `.kanban/sessions/<id>/`, writes `meta.json`
  and `state.json` atomically (tmp + rename, registered in the file-watcher's
  `pendingWrites` echo-suppression set), touches empty `transcript.log`/`events.ndjson`,
  and appends a `session.opened` event — or, when a prior `meta.json` exists, preserves
  `started` and `pinned`, resets `state` to `'open'`, and appends `session.resumed`
  instead. Transcript/rotation bookkeeping is re-seeded from on-disk sizes
  [`session-store.js` `openSession`].
- `state.json` writes are debounced 500 ms (`KP_SESSION_DEBOUNCE_STATE_MS`) and are
  read-merge-rewrite with `lastActiveAt` refreshed on every flush. Patches come from
  resize (`cols`/`rows`) and conversation-id capture (§4.3)
  [`session-store.js` `updateSessionState`, `flushState`].
- `envFiltered` in `state.json` is the redacted env (§8), computed once at open.
- Close: on PTY exit, `closeSession` flushes both writers, sets
  `state: 'closed'`, `closedAt`, `exitCode`, `exitSignal`, appends `session.closed`, and
  drops the writer. `session:close` from the UI closes with `exitCode: null` and is
  idempotent against a later real exit [`session-store.js` `closeSession`;
  `electron/main.js` `session:close`].
- `suspendSession` exists (`state: 'suspended'`, `session.suspended` event) but is
  documented as currently unused/forward-compatible [`session-store.js`].
- Listing: `session:list` scans `.kanban/sessions/` (plus `_archive/` on request),
  silently skips malformed metas, computes `transcriptBytes` (live + rotated) and
  `ttlExpired` (unpinned, closed/suspended, `lastActive` older than 30 days —
  `KP_SESSION_TTL_MS`), and sorts by `lastActive` descending
  [`session-store.js` `listSessions`, `metaToSnapshot`].
- Archive lifecycle: `archiveSession` stamps `state: 'archived'` then renames the whole
  directory into `sessions/_archive/<id>/`; `unarchiveSession` renames back and stamps
  `'closed'`. `archiveExpiredSessions` is *surfacing-first*: it returns the expired list
  for an operator banner and only auto-archives when explicitly asked
  (`autoArchive: true`); pinned sessions are never touched. `deleteSession` is a hard
  recursive rm with no archive copy [`session-store.js`].
- App-quit durability: `window-all-closed` and `before-quit` both run
  `resetPtyManager()` (kills every live PTY so node-pty leaks nothing) and
  `resetSessionStore()` (flushes pending transcript/state debounces). POSIX
  SIGINT/SIGTERM/SIGHUP are translated into `app.quit()` with a 5 s force-exit safety
  net so the same cleanup chain runs on Ctrl+C and OS shutdown; a dev-only POSIX
  watchdog quits when the launch parent dies (ppid reparenting poll)
  [`electron/main.js` ~L3765–3911].
- What survives restart: everything on disk — meta/state/transcripts/events, pins,
  archives. What does not: the PTY child processes themselves (killed on clean quit,
  abandoned by the OS on crash), the in-memory scrollback, and up to one debounce window
  of transcript/state.

---

## 4. Recovery, heartbeats, machine identity

### 4.1 Machine identity

- `machineId` = first 12 lowercase hex chars of
  `sha256(hostname + "\n" + platform + "\n" + arch)` — stable per host, PII-free (no
  username), LF-joined to prevent cross-field collisions. Cached per process. A legacy
  8-hex fingerprint (`sha256(hostname + username)`) survives only for one-time profile
  auto-association [`shared/kp-shim/machine-id.js`].
- Machine registry: on every project load, `registerCurrentMachine` CAS-upserts
  `.kanban/machines/<machineId>.json` with hostname/platform/arch, OS username as
  `owner`, a probed Tailscale tag (`tailscale status --json`, 3 s timeout), capabilities
  (total memory, CPU count, docker/wasmtime presence via `which`/`where`, 2 s timeouts),
  preserved `labels`/`createdAt`, and fresh `lastSeen`; entries unseen for 30 days are
  GC'd [`electron/services/machine-registry.js`;
  wired in `project-manager.js` `loadProject` ~L903].

### 4.2 Heartbeats

- Every persistent PTY starts a heartbeat on spawn and stops it on exit
  [`pty-manager.js`]. The service writes `.kanban/heartbeats/<sessionId>.json` via the
  CAS writer every 10 s (test: 5 s) with
  `{ sessionId, machineId, memberId, ticketId, startedAt (preserved), lastBeatAt,
  ttlSec: 30, conversationId (preserved), channelBrokerHealth (preserved) }`
  [`electron/services/heartbeat-service.js` `writeBeat`, TICK_MS/TTL_SEC].
- Graceful stop deletes the file (lockfile-guarded delete); the start-side re-entrancy
  guard deliberately does NOT delete (a fixed race that intermittently deleted a
  just-written beat). Beats older than 1 hour are GC'd on project load
  [`heartbeat-service.js` `startHeartbeat` comment, `stopHeartbeat`,
  `gcStaleHeartbeats`].

### 4.3 Conversation-id capture

- At spawn, a capture pattern is resolved from the runtime's registry entry when its
  resume capability is `kind: 'flag'` with a capture block (in the shipped registry only
  `claude`: pattern `Session ID: ([a-f0-9-]{36})`, resume flag `--resume`, on-missing
  policy "replay transcript as context") [`pty-manager.js` `resolveCapturePattern`;
  `kp/templates/tier1-cli-registry.js`].
- PTY output is accumulated in a bounded 8 KiB tail buffer until the pattern's first
  capture group matches once; the id is then patched into `state.json`
  (`conversationId`) and into the session's heartbeat file. Single-shot per session
  [`pty-manager.js` `tryCaptureConversationId`, CAPTURE_BUFFER_MAX;
  `heartbeat-service.js` `patchConversationId`].

### 4.4 Orphan detection and the recovery flow

- Cross-machine orphan detection is lease-driven, not heartbeat-driven: a 15 s sweep
  (test: 3 s), started per project on load, walks `.kanban/leases/`; any lease past
  `expiresAt` whose holder `sessionId` has not already been reported emits one
  `events:session-orphaned` push to the renderer [`electron/services/lease-service.js`
  `sweepStaleLeases`, `initLeasesForProject`; listener wired in `electron/main.js`
  `whenReady`].
- The orphan event is enriched best-effort from three files: the session's heartbeat
  (conversationId), its `state.json` (cwd, runtimeId, lastActiveAt, conversationId
  fallback), and the holder's machine record (hostname; falls back to the first 8 chars
  of the machineId). Payload: `{ sessionId, ticketId (parsed from a `ticket/…` lease
  resource), machineId, memberId, projectPath, conversationId, cwd, runtimeId, hostname,
  orphanedAt (= lease expiry), lastActiveAt }` [`lease-service.js` `enrichOrphanEvent`].
- The renderer's recovery dialog (minified; behavior inferred from the main-process
  surface it calls) then either:
  - resumes: spawns a *new* session (new `sessionId`), using the runtime's resume flag +
    captured conversation id when available, else injecting the ANSI-stripped transcript
    tail (`sessions:readTranscriptTail`, default 2000 chars) as first-prompt context;
    it records `audit:recoveryResume` → verb `session.recovery_resume` with
    `{ sessionId, newSessionId, boundMemberId, conversationId, runtimeId, source }` and
    the sha256 of the new session's `state.json`; or
  - dismisses: `audit:recoveryDismiss` → verb `session.recovery_dismissed`
  [`electron/main.js` ~L2942–3014; registry `resumeCapability` blocks].
- `audit:terminalBind` (verb `terminal.bind`, args include `rebind` and `source`) records
  binding/rebinding a live terminal to a ticket [`electron/main.js` ~L2968].
- Crash vs clean quit: on clean quit every live PTY is killed and sessions are flushed
  (§3); heartbeats are deleted per-PTY-exit. On crash, PTY children die with the app (or
  are abandoned), heartbeat files stop beating and linger until the 1 h GC, leases
  expire by TTL (≤ 60 s), and the next machine to sweep raises the orphan event. Session
  `meta.json` remains `'open'` after a crash until a resume rolls it (`session.resumed`)
  or the operator closes it.
- Note: a `session:resume` channel name exists in the session channel registry
  [`shared/kp-shim/session-types.js`] but no `ipcMain.handle('session:resume')` is
  registered in `main.js`; resume is implemented as a fresh `pty:spawn` against a new or
  existing session id (openSession's idempotent re-open path). Flagged in §10.

### 4.5 Injection quiescence

All programmatic terminal writes (persona bootstrap, recovery replay, install-command
paste) are gated by the renderer polling `pty:lastDataAt(sessionId)` and a pure check
`now - lastDataAt >= quietMs` (~600 ms per the pty-manager doc) so injected bytes never
interleave with the agent's startup-banner cursor sequences at the PTY layer
[`shared/kp-shim/pty-quiescence.js`; `pty-manager.js` `getLastDataAt`;
`electron/main.js` `pty:lastDataAt`].

---

## 5. CLI detection

Owner: `electron/services/cli-detection.js` (engine), `cli-detection-cache.js`
(per-machine cache), `cli-detection-runner.js` (orchestrator).

### 5.1 What is probed

- The probe set is `tier1Recognised` from the project's validated `agents.yaml` — i.e.
  the operator-extensible registry, not a hardcoded list. The shipped default registry
  (`kp/templates/tier1-cli-registry.js`, seeded verbatim into new projects) contains
  nine entries: `claude` (bin `claude`), `codex`, `cursor-agent`, `aider`, `amp`,
  `opencode`, `agy` (Antigravity), `omc`, `goose` — each with `bin`, `versionCommand`
  (argv array), per-OS install commands, vendor accent metadata, optional `envVar`
  (e.g. `ANTHROPIC_API_KEY`), optional `dependsOn`, and a `resumeCapability`
  declaration (`flag` with capture only for `claude`; `implicit` for `aider`; `unknown`
  with research notes for the rest). Internal comments say "ten canonical" while the
  array holds nine — see §10.

### 5.2 Probe mechanics

Per entry (`detectOne`, never throws):
1. PATH lookup via `execFile` of `which` (POSIX) / `where.exe` (Windows) — no shell;
   first non-empty stdout line wins. A `bin` containing path separators is trusted as a
   literal path and skipped past lookup [`cli-detection.js` `resolveOnPath`].
2. Version probe: `execFile(versionCommand[0], versionCommand.slice(1))` with per-entry
   timeout (default 3000 ms), `maxBuffer` 64 KiB, `killSignal: 'SIGTERM'`,
   `windowsHide`, and the hydrated login-shell env (GUI-launched apps inherit a
   deficient PATH; a one-time hydration repairs it — `path-hydration.js`, warmed at app
   ready). A belt-and-braces wall-clock guard (`timeout + 500 ms`) kills and resolves
   even if the option is ignored [`cli-detection.js` `execFileSafe`,
   `defaultDetectionDeps`; `electron/main.js` `whenReady`].
3. Version parse: first semver-ish match per line of stdout
   (`\d+\.\d+(\.\d+)?([.+-]suffix)?`), skipping pure `YYYY-MM-DD` lines. Parse failure is
   NOT a detection failure — the result stays `ok: true` with `version: null`
   ("detected, version unknown" is a mandated usable state)
   [`shared/kp-shim/version-parser.js`; `cli-detection.js`].

Result statuses: `ok: true` (with `path`, `version|null`) or `ok: false` with `reason`
one of `not_on_path` | `timeout` | `version_command_failed`. `not_on_path` results also
carry `foundAt` from a secondary probe of well-known install dirs, so the UI can say
"installed but off PATH" instead of prescribing an install
[`cli-detection.js` `notOnPath`, `isFailure`].

Hardening: argv tokens are rejected if non-string or containing NUL (surfaces as
`version_command_failed`, never aborts the sweep); a full sweep (`detectAll`) runs all
entries in parallel and one hung CLI cannot block project load (per-entry timeouts; the
5 s `DEFAULT_DETECTION_BUDGET_MS` is informational only) [`cli-detection.js`].

### 5.3 Cache, cadence, callers

- Results persist per machine at `.kanban/.cache/cli-detection-<machineId>.json` with
  `{ version: CLI_DETECTION_CACHE_VERSION, machineId, refreshedAt, results[] }`.
  Reads reject missing/unparseable files, future schema versions, and machineId
  mismatches ("wrong file" tamper check) — all return null, never throw. Writes are
  tmp+rename, serialized per project by an in-process promise chain, echo-suppressed via
  `pendingWrites` [`cli-detection-cache.js`].
- Rationale for a separate gitignored file (not an `agents.yaml` block): detection is
  per-machine truth; keeping it out of the shared registry avoids sync conflicts, write
  amplification, and stale foreign-machine litter [`cli-detection-cache.js` header].
- Stale caches keyed under foreign/legacy machine ids are deleted on project load
  [`cli-detection-cache.js` `cleanupStaleCliDetectionCaches`; `project-manager.js`].
- Callers of the single orchestration point `detectAndPersist`: the `agents:detect` IPC
  (Settings panel + hire wizard), the `kp agents detect` verb, and a project-load sweep
  debounced to ≥ 30 s per project (fire-and-forget). `detectAndPersist` seeds
  `agents.yaml` if missing, reconciles it, and throws a typed error when the file is
  quarantined (Settings shows a banner; the CLI exits 3)
  [`cli-detection-runner.js`; `project-manager.js` `scheduleCliDetectionSweep`].
- The file watcher pushes `watcher:cliDetectionChanged` when the cache file lands, so
  renderers refresh without polling [`project-manager.js` comment].
- `agents:probeBinaryOnPath(bin)` exposes the single-binary lookup (used e.g. to check
  whether the `kp` CLI itself is on PATH) [`cli-detection.js` `findBinaryOnPath`].

---

## 6. Member ↔ agent bindings

Data model: `agents.yaml` (`memberBindings: [{ memberId, runtimeId, … }]`, declared
machine-local by `syncRules`), member files (`recommendedRuntime` as the project-shared
default), and the three-tier runtime registry. Identifiers all match
`^[a-z][a-z0-9_-]{0,63}$` [`shared/kp-shim/agents-yaml-types.js`].

- Semantics: a Member's `recommendedRuntime` is the portable suggestion; a
  `memberBindings` row is the per-machine override actually used at launch. Binding
  resolution for spawn is `agents:lookupBinding(memberId)` → the binding row enriched
  with which tier owns the `runtimeId` and, for tier-3, the literal spawn `command`
  (tier-1 commands come from the canonical registry; tier-2 has no command by design).
  Returns null when the doc is unseeded/quarantined or no row matches
  [`electron/main.js` ~L3125 and its doc comment].
- Writes (`upsertMemberBinding` / `removeMemberBinding`):
  1. serialized per project in-process;
  2. guarded cross-machine by the `agents-yaml` lease (TTL 30 s, holder keyed by
     machineId so same-machine re-entry renews; a live foreign holder yields a clear
     retryable error);
  3. seed-if-missing, then reconcile from disk (never clobber an external edit; throw if
     quarantined — the operator must fix the file first);
  4. replace-or-append (or filter-out) the row, re-validate the whole doc, serialize
     with a stable header comment, atomic-write preserving existing CRLF, re-reconcile
     to refresh in-memory state and emit the watcher event
  [`electron/services/agents-yaml-manager.js` `upsertMemberBinding`,
  `removeMemberBinding`].
- Audit: `agents.binding.add` / `agents.binding.remove` receipts (best-effort) with the
  post-write hash of `agents.yaml`; deprecation-driven migration uses the distinct verb
  `agents.binding.migrate` via `agents:rebindMember`, which (a) verifies the member's
  current `recommendedRuntime` still equals the expected old runtime (precondition-drift
  rejection), (b) saves the member with the new runtime, (c) upserts the binding
  [`electron/main.js` ~L3043–3204].
- Removal trigger: converting a member from agent to human removes its binding row
  [`agents-yaml-manager.js` `removeMemberBinding` doc].
- Quarantine gating: while `agents.yaml` is malformed, the in-memory doc is null, so
  binding lookup returns null, binding writes throw, and CLI detection refuses to run —
  session *launch* for bound members degrades to whatever the renderer does without a
  binding (unverifiable, minified). Quarantine appends `{ ts, reason, issues }` NDJSON to
  `.kanban/agents.yaml.quarantine.log` and pushes `watcher:agentsYamlQuarantined` /
  `watcher:agentsYamlValid` banners; the operator file is never modified
  [`agents-yaml-manager.js` `reconcileAgentsYaml`, `quarantineCurrent`].
- Mandates: free-form prose on the member record; editable via `members:updateMandate`
  (which routes through the member store's validated, lease-and-audit write path and
  surfaces typed `MemberWriteError`s). Mandates gate nothing mechanically — they reach
  the agent as context: `KP_MEMBER_MANDATE` env (verbatim), the KP-CONTEXT "primary
  purpose" section, the kp-context.json manifest, dossiers, and the persona bootstrap
  [`electron/main.js` ~L2760; §7–§8].
- Persona bootstrap: for agent members with any of persona/mandate/role, launched on an
  interactive runtime (`claude`, `codex`, `goose` only — bare shells and short-lived
  tier-2 "claw" processes are excluded), the renderer composes a first-turn message
  (marked as a session bootstrap; pointer to the member's dossier when one exists,
  inline persona/mandate otherwise) and injects it newline-stripped so the operator
  confirms with Enter [`shared/kp-shim/persona-bootstrap.js`].

---

## 7. Generated context files

All generators share the same hygiene: atomic tmp+rename, `pendingWrites`
echo-suppression, content-freshness checks so no-op regenerations don't touch mtimes,
and debounced (2 s) watcher-driven refresh with pending jobs cancelled on project close
and app quit [`kp-context-generator.js`, `agent-files-generator.js`,
`dossier-generator.js`, `organogram-generator.js`, `mapping-generator.js`;
`electron/main.js` window-all-closed/before-quit].

Project-root files (written on project initialize and every load):

- `README.md`, `CLAUDE.md`, `AGENTS.md`, `.github/copilot-instructions.md` — all
  deterministically derived from one canonical agent ruleset (§§1–18: data conventions,
  team graph, CLI bootstrap with install tables generated from the Tier-1 registry, the
  forward-looking `kp` shim contract, KP-CONTEXT contract, and "ticket file is your
  working memory" discipline). `CLAUDE.md` = auto-gen header + full ruleset; `AGENTS.md`
  adds an AGENTS.md-standard banner; the Copilot file is a < 40-line pointer summary.
  Writes are skipped when byte-identical. A pre-pass enforces exact-uppercase
  `AGENTS.md` (unlink on case-sensitive FS, two-step recase rename on case-insensitive)
  [`agent-files-generator.js`].
- `MAPPING.md` — auto-generated token-efficient ticket index, regenerated on load and
  debounced on ticket changes [`mapping-generator.js`; ruleset §10 references].
- `ORGANOGRAM.md` — team-graph projection from member files + the validated
  `agents.yaml` doc [`organogram-generator.js`; `project-manager.js` load sequence].
- `team/<slug>.md` — per-agent dossiers (agents only; humans excluded), pruned when the
  member disappears. Freshness = stamp-version header match AND dossier mtime newer than
  both the source member file and the newest `skills/<id>/SKILL.md` mtime (skill-catalog
  edits re-project into dossiers) [`dossier-generator.js`;
  `shared/kp-shim/dossier-path.js` `DOSSIER_DIR = 'team'`].

Per-session files under `.kanban/sessions/<sessionId>/`:

- `KP-CONTEXT.md` + `KP-CONTEXT.json` — identity-stamped context envelope: identity
  table (`KP_PROJECT`, `KP_PROJECT_PATH`, `KP_BOARD_PATH`, `KP_TICKET_ID`,
  `KP_MEMBER_ID`, `KP_PROFILE`, `KP_MACHINE_ID`, `KP_SESSION_ID`, `KP_SESSION_DIR`,
  `KP_RUNTIME_ID`), board, active ticket body, neighbour tickets, verbatim
  README/CLAUDE/AGENTS rules, and the team slice. The JSON twin wraps the envelope with
  `{ meta: { generatedAt, generator, contentHash }, envelope }` in canonical
  stringification; regeneration is skipped when the sha256 envelope hash and context
  version match the prior JSON (deterministic: same inputs ⇒ same hash ⇒ no write).
  Generated synchronously before `pty.spawn` for ticket-bound sessions (closing the
  first-spawn freshness race), skipped for agent-shell sessions (no active ticket), then
  kept fresh by watcher-driven debounced regeneration on board/ticket/member/rules
  changes. Sessions discovered = any `state.json` with a ticketId; malformed state files
  are skipped silently [`kp-context-generator.js`; `electron/main.js` spawn handler].
- `kp-context.json` (distinct from `KP-CONTEXT.json`) — a schema-versioned member/team
  manifest for Kanban-aware runtimes: bound member (persona/mandate/runtime), its
  manager and direct reports, and a team snapshot capped at 200 members with a
  `truncated` flag and edges only between snapshotted endpoints. Written best-effort
  before every persistent spawn; its path is advertised to the child as
  `KP_MEMBER_CONTEXT_PATH` [`electron/services/kp-context-manifest.js`;
  `electron/main.js` `buildPtyKpEnv`].

---

## 8. Environment handling and redaction

Two distinct env surfaces exist; conflating them is the classic implementation error.

### 8.1 Live PTY env (NOT redacted)

The child inherits every string var of `process.env`, merged with the caller-supplied
`env` (caller wins; `undefined` extras delete keys rather than becoming the literal
string "undefined") [`pty-manager.js` `mergeEnv`]. Main adds defaults first
(`buildPtyKpEnv` in `electron/main.js`):

- `PATH` prepended with the bundled `kp` CLI directory, based on the hydrated
  login-shell PATH (not the deficient GUI-inherited one);
- `KP_PROJECT_PATH`, `KP_SESSION_ID`, `KP_MEMBER_ID`, `KP_MACHINE_ID`;
- member envelope when bound: `KP_MEMBER_NAME`, `KP_MEMBER_KIND`, and (if set)
  `KP_MEMBER_PERSONA`, `KP_MEMBER_MANDATE` (verbatim free-form prose),
  `KP_MEMBER_REPORTS_TO`, `KP_MEMBER_RUNTIME_ID`;
- `KP_MEMBER_CONTEXT_PATH` pointing at the session's `kp-context.json`.

The live child deliberately keeps the full parent env (agents need real credentials);
redaction applies only to persistence (privileged-boundaries-spec §3.B4).

### 8.2 Persisted env (`state.json.envFiltered`)

`filterEnvForPersist` [`shared/kp-shim/session-env-policy.js`] — pure, deterministic,
deny-wins:

1. Operator deny rules (from `.kanban/session-env-policy.json` `deny`; glob or
   `/regex/flags` literal, invalid regex degrades to exact-name match with a warning);
2. Built-in deny patterns, case-insensitive on the *name*: `KEY`, `TOKEN`, `SECRET`,
   `PASSWORD`, `PASSWD`, `PASSPHRASE`, `API[_-]?KEY`, `AUTH`, `CREDENTIAL`, `BEARER`,
   `SESSION[_-]?ID`, `COOKIE`, `PRIVATE[_-]?KEY`;
3. Exact-name exceptions beat deny: built-in `KP_SESSION_ID` plus operator `allowExact`;
4. Allow rules: operator `allow` + built-in allowlist (`KP_*`, `PATH`, `HOME`, `USER`,
   `USERNAME`, `SHELL`, `TERM`, `TERM_PROGRAM`, `TERM_PROGRAM_VERSION`, `LANG`, `LC_*`,
   `EDITOR`, `VISUAL`, `PAGER`, `TZ`, `XDG_CONFIG_HOME`, `XDG_DATA_HOME`,
   `XDG_CACHE_HOME`, `PWD`, `OLDPWD`);
5. Everything else is dropped. Allow globs are suffix-`*` only, deliberately.

A diagnostics record (`kept` sorted, `dropped[name] = reason`) is returned for triage.

Operator toggle: `disableBuiltInDeny: true` in the policy file turns the built-in secret
filters OFF entirely (operator deny rules still apply); the filter emits an explicit
warning when engaged. A commented stub policy file
(`.kanban/session-env-policy.json` with empty `allow`/`deny`/`allowExact` and
`disableBuiltInDeny: false`) is seeded idempotently on project load; the policy is
cached per project and cleared with the session store
[`session-store.js` `ensureEnvPolicyStub`, `loadEnvPolicy`].

Other redaction touchpoints: `terminal:inject` audits length only, never content;
`kp` audit receipts replace private bodies with lengths (see project-file-format-spec
§Conflicts and audit); `KP_PTY_DEBUG` logs chunk lengths/hex-of-first-16-bytes only.

---

## 9. Lifecycle state machines

### 9.1 In-memory PTY (per process)

```text
idle --first output--> running --exit code 0, no signal--> exited
                        |
                        +--nonzero exit or signal--------> failed
(any state) --orphan TTL 30 min with zero subscribers--> killed (→ exited/failed via onExit)
(record retained 10 s after exit for replay, then dropped)
```
`needs_attention` is declared but unreachable in v1.1.51 [`pty-manager.js`].

### 9.2 Persisted session (`meta.json.state`)

```text
(none) --openSession--> open            [event session.opened]
open   --openSession on existing meta--> open    [event session.resumed; started/pinned preserved]
open   --PTY exit / session:close-----> closed   [closedAt, exitCode, exitSignal; event session.closed]
open   --suspendSession (unused)------> suspended [event session.suspended]
closed|suspended --30 d unpinned TTL--> flagged ttlExpired → operator banner → pin | archive
any    --archiveSession--------------> archived  [dir moved to _archive/]
archived --unarchiveSession----------> closed    [dir moved back]
any    --deleteSession---------------> gone      [hard delete, no archive]
```
Malformed metas are skipped by listings, effectively a dead state visible only on disk
[`session-store.js`].

### 9.3 Coordination interactions (leases/conflicts)

- Leases gate *writers*, not sessions: TTLs 60 s (`ticket/…`, default) and 30 s
  (`member/…`, `agents-yaml`). Acquisition renews the same holder
  (machineId+sessionId match), replaces expired leases, and returns the conflicting
  holder on a live competitor; every acquire/renew/release/force-release appends an
  audit receipt. Force-release is operator-initiated with reason + previous holder
  recorded [`lease-service.js`].
- A session's death is *observed* through its leases: expired lease → one-shot
  `events:session-orphaned` (deduped per holder sessionId per process run) → recovery
  dialog → `session.recovery_resume` (new session) or `session.recovery_dismissed`
  (§4.4). Lease expiry is therefore the crash-detection edge; heartbeats provide the
  liveness data that enriches the event rather than triggering it.
- Ticket write conflicts during agent work follow the OCC path in
  project-file-format-spec (stale hash ⇒ conflict record, both versions preserved);
  sessions are not party to that state machine beyond attribution
  (`sessionId` in audit receipts).
- Legacy `locks/<ticketId>.lock` cleanup: on startup, locks held under this hostname are
  deleted as crash leftovers (the fresh process owns none yet); cross-machine locks go
  stale after 60 minutes [`project-manager.js` ~L2116].

---

## 10. Gaps and inferences

1. **Renderer call sites are unverifiable.** The Angular renderer is minified. Everything
   attributed to "the renderer" (recovery dialog composition, persona-bootstrap
   injection timing, slash-command interception, resume spawning, binding-less launch
   behavior under quarantine) is inferred from the readable main-process/shared surface
   it calls and from doc comments — not from renderer code.
2. **`session:resume` has no main-process handler** despite being in the channel
   registry (`session-types.js`). Inference: resume is a renderer flow over `pty:spawn`
   + idempotent `openSession`. A reconstruction should either implement the channel or
   drop it from the registry.
3. **Registry count discrepancy:** the Tier-1 seed's own comment says "ten canonical"
   CLIs but the array holds nine; a `gemini` entry is referenced by migration machinery
   (deprecated-runtime rebind, "Gemini → Antigravity" path) and by prose examples but is
   absent from the shipped array. Treat nine as the v1.1.51 fact.
4. **`needs_attention`** exists in the type vocabulary and renderer pill design but is
   never emitted; do not implement the removed silence heuristic.
5. **Conversation-id capture is effectively Claude-only** in 1.1.51; all other runtimes
   ship `resumeCapability: unknown/implicit` with research notes embedded in the seed.
   Recovery for those runtimes always takes the transcript-replay path.
6. **`suspended` state is dead code** ("currently unused; forward compatibility").
7. **`events.ndjson` consumers:** lifecycle events are written
   (`session.opened/resumed/closed/suspended`) and the shim's `kp.receipt` variant is
   described in comments, but no reader of the file was located in main; assumed
   renderer- or CLI-consumed.
8. **Heartbeat `channelBrokerHealth`** is persisted (preserved-through-CAS, nullable)
   but no writer that sets it non-null was found; likely reserved for the kp broker.
9. **Windows `.ps1` shims and double-quoted args** are documented pass-through gaps in
   the batch-shim wrap; not exercised further here (see privileged-boundaries-spec §5.9).
10. **Timings summarized here** (50 ms/500 ms debounces, 5 MiB rotation, 1 MiB
    scrollback, 30 min orphan TTL, 10 s heartbeat/30 s TTL, 15 s lease sweep, 60/30 s
    lease TTLs, 30 s detection debounce, 3 s probe timeout, 2 s generator debounce,
    30 d session/machine TTLs, 1 h heartbeat GC) are compiled constants; several halve
    or shrink under `NODE_ENV=test` — a reconstruction should keep them configurable.
11. **Cloud/dehydrated-file interactions with sessions** (online-only transcript chunks
    on iCloud/Drive) are unhandled in the session store; only project load has
    dehydration probes and per-file timeouts. Unknown behavior if `.kanban/sessions/` is
    itself dehydrated — cloud-sync exclusions (§`per-machine-paths`) exist precisely to
    keep these dirs machine-local, and a reconstruction should preserve that.

### Security notes extending privileged-boundaries-spec §5 (not repeating it)

- **Env-policy file is renderer-writable state.** `.kanban/session-env-policy.json` sits
  inside the project and can be written via the unconfined `fs:writeFile` channel — a
  compromised renderer (or a hostile project folder) can set `disableBuiltInDeny: true`
  and cause secrets to persist into `state.json` on the next session open. A
  reconstruction should require operator confirmation (out-of-project setting or signed
  ack) for that toggle.
- **Hostile `agents.yaml` shapes the exec surface.** `versionCommand` argv from a
  project-shared file is executed (no shell, NUL-guarded, but arbitrary binary + args on
  the operator's machine) on every detection sweep, which auto-runs ≤ 30 s after opening
  a project. Opening an untrusted project folder therefore executes attacker-chosen
  argv. Consider gating first-run detection per project behind the same trust prompt as
  terminal launches.
- **Tier-3 `command` is a literal spawn string** surfaced by `agents:lookupBinding` and
  (inferably) launched by the renderer through unconstrained `pty:spawn` — same
  untrusted-project concern as above.
- **Capture pattern is a project-supplied regex** compiled and run over PTY output
  (`extractConversationId` catches construction errors, and input is bounded to 8 KiB,
  so ReDoS exposure is small but nonzero); a reconstruction should timebox or
  pre-validate patterns from non-canonical registry entries.
- **Transcripts are an unredacted secret sink.** Everything typed or echoed (pasted
  tokens, `env` output) lands in `transcript.log`, is replayed by recovery into a *new
  agent conversation*, and is retained ≥ 30 days. The env-redaction machinery does not
  apply. Gitignore keeps transcripts out of VCS but not out of cloud-synced project
  folders unless the sync-exclusion sweep succeeds. Document this loudly; consider
  optional transcript redaction patterns.
- **Machine registry leaks host metadata into the shared project** (`hostname`, OS
  `owner` username, hardware capabilities, Tailscale tag) — fine for trusted teams, but
  it is PII-adjacent data written into a possibly-committed/synced folder; the dirs are
  gitignored but the reconstruction should keep them excluded from cloud sync too.

---

*Authored independently from behavioral observation of the quarantined reference bundle.
Identifiers (channel names, file names, JSON keys, env var names, constants) are recorded
as non-expressive interface facts for compatibility.*

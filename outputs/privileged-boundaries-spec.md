# Privileged Boundaries Spec — Electron Preload & IPC Contract

Ticket: **Map privileged boundaries**. This is an independently authored security/IPC
boundary specification for the open-source reconstruction of "Kanban Pro 1.1.51". It
records the *contract* and *security facts* observed in the quarantined reference bundle
(channel names, argument/return shapes, which side validates what, which trust boundaries
are crossed). It contains no copied proprietary implementation; all prose is original.

Reference material inspected (reference-only, `work/recovered/`):
`dist/electron/electron/main.js`, `preload.js`, `services/pty-manager.js`,
`services/cli-detection.js`, `services/project-manager.js`, `services/auto-updater-setup.js`,
`utils/external-url.js`, `shared/kp-shim/session-env-policy.js`, `shared/kp-shim/posix-paths.js`.

---

## 1. Renderer sandbox posture (contextBridge surface)

The main window and every secondary window (detached-terminal pop-out, PDF render window)
are created with the same hardened `webPreferences`:

| Setting | Value | Effect |
|---|---|---|
| `nodeIntegration` | `false` | Renderer has no direct Node.js API access |
| `contextIsolation` | `true` | Preload runs in a separate context; renderer cannot mutate the bridge |
| `sandbox` | `true` | OS-level renderer sandbox; preload cannot `require()` arbitrary `../shared/*` |
| `preload` | `preload.js` | The single gateway to main |

Because the preload is sandboxed, it cannot import shared modules; PTY and session channel
string tables are **inlined as literals** in the preload and kept byte-identical to the
canonical shared definitions by a parity test. A reconstruction must preserve this
invariant (a drifted channel name silently breaks the bridge).

**Content Security Policy** is injected via `onHeadersReceived` on the default session:
`default-src 'self'`; `script-src 'self'` (plus `blob:` only in dev); `style-src 'self'
'unsafe-inline'`; `img-/media-/font-src 'self'` plus `file:`, `data:`, and the custom
`kanban-asset:` scheme; `connect-src 'self'` (plus `ws://localhost:*` only in dev). Note
the `'unsafe-inline'` allowance for styles — acceptable for a local app but worth tracking.

**Navigation / window-open hardening** (registered on `web-contents-created`, before any
window exists, applies to *every* web contents):
- `setWindowOpenHandler` → always `deny`; the requested URL is instead routed to
  `openExternalSafely`.
- `will-navigate` and `will-redirect` → blocked unless the target is "internal"
  (dev-server localhost http, `file:`, `kanban-asset:`, or same-origin). External targets
  are handed to `openExternalSafely`.

The exposed API object is published as `window.electronAPI` via
`contextBridge.exposeInMainWorld`. It is the ONLY renderer→main channel. All request/response
methods use `ipcRenderer.invoke` (promise); all main→renderer pushes use `ipcRenderer.on`
subscriptions that return an unsubscribe function. One fire-and-forget `ipcRenderer.send`
exists: `renderer:ready`. A `test:*` method is conditionally added only when
`NODE_ENV === 'test'`.

The catalog notes ~161 `ipcMain.handle` and ~145 `ipcRenderer.invoke` occurrences; the
bridge groups them into the capability areas below.

---

## 2. IPC channel catalog (grouped by domain)

Argument/return shapes below are stated as facts of the contract. `projectPath` is an
absolute filesystem path supplied by the renderer on nearly every data call — it is the
principal untrusted input crossing into main.

### 2.1 Project / board / ticket
- `project:isInitialized(projectPath)`, `project:initialize(projectPath)`,
  `project:load(projectPath)`, `project:cancelLoad()`, `project:loadProgress` (push).
- Quick-start: `project:createQuickStart()`, `project:createInFolder(parentPath, name)`,
  `project:promoteQuickStart(fromPath, toPath, options)`, `project:isQuickStartResumable()`.
- Tickets: `ticket:save/create/delete/restore(projectPath, …)`,
  `ticket:rebalanceColumn(projectPath, columnId)`.
- Board: `board:save(projectPath, boardConfig)`.
- Fields: `field:cleanup/clearValue/renameValue(projectPath, yamlKey, …)`.
- Activity: `activity:append/load(projectPath, ticketId, …)`, `activity:loadFeed(projectPath, limit)`.
- Comments: `comment:load/loadCounts/add/update/delete(projectPath, ticketId, …)`.
- Notifications: `notification:loadAll/clear/delete`.
- Recents: `recents:get/remove/clear`, `recents:openRequest` (push).
- Watcher pushes: `watcher:ticketAdded/Updated/Deleted/Batch`, `boardConfigChanged`,
  `activityChanged`, `commentsChanged`, `notificationsChanged`, etc.

### 2.2 Generic filesystem (highest-privilege, least-confined)
- `fs:readDirectory(dirPath)` → entries `{name, path, isDirectory}`.
- `fs:writeFile(filePath, content)` — `mkdir -p` parent then write utf-8.
- `fs:readFile(filePath)` → utf-8 string.
- `fs:pathIsDirectory(dirPath)` → boolean.
- `file:readAsDataUrl(filePath)` → base64 data URL.
- Dialog-gated pickers: `dialog:selectDirectory`, `dialog:selectAttachments`,
  `dialog:selectLogo/Background/Font/CustomIcon/Avatar`, `dialog:getDefaultDocumentsPath`.
- Shell: `shell:showItemInFolder(fullPath)`, `shell:openPath(fullPath)`,
  `shell:openExternalUrl(url)`.
- Attachments: `attachment:save/copyFile/delete/getPath(projectPath, ticketId, filename, …)`.
- Assets/icons/avatars: `asset:copyFile/delete/getPath/readBase64`, `icon:upload/list/delete`,
  `profile:copyAvatar`, `avatars:save`.
- Export: `export:saveToFile(content, name, fileType)`, `file:exportBlob(buffer, name, ext)`,
  `pdf:generateFromHtml(html, footerLabel)`, `clipboard:writeText(text)`.

### 2.3 Terminal / PTY
- `pty:spawn(options)` → handle; `pty:write(id, data)`, `pty:resize(id, cols, rows)`,
  `pty:kill(id, signal)`, `pty:attach(id)`, `pty:detach(id)`, `pty:list()`,
  `pty:popOut(id)`, `pty:popIn(id)`, `pty:lastDataAt(sessionId)`.
- `terminal:inject(sessionId, text)` — types text into a live PTY without a trailing newline.
- Per-PTY event stream pushed on channel `pty:event:<id>`.

### 2.4 Session persistence
- `session:list(filter)`, `session:load/getTranscript/pin/archive/unarchive/close/delete(sessionId)`,
  `sessions:readTranscriptTail(projectPath, sessionId, maxChars)`, `watcher:sessionChanged` (push).

### 2.5 Agent / CLI binding
- `agents:detect(projectPath)`, `agents:loadCached(projectPath)`,
  `agents:probeBinaryOnPath(bin)` → resolved absolute path or null.
- `agents:upsertBinding/removeBinding/lookupBinding/rebindMember` (agents.yaml memberBindings).
- Members/skills: `members:list/save/updateMandate/delete`, `skills:list/save/delete`.

### 2.6 Search / index
- `search:execute/executeLight(query)`, `search:getSnippet(ticketId, query)`,
  `search:reindex()`, `search:refreshAssigneeProfiles()`,
  `assignee:scanMismatches/batchNormalize`, `spotlight:removeItems(ids)`, index pushes.

### 2.7 Machine / lease / conflict / heartbeat (multi-machine coordination)
- `machines:list`, `heartbeats:list`, `leases:list/acquire/renew/release/forceRelease`,
  `conflict:list/read/resolve`, `sync:detect/apply/loadStatus`, `audit:*` receipts,
  corresponding `watcher:*Changed` and `events:session-orphaned` pushes.

### 2.8 Window / zoom / titlebar / locale / platform
- `window:setFullScreen/isFullScreen/minimize/toggleMaximize/close/isMaximized`,
  `zoom:in/out/reset/getLevel/setLevel`, `titlebar:setColors`, `platform:get`,
  `locale:getSystemLocale/setAppLocale`, `menu:setLabels/setProjectOpen`, `menu:action` (push).

### 2.9 Updater / external / review / widgets
- `auto-updater:install-now` (only registered on packaged non-MAS builds),
  `auto-updater:update-ready` / `post-update` (push), `request-app-review`,
  `shell:openExternalUrl`, `widget:*`, `dueDateNotif:*`, `deeplink:action` (push).

---

## 3. Trust boundaries crossed

### B1. Renderer → Main (IPC)
Every `ipcMain.handle` is an entry point from the (sandboxed, untrusted) renderer into the
fully privileged main process. There is **no channel allowlist or sender-origin check** on
handlers; any script running in the renderer origin can invoke any registered channel.
Confinement therefore depends entirely on per-handler argument validation (see §4). Handler
argument validation is **inconsistent** — some handlers type-check (`terminal:inject`,
`pty:lastDataAt`, `agents:probeBinaryOnPath`) and some coordination handlers require
non-empty `projectPath`; the generic `fs:*` handlers do essentially none.

### B2. Main → Filesystem (path traversal / project-root confinement)
- **Confined helpers:** ticket/board/lock paths are always composed from `projectPath` +
  fixed subdirectories (`.kanban/…`, `tickets/…`) with an id-derived stem. Display assets
  are run through a `sanitizeFilename` that reduces input to `path.basename` (strips
  directory components) — used by `asset:copyFile/delete/getPath`.
- **Unconfined / weakly confined:**
  - `fs:readFile`, `fs:writeFile`, `fs:readDirectory`, `fs:pathIsDirectory`,
    `file:readAsDataUrl` operate on **any absolute path** the renderer supplies. No
    project-root confinement, no allowlist. A compromised renderer can read or overwrite
    any file the user account can access.
  - Attachment handlers (`attachment:save/copyFile/delete/getPath`) compose
    `path.join(attachmentsDir, filename)` with the **raw renderer-supplied `filename`** and
    do NOT apply `sanitizeFilename`. A `filename` containing `..` segments escapes the
    attachments directory (path traversal on write/read/delete). This is an observed
    weakness and asymmetry versus the asset path.
  - `asset:readBase64` composes `path.join(projectPath, '.kanban', 'assets', filename)`
    with raw `filename` — same traversal exposure on read.
  - The `kanban-asset://` custom protocol authorizes reads by a **substring test**
    (`filePath.includes('.kanban'+sep+'assets')` OR `includes(sep+'attachments'+sep)`)
    rather than a canonical prefix/containment check. Any path anywhere on disk that merely
    contains those substrings passes, so the "assets only" guarantee is weaker than it
    reads. `path.normalize` is applied but containment is not enforced against the project
    root.

### B3. Main → Child process (PTY / CLI exec)
- **PTY spawn (`node-pty`).** `spawnPty` runs the command directly (ConPTY/WinPTY on
  Windows, pty on POSIX) — deliberately **no shell wrapping and no shell-escaping**, because
  the PTY hosts an interactive command. `command` is resolved against the operator PATH by
  node-pty. The security model is explicitly "the *renderer* must not pass arbitrary
  user-string input as `command`; production callers pass a static set of canonical CLIs or
  the default shell." This is a **trust-the-caller** posture: main does not enforce a
  command allowlist, so any renderer-supplied `pty:spawn({command,args,cwd,env})` executes
  with the user's full privileges. The Windows batch-shim wrap (`resolveWindowsSpawn`)
  builds one `cmd.exe /d /s /c "<quoted tail>"` command line; its own JSDoc flags that
  `.ps1` shims and args containing double-quotes are passed through unescaped — an argument
  injection edge worth hardening.
- **`terminal:inject`** validates `sessionId`/`text` are strings, resolves the session to a
  live PTY (rejects unknown), strips trailing CR/LF server-side so the operator must press
  Enter (a deliberate friction beat before curl-pipe-bash installers execute), rejects empty
  post-strip, and audits **length only, never content**.
- **CLI detection (`cli-detection.js`).** Uses `execFile` with a **literal binary path and
  no shell** (`which` / `where.exe`, then a version probe), with `timeout`, `maxBuffer`,
  `windowsHide`, and a NUL-byte guard on argv tokens. This is the well-hardened exec path
  and should be the model for the reconstruction.

### B4. Main → Child-process environment (env redaction)
- The PTY env is assembled by `buildPtyKpEnv`: hydrated PATH (login-shell PATH prepended
  with the packaged `kp` dir), plus `KP_*` identity envelope (project path, session id,
  member id/name/kind/persona/mandate/reports-to/runtime, machine id, context-manifest path).
  Caller-supplied env wins over defaults. Live spawn env is derived from `process.env`
  (all string vars inherited).
- **Persistence redaction:** the env written to a session's `state.json` is NOT the raw
  env. `filterEnvForPersist` (session-env-policy) applies deny-wins filtering: built-in
  deny patterns match `KEY|TOKEN|SECRET|PASSWORD|PASSWD|PASSPHRASE|API_KEY|AUTH|CREDENTIAL|
  BEARER|SESSION_ID|COOKIE|PRIVATE_KEY` (case-insensitive), with a small default allowlist
  (`KP_*`, `PATH`, `HOME`, `USER`, locale/term vars, etc.). Operators may extend allow/deny
  via `.kanban/session-env-policy.json`; `disableBuiltInDeny` turns the secret filters OFF
  (warned). Note: this redaction protects the *persisted* transcript/state, **not** the live
  child — the running PTY still inherits the full parent env by design.

### B5. Main → Network (updater, external URLs)
- **Updater:** `electron-updater` `autoDownload = true`, `autoInstallOnAppQuit = true`,
  `allowPrerelease = true`, `allowDowngrade` NOT set. Update source is the GitHub releases
  provider (recovery catalog notes repo `donkruger/Kanban`, cache `kanban-pro-updater`).
  `auto-updater:install-now` is only registered on packaged, non-MAS builds. Integrity of
  updates relies on electron-updater's signature/hash checks plus code signing — the
  reconstruction must pin its own provider and verify signatures; the reference updater
  config must NOT be adopted as a default.
- **External URLs:** `openExternalSafely` gates `shell.openExternal` through
  `isAllowedExternalUrl`, an allowlist of `https:`, `http:`, `mailto:`, `file:` schemes
  (parsed via `new URL`). Disallowed schemes (`javascript:`, `data:`, custom app protocols)
  are dropped with a warning. This same gate backs the window-open/navigation handlers.
  Note `file:` is allowlisted for openExternal — it can invoke the OS default handler on an
  arbitrary local path.

---

## 4. Validation & authorization controls observed, and where they live

| Control | Location | Notes |
|---|---|---|
| Renderer sandbox (`sandbox`/`contextIsolation`/`nodeIntegration:false`) | `main.js` window creation | Applied to all windows |
| CSP header injection | `main.js` `onHeadersReceived` | `'unsafe-inline'` styles allowed |
| Window-open deny + navigation confinement | `main.js` `web-contents-created` | Routes external via allowlist |
| External-URL scheme allowlist | `utils/external-url.js` | 4-scheme allowlist |
| Filename sanitize (basename only) | `project-manager.js` `sanitizeFilename` | Used for **assets only**, not attachments |
| Session-env secret redaction (deny-wins) | `shared/kp-shim/session-env-policy.js` | Persist path only; overridable |
| PTY inject validation + newline strip + length-only audit | `main.js` `terminal:inject` | Server-side, renderer cannot bypass |
| `execFile` no-shell + NUL guard + timeout/maxBuffer | `services/cli-detection.js` | Best-hardened exec path |
| Domain validators (member/skill/agents-yaml/audit) | `shared/kp-shim/*-validator.js` | Structural validation of on-disk docs |
| Coordination-arg presence checks | `main.js` `machines:/heartbeats:/leases:` | Throw on missing projectPath/resource/holder |
| Audit receipts (append-only) | `services/audit-log.js`, `ipc/audit-handlers.js` | Attribution + hashes; content-redacted for inject |

**Authorization is largely absent at the IPC layer.** There is no per-channel capability
model and no verification that the calling renderer "owns" the `projectPath` it passes.
Trust is placed in (a) the renderer being non-malicious and (b) argument shape. Multi-machine
*coordination* (leases/conflicts) provides logical mutual-exclusion, not a security boundary.

---

## 5. Controls a secure replacement MUST preserve or STRENGTHEN (prioritized)

**P0 — Preserve (do not regress):**
1. Keep `sandbox:true` + `contextIsolation:true` + `nodeIntegration:false` on every window,
   and expose main only through a contextBridge surface — never expose `ipcRenderer` raw.
2. Keep the window-open `deny` + navigation confinement + external-URL scheme allowlist.
3. Keep CLI detection on `execFile` (no shell) with the NUL-byte guard, timeout, and
   `maxBuffer`. Use it as the template for any new exec path.
4. Keep session-env secret redaction on the persistence path (deny-wins).
5. Keep `terminal:inject`'s server-side newline strip, live-session check, and
   length-only (content-free) auditing.

**P0 — Strengthen (observed weaknesses / gaps):**
6. **Confine attachment filenames.** `attachment:save/copyFile/delete/getPath` and
   `asset:readBase64` use raw renderer `filename` in `path.join` → path traversal. Apply
   `basename`/sanitization and assert the resolved path stays within the project attachments
   root (canonical-prefix containment, not substring).
7. **Confine or gate the generic `fs:*` handlers.** `fs:readFile/writeFile/readDirectory/
   pathIsDirectory` and `file:readAsDataUrl` accept arbitrary absolute paths with no
   confinement — the widest boundary in the app. Restrict to the active project root (or
   dialog-selected paths only), or remove in favor of purpose-built confined handlers.
8. **Fix the `kanban-asset://` authorization** from a substring test to canonical
   containment under the active project's `.kanban/assets` and `attachments` roots.

**P1 — Strengthen (defense in depth):**
9. **Constrain `pty:spawn`.** Today `command`/`args`/`cwd`/`env` are trusted from the
   renderer with no allowlist. Enforce a canonical-runtime allowlist (or explicit
   operator-confirmed custom command), and confine `cwd` to the project. Harden the Windows
   batch-shim quoting for args containing double-quotes and `.ps1` shims (documented gap).
10. **Add per-channel argument schema validation** uniformly (many handlers currently trust
    shape). Consider a sender-origin / active-window check on privileged channels.
11. **Pin and verify the updater** independently (own provider, signature + hash
    verification, deliberate `allowDowngrade:false`); do not inherit the reference
    updater/GitHub config as a default.
12. Reconsider CSP `'unsafe-inline'` for styles; scope the dev-only `blob:`/`ws:` relaxations
    so they cannot reach production.
13. Treat `KP_MEMBER_MANDATE` and other free-form `KP_*` env values as untrusted when read
    by agents; they are injected verbatim into the child env.

---

## 6. Notes on gaps / minification

- The bundle is compiled (TypeScript→JS) but **not minified** and ships readable identifiers
  and JSDoc, so channel names, argument order, and most validation logic are directly
  observable. No source maps shipped; the **renderer** side (which callers pass what into
  each channel) is minified Angular and was NOT used as evidence here — the "trust the
  caller" assumptions in `pty:spawn` could not be verified against actual call sites.
- Some handlers delegate to services loaded lazily via dynamic `require`; a few validators
  (`member`/`skill`/`agents-yaml`/`audit`) exist in `shared/kp-shim` but their enforcement
  at each IPC entry was confirmed only where the handler calls them directly.
- The `~161 handle / ~145 invoke` counts include duplicated/aliased and test-only channels;
  the catalog in §2 is grouped by capability rather than exhaustive line-by-line.

---

*Authored independently from behavioral/security observation of the quarantined reference
bundle. No proprietary source was copied; channel names and argument shapes are
non-expressive interface facts recorded for compatibility and security analysis.*

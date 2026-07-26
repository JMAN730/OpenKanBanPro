# Map privileged boundaries

Type: research
Status: resolved
Assignee: JMAN730
Blocked by: 01

## Question

What is the complete Electron preload and IPC contract, which operations cross filesystem/process/network trust boundaries, and which validation and authorization controls must a secure replacement preserve or strengthen?

## Answer

The preload/IPC contract and its trust boundaries are documented in the independently authored
[Kanban Pro 1.1.51 privileged-boundaries spec](../../../outputs/privileged-boundaries-spec.md),
including a prioritized (P0/P1) list of controls a secure replacement must preserve or strengthen (§5).

Key findings: sandbox posture is strong — every window runs `sandbox:true` +
`contextIsolation:true` + `nodeIntegration:false`, renderer→main crosses only through a
`contextBridge` (`window.electronAPI`) behind a CSP, window-open `deny`, and navigation confinement.
But there is **no channel allowlist and no sender/authorization check**: any renderer script can invoke
any of the ~161 handlers, so confinement rests entirely on per-handler argument validation, which is
inconsistent. Weaknesses to fix in the replacement: generic `fs:*` and `file:readAsDataUrl` accept
arbitrary absolute paths with no project-root confinement; attachment and `asset:readBase64` handlers
join raw renderer-supplied filenames (no sanitization) allowing `..` traversal on read/write/delete;
the `kanban-asset://` protocol authorizes by substring instead of canonical-prefix containment;
`pty:spawn` deliberately does no shell-escaping and no command allowlist (explicit "trust the caller",
full user-privilege exec, plus a Windows batch-shim quoting gap); live PTYs inherit full parent env
(only persisted session state is secret-redacted, and operators can disable that). Controls worth
preserving: CLI detection uses `execFile` (no shell) with NUL guard and timeout/maxBuffer; external-URL
opening is gated by a 4-scheme allowlist; `terminal:inject` strips newlines, checks the live session,
and audits length only; audit receipts are append-only; updater is electron-updater/GitHub — the
replacement must pin its own signed provider rather than inherit the reference config. Minification
obscures renderer-side call sites, so the `pty:spawn` "trust the caller" assumption could not be
verified against actual callers.

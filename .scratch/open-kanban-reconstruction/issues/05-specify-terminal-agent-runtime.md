# Specify terminal and agent runtime behavior

Type: research
Status: resolved
Assignee: jo
Blocked by: 02, 03, 04

## Question

How are PTYs, transcripts, session persistence, CLI detection, member bindings, generated context files, environment redaction, recovery, and lifecycle transitions expected to behave?

## Answer

The runtime contract is documented in the independently authored
[Kanban Pro 1.1.51 terminal & agent runtime specification](../../../outputs/terminal-agent-runtime-spec.md)
(10 sections, per-claim citations into the quarantined recovered artifacts, plus security
extensions beyond the privileged-boundaries spec §5).

Key findings: PTY Sessions live in the main process (node-pty), state machine
`idle→running→exited|failed` with 1 MiB in-memory scrollback, 30-minute zero-subscriber orphan GC,
and ConPTY only on Windows build ≥17763. Transcripts append with a 50 ms debounce, rotate at 5 MiB
into background gzip, and replay newest-first with an ANSI-stripped 2000-char recovery tail.
Session `meta.json`/`state.json` persist atomically (tmp+rename with watcher echo-suppression);
clean quit kills PTYs and flushes; the 30-day unpinned TTL only surfaces a banner. Recovery is
driven by Lease expiry (15 s sweep), not heartbeats, emitting one-shot orphan events; resume spawns
a new session with `--resume <capturedConversationId>` (Claude-only capture) or transcript replay.
CLI detection probes recognised agents via `which`/`where.exe` plus an `execFile` version probe
(3 s timeout, 64 KiB cap, NUL guard, hydrated login PATH) into a per-machine gitignored cache.
Member Bindings are machine-local in agents.yaml, written under a 30 s lease with malformed-YAML
quarantine; mandates are context-only (env + KP-CONTEXT + persona bootstrap, gated by 600 ms PTY
quiescence). Generated files: README/CLAUDE/AGENTS/copilot-instructions from one ruleset, MAPPING,
ORGANOGRAM, team dossiers, per-session KP-CONTEXT with sha256 freshness. Live PTY env is the full
parent env (never redacted); only persisted state passes a deny-wins secret filter, and an operator
toggle in `.kanban/session-env-policy.json` can disable it. Machine identity is a 12-hex
sha256(hostname/platform/arch) with 10 s heartbeats and 30 s TTL.

Gaps: minified renderer (renderer behavior inferred), `session:resume` channel registered without a
handler, registry ships nine of a claimed ten agents (no `gemini`), `suspended`/`needs_attention`
dead states. New security findings for the replacement: env-policy file writable via unconfined
`fs:writeFile`, untrusted-project agents.yaml argv auto-executes within ~30 s of open, tier-3
literal command spawn, project-supplied capture regex, transcripts as an unredacted 30-day secret
sink, host PII in the machines registry.

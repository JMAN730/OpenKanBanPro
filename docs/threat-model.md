# Threat model

## Protected assets

- canonical Project content and history
- user files outside an approved Project
- credentials and environment values
- terminal process authority and transcripts
- update and release integrity
- machine/member identity and coordination metadata

## Untrusted inputs

Project paths and every Project file; Markdown/YAML/JSON/JSONL; attachment,
avatar, SVG, Mermaid, and Lottie payloads; deep links; renderer IPC; clipboard
and drag/drop data; agent CLI output; cloud-sync races; update metadata.

## Trust boundaries

1. Sandboxed renderer to preload bridge.
2. Preload bridge to privileged Electron main.
3. Electron main to filesystem and custom asset protocol.
4. Electron main to PTY/CLI child processes and their environment.
5. Electron main to OS dialogs, notifications, Spotlight, and external URLs.
6. Release workflow to signing identities and update hosting.

## Required controls

- sender-bound opaque Project and Session capabilities
- runtime schemas, payload limits, and fixed IPC channels
- realpath-aware Project containment with symlink/junction defenses
- atomic writes, Leases, optimistic concurrency, and Conflict preservation
- no Project-driven execution; explicit grants for custom runtimes
- no raw Electron or generic filesystem interface in the renderer
- strict navigation policy, custom application protocol, and CSP
- Markdown/SVG/Mermaid/Lottie sanitization
- length-only process auditing and deny-wins persisted-environment redaction
- signed, downgrade-resistant updates that remain disabled when unconfigured
- bounded files, collections, search indexes, queues, and transcript retention

Security Divergences SD-1 through SD-9 in the parity boundary are mandatory
acceptance cases.


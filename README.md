# Open Kanban

Open Kanban is a secure, local-first desktop coordination system for
human-readable Projects. Boards, Tickets, Members, Activity Entries, Sessions,
Leases, and Conflicts remain portable files in a folder you control.

The application is an independently authored clean-room implementation with
original branding and assets. It is not affiliated with or endorsed by the
vendor of any reference product.

## Requirements

- Node.js 24.14 or newer
- npm 11 or newer
- Windows 10/11 or macOS for the v1 desktop target

The pinned upstream `node-pty` package supplies reviewed Node-API prebuilds for
supported platforms, so a native compiler is not required for a normal install.

## Development

```bash
npm install
npm run dev
```

Run the full local gate:

```bash
npm run verify
npm run security:audit
```

Create a platform package:

```bash
npm run package
npm run make
```

The companion command is available after build:

```bash
node dist/cli/index.cjs --help
```

## Project data

Canonical Project state is human-readable Markdown, YAML, JSON, and JSON Lines.
Machine-local terminal state is excluded from version control. Always back up
important Projects before testing prerelease builds.

Session transcripts contain raw terminal input and output and may contain
secrets. Open Kanban does not silently redact transcript content.

## Documentation

- [Domain language](CONTEXT.md)
- [Architecture](outputs/clean-room-architecture.md)
- [Project format](outputs/project-file-format-spec.md)
- [Security boundaries](outputs/privileged-boundaries-spec.md)
- [Clean-room policy](outputs/clean-room-policy.md)
- [Contributing](CONTRIBUTING.md)
- [Security reporting](SECURITY.md)

Open Kanban is licensed under the Apache License 2.0.

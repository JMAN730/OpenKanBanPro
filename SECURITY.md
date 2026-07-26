# Security policy

## Reporting a vulnerability

Do not open a public issue for a suspected vulnerability. Use the repository
host's private security-advisory channel and include the affected version,
impact, reproduction steps, and any suggested mitigation. Do not include live
credentials, private Project content, Session transcripts, or personal data.

Maintainers should acknowledge a complete report within five business days,
triage severity, coordinate a fix and disclosure window, and credit the
reporter unless anonymity is requested.

## Supported versions

Security fixes are made on the latest released minor version. Older versions
may be required to upgrade because Electron and Chromium security support is
time-limited.

## Security boundaries

- The renderer is untrusted and sandboxed.
- Electron main is privileged and accepts only schema-validated, sender-bound
  capabilities.
- Project folders and all of their content are untrusted data.
- Filesystem access is confined to an approved Project or a one-use dialog
  grant.
- Executable paths and arguments are selected by trusted runtime adapters;
  Project configuration never runs automatically.
- Updates are disabled unless the build has a configured signed provider.
- Session transcripts may contain secrets. They are machine-local, unredacted,
  excluded from version control, and replayed only after explicit approval.

The security architecture and intentional compatibility divergences are
documented under `outputs/`.


# ADR 0002: Ship reviewed English catalogs first

- Status: Accepted
- Date: 2026-07-25
- Deciders: Open Kanban maintainers

## Context

The compatibility inventory observed many locale identifiers, but recovered
translations are quarantined and cannot be reused. Shipping thirty-seven
unreviewed machine translations would create misleading, inaccessible, and
potentially unsafe wording around destructive actions, permissions, conflicts,
and recovery.

## Decision

Version 1 ships independently authored `en-US` and `en-GB` catalogs. Every UI
string uses stable semantic keys through a typed Locale Catalog interface.
Unknown, incomplete, or malformed locale selections fall back to `en-US`
without evaluating markup. Dates, numbers, plurals, and sorting use the
platform `Intl` APIs.

A test-only pseudo-locale expands and mirrors text to expose clipping and
directionality defects. Layout uses logical CSS properties and preserves
right-to-left readiness, but an additional production catalog is accepted only
after native-language review of the complete security and accessibility
vocabulary.

Locale data is presentation-only: it cannot choose routes, IPC operations,
permissions, executable names, paths, or persisted schema values.

## Consequences

- Version 1 is fully supported in US and British English.
- Other production languages remain an explicit post-v1 compatibility gap.
- Contributors can add reviewed catalogs without changing renderer workflows.
- Security decisions and diagnostics retain one authoritative fallback.

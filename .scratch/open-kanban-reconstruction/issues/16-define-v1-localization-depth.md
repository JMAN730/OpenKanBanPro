# Define v1 localization depth

Type: grilling
Status: resolved
Assignee: codex
Blocked by: 03, 08, 13

## Question

Should v1 recreate every observed locale with unreviewed machine translation,
or ship a smaller independently authored catalog set with a safe expansion
contract?

## Answer

The self-grilled decision is recorded in
[ADR 0002](../../../docs/adr/0002-ship-reviewed-english-catalogs-first.md).
V1 ships complete, reviewed en-US and en-GB catalogs, a typed catalog API, Intl
formatting, deterministic en-US fallback, logical-layout/RTL readiness, and a
test-only pseudo-locale. Additional production languages remain deferred until
native review covers every workflow, accessibility label, destructive action,
permission diagnostic, Conflict, migration, and Recovery Mode message.

Locale content remains presentation-only and never selects authorization,
paths, executable commands, IPC operations, or persisted schema identifiers.
